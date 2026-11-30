/**
 * Admin Operations › job runs (read-only) and the email outbox (masked
 * recipients, retry of a FAILED row) against a REAL Postgres database
 * (`<DATABASE_URL db>_test_mod_ops_mail`). Guards for these routes are
 * covered with the others in `moderation-ops.integration.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupModeration, TIMEOUT } from "./helpers/moderation";

import type { ModerationContext, SignedInUser } from "./helpers/moderation";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const HOUR = 3_600_000;

let ctx: ModerationContext;
let admin: SignedInUser;
let guest: SignedInUser;

const auditOf = (targetId: string) =>
  ctx.db
    .select()
    .from(ctx.schema.adminAuditLog)
    .where(ctx.eq(ctx.schema.adminAuditLog.targetId, targetId));

const body = async <T>(response: Response) => (await response.json()) as T;

const post = (path: string, user: SignedInUser) =>
  ctx.call(path, user, { method: "POST" });

beforeAll(async () => {
  ctx = await setupModeration("mod_ops_mail");
  admin = await ctx.signIn("admin@ops.local", "ADMIN");
  guest = await ctx.signIn("sara.guest@ops.local", "GUEST");
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

/** An SMTP server refusing the message (it carries a reply code). */
const refused = () =>
  Promise.reject(
    Object.assign(new Error("550 5.1.1 <sara.guest@ops.local>: no such user"), {
      responseCode: 550,
    }),
  );

/** No answer in time: the provider may or may not have taken it. */
const timedOut = () => Promise.reject(new Error("delivery timed out"));

describe("outbox failure kinds (worker)", () => {
  it(
    "records an explicit refusal as NOT_SENT, a timeout as AMBIGUOUS (sticky), redacted",
    async () => {
      const { sendOutbox } = await import("../modules/jobs/outbox");
      const { enqueueEmail } = await import("../modules/jobs/enqueue");
      const dedupeKey = `kind-${Date.now()}`;
      await enqueueEmail(ctx.db, {
        userId: guest.id,
        template: "welcome",
        data: {},
        dedupeKey,
      });
      const rowOf = async () => {
        const [row] = await ctx.db
          .select()
          .from(ctx.schema.emailOutbox)
          .where(ctx.eq(ctx.schema.emailOutbox.dedupeKey, dedupeKey));
        return row;
      };
      let now = Date.now() + HOUR;
      const run = async (deliver: () => Promise<never>) => {
        now += 7 * HOUR;
        await sendOutbox({ now: new Date(now), limit: 1000, deliver });
        return rowOf();
      };

      expect(await run(refused)).toMatchObject({
        failureKind: "NOT_SENT",
        lastError: "550 5.1.1 <[email]>: no such user",
      });
      expect((await run(timedOut))?.failureKind).toBe("AMBIGUOUS");
      /* A later clean refusal does not undo it: that earlier try may have been delivered. */
      expect((await run(refused))?.failureKind).toBe("AMBIGUOUS");
    },
    TIMEOUT,
  );
});

describe("job runs and email outbox", () => {
  it(
    "lists job runs newest first with duration and result",
    async () => {
      const t0 = Date.now() - 10 * HOUR;
      await ctx.db.insert(ctx.schema.jobRun).values([
        {
          name: "sweep",
          startedAt: new Date(t0),
          finishedAt: new Date(t0 + 1500),
        },
        {
          name: "send-outbox",
          startedAt: new Date(t0 + HOUR),
          finishedAt: new Date(t0 + HOUR + 200),
          error: "job timed out",
        },
      ]);
      const page = await body<{
        items: { name: string; result: string; durationMs: number }[];
        total: number;
      }>(await ctx.call("/moderation/ops/jobs?perPage=1", admin));
      expect(page.total).toBe(2);
      expect(page.items).toEqual([
        expect.objectContaining({
          name: "send-outbox",
          result: "failed",
          durationMs: 200,
        }),
      ]);
    },
    TIMEOUT,
  );

  it(
    "retries only a FAILED email known to be unsent; errors are redacted",
    async () => {
      const insertFailed = async (
        tag: string,
        failureKind: "NOT_SENT" | "AMBIGUOUS" | null,
      ) => {
        const [row] = await ctx.db
          .insert(ctx.schema.emailOutbox)
          .values({
            userId: guest.id,
            template: "refund-issued",
            dedupeKey: `test-${tag}-${Date.now()}`,
            status: "FAILED",
            attempts: 6,
            /* Older rows hold the raw provider text, address included. */
            lastError: "550 5.1.1 <sara.guest@ops.local>: mailbox unavailable",
            failureKind,
          })
          .returning();
        if (!row) throw new Error("outbox row not created");
        return row;
      };
      const unsent = await insertFailed("unsent", "NOT_SENT");
      const ambiguous = await insertFailed("ambiguous", "AMBIGUOUS");
      const legacy = await insertFailed("legacy", null);
      const [sent] = await ctx.db
        .insert(ctx.schema.emailOutbox)
        .values({
          userId: guest.id,
          template: "refund-issued",
          dedupeKey: `test-sent-${Date.now()}`,
          status: "SENT",
          attempts: 1,
        })
        .returning();
      if (!sent) throw new Error("outbox row not created");

      const list = await ctx.call(
        "/moderation/ops/emails?status=FAILED",
        admin,
      );
      const text = await list.text();
      expect(text).not.toContain("sara.guest@ops.local");
      const items = (
        JSON.parse(text) as {
          items: {
            id: string;
            recipient: string;
            lastError: string;
            canRetry: boolean;
          }[];
        }
      ).items;
      const byId = new Map(items.map((item) => [item.id, item]));
      expect(byId.get(unsent.id)).toMatchObject({
        recipient: "s***@o***.local",
        lastError: "550 5.1.1 <[email]>: mailbox unavailable",
        canRetry: true,
      });
      expect(byId.get(ambiguous.id)?.canRetry).toBe(false);
      expect(byId.get(legacy.id)?.canRetry).toBe(false);

      /* The provider may have accepted these: never re-sent from here. */
      for (const row of [ambiguous, legacy]) {
        expect(
          (await post(`/moderation/ops/emails/${row.id}/retry`, admin)).status,
        ).toBe(409);
        expect(await auditOf(row.id)).toHaveLength(0);
      }

      const retried = await post(
        `/moderation/ops/emails/${unsent.id}/retry`,
        admin,
      );
      expect(retried.status).toBe(200);
      const [row] = await ctx.db
        .select()
        .from(ctx.schema.emailOutbox)
        .where(ctx.eq(ctx.schema.emailOutbox.id, unsent.id));
      expect(row).toMatchObject({ status: "PENDING", attempts: 0 });
      const audit = await auditOf(unsent.id);
      expect(audit.map((entry) => entry.action)).toEqual(["ops.email.retry"]);
      expect(JSON.stringify(audit[0]?.metadata)).not.toContain(
        "sara.guest@ops.local",
      );

      /* Already queued, or already sent: nothing to retry. */
      expect(
        (await post(`/moderation/ops/emails/${unsent.id}/retry`, admin)).status,
      ).toBe(409);
      expect(
        (await post(`/moderation/ops/emails/${sent.id}/retry`, admin)).status,
      ).toBe(409);
      expect(await auditOf(sent.id)).toHaveLength(0);
    },
    TIMEOUT,
  );
});
