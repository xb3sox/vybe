/**
 * Email outbox on a REAL Postgres database: dedupe, atomic enqueue, exactly-once under
 * concurrent senders, retry with backoff, give-up, locale selection, skipped recipients.
 * The email provider is mocked at its boundary (`@workspace/email/server`).
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<(input: unknown) => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: BookingsTest;
let outbox: typeof import("../modules/jobs/outbox");
let enqueue: typeof import("../modules/jobs/enqueue");
let sendEmail: ReturnType<typeof vi.fn>;

beforeAll(async () => {
  t = await setupBookingsTest("jobsbox");
  outbox = await import("../modules/jobs/outbox");
  enqueue = await import("../modules/jobs/enqueue");
  sendEmail = (await import("@workspace/email/server"))
    .sendEmail as unknown as ReturnType<typeof vi.fn>;
}, TIMEOUT);

afterAll(async () => {
  await t?.db.$client.end();
});

beforeEach(() => {
  sendEmail.mockReset();
  sendEmail.mockResolvedValue(undefined);
});

let counter = 0;
const key = (prefix = "k") => `${prefix}:${Date.now()}:${(counter += 1)}`;

const rowByKey = async (dedupeKey: string) => {
  const [row] = await t.db
    .select()
    .from(t.schema.emailOutbox)
    .where(t.orm.eq(t.schema.emailOutbox.dedupeKey, dedupeKey));
  return row;
};

const queueWelcome = async (userId: string, dedupeKey = key("welcome")) => {
  await enqueue.enqueueEmail(t.db, {
    userId,
    template: "welcome",
    data: {},
    dedupeKey,
  });
  return dedupeKey;
};

describe("enqueueEmail", () => {
  it("queues once per dedupe key", async () => {
    const user = await t.createUser();
    const dedupeKey = key();
    const first = await enqueue.enqueueEmail(t.db, {
      userId: user.id,
      template: "welcome",
      data: {},
      dedupeKey,
    });
    const second = await enqueue.enqueueEmail(t.db, {
      userId: user.id,
      template: "welcome",
      data: { changed: true },
      dedupeKey,
    });
    expect([first, second]).toEqual([true, false]);

    const rows = await t.db
      .select()
      .from(t.schema.emailOutbox)
      .where(t.orm.eq(t.schema.emailOutbox.dedupeKey, dedupeKey));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("PENDING");
    expect(rows[0]?.data).toEqual({});
  });

  it("exists only if the surrounding transaction commits", async () => {
    const user = await t.createUser();
    const dedupeKey = key("rolled-back");
    await expect(
      t.db.transaction(async (tx) => {
        await enqueue.enqueueEmail(tx, {
          userId: user.id,
          template: "welcome",
          data: {},
          dedupeKey,
        });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await rowByKey(dedupeKey)).toBeUndefined();
  });

  it("copies the saved locale of the recipient, Arabic by default", async () => {
    const arabic = await t.createUser();
    const english = await t.createUser();
    await t.db
      .update(t.schema.user)
      .set({ locale: "en" })
      .where(t.orm.eq(t.schema.user.id, english.id));
    const arKey = await queueWelcome(arabic.id);
    const enKey = await queueWelcome(english.id);
    expect((await rowByKey(arKey))?.locale).toBe("ar");
    expect((await rowByKey(enKey))?.locale).toBe("en");
  });
});

describe("sendOutbox", () => {
  it("sends in the recipient locale, to the recipient address, and marks SENT", async () => {
    const english = await t.createUser();
    await t.db
      .update(t.schema.user)
      .set({ locale: "en", name: "Layla Hassan" })
      .where(t.orm.eq(t.schema.user.id, english.id));
    const dedupeKey = await queueWelcome(english.id);

    const result = await outbox.sendOutbox({ limit: 1000 });
    expect(result.sent).toBeGreaterThanOrEqual(1);

    const call = sendEmail.mock.calls.find(
      ([input]) => (input as { to: string }).to === `${english.id}@test.local`,
    )?.[0] as { template: string; locale: string; variables: { name: string } };
    expect(call.template).toBe("welcome");
    expect(call.locale).toBe("en");
    expect(call.variables.name).toBe("Layla");

    const row = await rowByKey(dedupeKey);
    expect(row?.status).toBe("SENT");
    expect(row?.sentAt).toBeInstanceOf(Date);
    expect(row?.attempts).toBe(1);

    /* Re-running never sends it again. */
    sendEmail.mockClear();
    await outbox.sendOutbox({ limit: 1000 });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends each row exactly once with several concurrent senders", async () => {
    const user = await t.createUser();
    const total = 24;
    const keys: string[] = [];
    for (let index = 0; index < total; index += 1) {
      const dedupeKey = key(`race${index}`);
      keys.push(dedupeKey);
      await enqueue.enqueueEmail(t.db, {
        userId: user.id,
        template: "welcome",
        data: { marker: dedupeKey },
        dedupeKey,
      });
    }

    const delivered: string[] = [];
    const deliver = async (message: { variables: Record<string, unknown> }) => {
      await new Promise((resolve) => setTimeout(resolve, 15));
      delivered.push(String(message.variables.marker));
    };

    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (;;) {
          const run = await outbox.sendOutbox({ limit: 5, deliver });
          if (run.claimed === 0) break;
        }
      }),
    );

    const mine = delivered.filter((marker) => keys.includes(marker));
    expect(mine).toHaveLength(total);
    expect(new Set(mine).size).toBe(total);
    for (const dedupeKey of keys) {
      const row = await rowByKey(dedupeKey);
      expect(row?.status).toBe("SENT");
      expect(row?.attempts).toBe(1);
    }
  });

  it("retries with exponential backoff, then succeeds", async () => {
    const user = await t.createUser();
    const dedupeKey = await queueWelcome(user.id);
    const now = new Date(Date.now() + 10 * 60_000);
    const failing = vi.fn<() => Promise<void>>(() =>
      Promise.reject(new Error("smtp down")),
    );

    const first = await outbox.sendOutbox({
      now,
      limit: 1000,
      deliver: failing,
    });
    expect(first.retried).toBeGreaterThanOrEqual(1);
    let row = await rowByKey(dedupeKey);
    expect(row?.status).toBe("PENDING");
    expect(row?.attempts).toBe(1);
    expect(row?.lastError).toBe("smtp down");
    expect(row?.nextAttemptAt.getTime()).toBe(now.getTime() + 60_000);

    /* Not due yet: nothing is claimed for it. */
    failing.mockClear();
    await outbox.sendOutbox({
      now: new Date(now.getTime() + 30_000),
      limit: 1000,
      deliver: failing,
    });
    expect(failing).not.toHaveBeenCalled();

    /* Second failure doubles the wait. */
    const later = new Date(now.getTime() + 61_000);
    await outbox.sendOutbox({ now: later, limit: 1000, deliver: failing });
    row = await rowByKey(dedupeKey);
    expect(row?.attempts).toBe(2);
    expect(row?.nextAttemptAt.getTime()).toBe(later.getTime() + 120_000);

    const ok = vi.fn<() => Promise<void>>(() => Promise.resolve());
    await outbox.sendOutbox({
      now: new Date(later.getTime() + 121_000),
      limit: 1000,
      deliver: ok,
    });
    row = await rowByKey(dedupeKey);
    expect(row?.status).toBe("SENT");
    expect(row?.attempts).toBe(3);
    expect(row?.lastError).toBeNull();
  });

  it("gives up after the maximum attempts and never touches the row again", async () => {
    const user = await t.createUser();
    const dedupeKey = await queueWelcome(user.id);
    const failing = vi.fn<() => Promise<void>>(() =>
      Promise.reject(new Error("rejected by provider")),
    );

    let now = Date.now() + 100 * 60 * 60_000;
    for (let attempt = 1; attempt <= outbox.MAX_ATTEMPTS; attempt += 1) {
      now += 7 * 60 * 60_000;
      await outbox.sendOutbox({
        now: new Date(now),
        limit: 1000,
        deliver: failing,
      });
    }
    const row = await rowByKey(dedupeKey);
    expect(row?.status).toBe("FAILED");
    expect(row?.attempts).toBe(outbox.MAX_ATTEMPTS);
    expect(row?.lastError).toBe("rejected by provider");

    failing.mockClear();
    await outbox.sendOutbox({
      now: new Date(now + 24 * 60 * 60_000),
      limit: 1000,
      deliver: failing,
    });
    expect(failing).not.toHaveBeenCalled();
  });

  it("re-claims a row whose worker died, once the lease has run out", async () => {
    const user = await t.createUser();
    const dedupeKey = await queueWelcome(user.id);
    const start = new Date(Date.now() + 1000 * 60 * 60_000);

    /* A worker claims the row and dies without settling it: SENDING with a live lease. */
    await t.db
      .update(t.schema.emailOutbox)
      .set({
        status: "SENDING",
        attempts: 1,
        nextAttemptAt: new Date(start.getTime() + 3 * 60_000),
      })
      .where(t.orm.eq(t.schema.emailOutbox.dedupeKey, dedupeKey));

    /* Inside the lease nobody else takes it. */
    const ok = vi.fn<(message: { to: string }) => Promise<void>>(() =>
      Promise.resolve(),
    );
    await outbox.sendOutbox({
      now: new Date(start.getTime() + 60_000),
      limit: 1000,
      deliver: ok,
    });
    expect(
      ok.mock.calls.some(
        ([message]) =>
          (message as { to: string }).to === `${user.id}@test.local`,
      ),
    ).toBe(false);

    /* After the lease it is sent by the next worker. */
    await outbox.sendOutbox({
      now: new Date(start.getTime() + 6 * 60_000),
      limit: 1000,
      deliver: ok,
    });
    const mine = ok.mock.calls.filter(
      ([message]) => (message as { to: string }).to === `${user.id}@test.local`,
    );
    expect(mine).toHaveLength(1);
    const row = await rowByKey(dedupeKey);
    expect(row?.status).toBe("SENT");
    expect(row?.attempts).toBe(2);
  });

  it("skips (and does not send to) deleted or suspended accounts", async () => {
    const deleted = await t.createUser();
    const banned = await t.createUser();
    await t.db
      .update(t.schema.user)
      .set({ deletedAt: new Date() })
      .where(t.orm.eq(t.schema.user.id, deleted.id));
    await t.db
      .update(t.schema.user)
      .set({ banned: true })
      .where(t.orm.eq(t.schema.user.id, banned.id));
    const first = await queueWelcome(deleted.id);
    const second = await queueWelcome(banned.id);

    const deliver = vi.fn<(message: { to: string }) => Promise<void>>(() =>
      Promise.resolve(),
    );
    await outbox.sendOutbox({ limit: 1000, deliver });
    const recipients = deliver.mock.calls.map(
      ([message]) => (message as { to: string }).to,
    );
    expect(recipients).not.toContain(`${deleted.id}@test.local`);
    expect(recipients).not.toContain(`${banned.id}@test.local`);
    expect((await rowByKey(first))?.status).toBe("SKIPPED");
    expect((await rowByKey(second))?.status).toBe("SKIPPED");
  });
});
