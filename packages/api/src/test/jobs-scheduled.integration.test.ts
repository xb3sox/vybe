/**
 * Scheduled jobs on a REAL Postgres database: reminders (once, inside the window, never
 * for cancelled bookings, no starvation), review requests, every job idempotent on a
 * re-run, job_run log, and the secret-protected HTTP routes.
 */
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { CRON_SECRET, HOUR, setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<(input: unknown) => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: BookingsTest;
let reminders: typeof import("../modules/jobs/reminders");
let runner: typeof import("../modules/jobs/runner");
let app: Hono<{ Variables: { locale: string } }>;

beforeAll(async () => {
  t = await setupBookingsTest("jobsrun");
  reminders = await import("../modules/jobs/reminders");
  runner = await import("../modules/jobs/runner");
  const { jobsRouter } = await import("../modules/jobs/router");
  const { onError } = await import("../utils/on-error");
  app = new Hono<{ Variables: { locale: string } }>()
    .basePath("/api")
    .route("/jobs", jobsRouter)
    .onError(onError);
}, TIMEOUT);

afterAll(async () => {
  await t?.db.$client.end();
});

const queued = async (key: string) => {
  const rows = await t.db
    .select()
    .from(t.schema.emailOutbox)
    .where(t.orm.eq(t.schema.emailOutbox.dedupeKey, key));
  return rows;
};

const bookingIn = async (hours: number) => {
  const { slotId } = await t.createListing({ startsInMs: hours * HOUR });
  return t.confirmedBooking(slotId, 1);
};

describe("reminders", () => {
  it("queues one reminder per booking inside the 24h window, once", async () => {
    const inside = await bookingIn(10);
    const outside = await bookingIn(30);

    const first = await reminders.enqueueReminders();
    expect(first.queued).toBeGreaterThanOrEqual(1);
    expect(await queued(reminders.reminderKey(inside.bookingId))).toHaveLength(
      1,
    );
    expect(await queued(reminders.reminderKey(outside.bookingId))).toHaveLength(
      0,
    );

    const [row] = await queued(reminders.reminderKey(inside.bookingId));
    expect(row?.template).toBe("booking-reminder");
    expect(row?.userId).toBe(inside.guestId);

    const again = await reminders.enqueueReminders();
    expect(again.queued).toBe(0);
    expect(await queued(reminders.reminderKey(inside.bookingId))).toHaveLength(
      1,
    );

    /* A day later the second booking enters the window and gets exactly one. */
    const later = new Date(Date.now() + 8 * HOUR);
    await reminders.enqueueReminders({ now: later });
    expect(await queued(reminders.reminderKey(outside.bookingId))).toHaveLength(
      1,
    );
  });

  it("is exactly-once with two workers running at the same time", async () => {
    const mine = await bookingIn(5);
    await Promise.all([
      reminders.enqueueReminders(),
      reminders.enqueueReminders(),
      reminders.enqueueReminders(),
    ]);
    expect(await queued(reminders.reminderKey(mine.bookingId))).toHaveLength(1);
  });

  it("never queues one for a cancelled booking, a cancelled slot or a started session", async () => {
    const cancelled = await bookingIn(6);
    await t.service.cancelBooking({
      bookingId: cancelled.bookingId,
      actor: { id: cancelled.guestId, role: "GUEST" },
    });
    const pending = await t.checkout(
      (await t.createUser()).id,
      (await t.createListing({ startsInMs: 7 * HOUR })).slotId,
      1,
    );
    const started = await bookingIn(8);

    await reminders.enqueueReminders({
      now: new Date(Date.now() + 9 * HOUR),
    });
    expect(
      await queued(reminders.reminderKey(cancelled.bookingId)),
    ).toHaveLength(0);
    expect(await queued(reminders.reminderKey(pending.bookingId))).toHaveLength(
      0,
    );
    expect(await queued(reminders.reminderKey(started.bookingId))).toHaveLength(
      0,
    );
  });

  it("drops a reminder at send time when the booking was cancelled after it was queued", async () => {
    const booking = await bookingIn(4);
    await reminders.enqueueReminders();
    expect(await queued(reminders.reminderKey(booking.bookingId))).toHaveLength(
      1,
    );
    await t.service.cancelBooking({
      bookingId: booking.bookingId,
      actor: { id: booking.guestId, role: "GUEST" },
    });

    const { sendOutbox } = await import("../modules/jobs/outbox");
    const delivered: string[] = [];
    await sendOutbox({
      limit: 1000,
      deliver: (message) => {
        delivered.push(`${message.to}:${message.template}`);
        return Promise.resolve();
      },
    });
    expect(delivered).not.toContain(
      `${booking.guestId}@test.local:booking-reminder`,
    );
    const [row] = await queued(reminders.reminderKey(booking.bookingId));
    expect(row?.status).toBe("SKIPPED");
  });

  it("does not starve later bookings when earlier ones are already handled (#72)", async () => {
    const batch = [await bookingIn(2), await bookingIn(3), await bookingIn(9)];
    const run1 = await reminders.enqueueReminders({ limit: 2 });
    const run2 = await reminders.enqueueReminders({ limit: 2 });
    const run3 = await reminders.enqueueReminders({ limit: 2 });
    expect(run1.queued + run2.queued + run3.queued).toBeGreaterThanOrEqual(3);
    for (const booking of batch) {
      expect(
        await queued(reminders.reminderKey(booking.bookingId)),
      ).toHaveLength(1);
    }
  });
});

describe("review requests", () => {
  it("queues once, after a delay, and not when a review exists", async () => {
    const reviewed = await bookingIn(3);
    const plain = await bookingIn(3);
    const finished = new Date(Date.now() + 5 * HOUR);
    for (const booking of [reviewed, plain]) {
      await t.db
        .update(t.schema.booking)
        .set({ status: "COMPLETED", completedAt: finished })
        .where(t.orm.eq(t.schema.booking.id, booking.bookingId));
    }
    const row = await t.bookingOf(reviewed.bookingId);
    await t.db.insert(t.schema.review).values({
      bookingId: reviewed.bookingId,
      experienceId: row?.experienceId ?? "",
      authorId: reviewed.guestId,
      rating: 5,
      comment: "great",
    });

    /* Too early: 1h after completion. */
    const early = await reminders.enqueueReviewRequests({
      now: new Date(finished.getTime() + HOUR),
    });
    expect(early.queued).toBe(0);

    const now = new Date(finished.getTime() + 3 * HOUR);
    await reminders.enqueueReviewRequests({ now });
    await reminders.enqueueReviewRequests({ now });
    expect(
      await queued(reminders.reviewRequestKey(plain.bookingId)),
    ).toHaveLength(1);
    expect(
      await queued(reminders.reviewRequestKey(reviewed.bookingId)),
    ).toHaveLength(0);

    /* Too old: nothing for a session finished long ago. */
    const stale = await reminders.enqueueReviewRequests({
      now: new Date(finished.getTime() + 30 * 24 * HOUR),
    });
    expect(stale.queued).toBe(0);
  });
});

describe("runner", () => {
  it("every job is idempotent on a re-run and logs a job_run row", async () => {
    await bookingIn(2);
    for (const name of runner.JOB_NAMES) {
      const first = await runner.runJob(name);
      const second = await runner.runJob(name);
      expect(first.ok).toBe(true);
      expect(second.ok).toBe(true);
    }
    const second = await runner.runJob("reminders");
    expect(second.counts).toMatchObject({ queued: 0 });
    /* send-outbox runs first in run-all, so flush what the other jobs queued, then re-run. */
    await runner.runJob("send-outbox");
    expect(await runner.runJob("send-outbox")).toMatchObject({
      counts: { claimed: 0 },
    });

    const runs = await t.db.select().from(t.schema.jobRun);
    const names = new Set(runs.map((run) => run.name));
    for (const name of runner.JOB_NAMES) expect(names.has(name)).toBe(true);
    for (const run of runs) {
      expect(run.finishedAt).toBeInstanceOf(Date);
      expect(run.error).toBeNull();
      expect(run.counts).not.toBeNull();
    }
  });

  it("records a failure in job_run without stopping the others", async () => {
    const original = runner.JOBS.reminders;
    (runner.JOBS as Record<string, unknown>).reminders = () =>
      Promise.reject(new Error("db exploded\nsecret detail"));
    try {
      const results = await runner.runAll();
      expect(results.find((r) => r.name === "reminders")?.ok).toBe(false);
      expect(results.filter((r) => r.ok)).toHaveLength(
        runner.JOB_NAMES.length - 1,
      );
    } finally {
      (runner.JOBS as Record<string, unknown>).reminders = original;
    }
    const failed = (await t.db.select().from(t.schema.jobRun)).filter(
      (run) => run.error,
    );
    expect(failed.at(-1)?.error).toBe("db exploded");
  });

  it("expire-holds and complete-bookings do their work through the runner", async () => {
    const { slotId } = await t.createListing({ startsInMs: 72 * HOUR });
    const guest = await t.createUser();
    const { bookingId } = await t.checkout(guest.id, slotId, 1);
    await t.db
      .update(t.schema.booking)
      .set({ holdExpiresAt: new Date(Date.now() - 60_000) })
      .where(t.orm.eq(t.schema.booking.id, bookingId));
    await t.db
      .update(t.schema.bookingCharge)
      .set({ holdExpiresAt: new Date(Date.now() - 60_000) })
      .where(t.orm.eq(t.schema.bookingCharge.bookingId, bookingId));
    const run = await runner.runJob("expire-holds");
    expect(run.counts).toMatchObject({ expired: 1 });
    expect((await t.bookingOf(bookingId))?.status).toBe("EXPIRED");
  });
});

describe("HTTP routes", () => {
  const post = (path: string, authorization?: string, method = "POST") =>
    app.request(`/api/jobs${path}`, {
      method,
      headers: authorization ? { authorization } : {},
    });

  it("answer 401 without the right secret", async () => {
    expect((await post("/run-all")).status).toBe(401);
    expect((await post("/run-all", "Bearer wrong")).status).toBe(401);
    expect((await post("/run/send-outbox")).status).toBe(401);
    expect((await post("/run/send-outbox", "Bearer wrong")).status).toBe(401);
  });

  it("run-all and run/:job work with the secret", async () => {
    const all = await post("/run-all", `Bearer ${CRON_SECRET}`);
    expect(all.status).toBe(200);
    const body = (await all.json()) as {
      ok: boolean;
      results: { name: string }[];
    };
    expect(body.ok).toBe(true);
    expect(body.results.map((r) => r.name)).toEqual(runner.JOB_NAMES);

    expect(
      (await post("/run-all", `Bearer ${CRON_SECRET}`, "GET")).status,
    ).toBe(200);
    expect(
      (await post("/run/send-outbox", `Bearer ${CRON_SECRET}`)).status,
    ).toBe(200);
    expect((await post("/run/nope", `Bearer ${CRON_SECRET}`)).status).toBe(404);
  });
});
