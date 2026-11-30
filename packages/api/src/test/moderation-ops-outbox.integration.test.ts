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
    "masks recipients and retries a FAILED email once, audited",
    async () => {
      const [failed] = await ctx.db
        .insert(ctx.schema.emailOutbox)
        .values({
          userId: guest.id,
          template: "refund-issued",
          dedupeKey: `test-failed-${Date.now()}`,
          status: "FAILED",
          attempts: 6,
          lastError: "smtp 550",
        })
        .returning();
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
      if (!failed || !sent) throw new Error("outbox rows not created");

      const list = await ctx.call(
        "/moderation/ops/emails?status=FAILED",
        admin,
      );
      const text = await list.text();
      expect(text).not.toContain("sara.guest@ops.local");
      expect(
        (JSON.parse(text) as { items: { id: string; recipient: string }[] })
          .items,
      ).toEqual([
        expect.objectContaining({
          id: failed.id,
          recipient: "s***@o***.local",
        }),
      ]);

      const retried = await post(
        `/moderation/ops/emails/${failed.id}/retry`,
        admin,
      );
      expect(retried.status).toBe(200);
      const [row] = await ctx.db
        .select()
        .from(ctx.schema.emailOutbox)
        .where(ctx.eq(ctx.schema.emailOutbox.id, failed.id));
      expect(row).toMatchObject({ status: "PENDING", attempts: 0 });
      expect((await auditOf(failed.id)).map((entry) => entry.action)).toEqual([
        "ops.email.retry",
      ]);

      /* Already queued, or already sent: nothing to retry. */
      expect(
        (await post(`/moderation/ops/emails/${failed.id}/retry`, admin)).status,
      ).toBe(409);
      expect(
        (await post(`/moderation/ops/emails/${sent.id}/retry`, admin)).status,
      ).toBe(409);
      expect(await auditOf(sent.id)).toHaveLength(0);
    },
    TIMEOUT,
  );
});
