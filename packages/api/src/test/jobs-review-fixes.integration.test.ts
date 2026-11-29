/**
 * Regression tests for the Codex review of the jobs PR: per-row outbox claims with a
 * bounded provider call and a stable Message-ID, meeting point never sent for cancelled
 * slots / non-guests / started sessions, review requests only after the session ended and
 * never for refunded bookings, refund attempts deferred (no starvation), sweep budget.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { HOUR, setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<(input: unknown) => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: BookingsTest;
let outbox: typeof import("../modules/jobs/outbox");
let enqueue: typeof import("../modules/jobs/enqueue");
let reminders: typeof import("../modules/jobs/reminders");

beforeAll(async () => {
  t = await setupBookingsTest("jobsfix");
  outbox = await import("../modules/jobs/outbox");
  enqueue = await import("../modules/jobs/enqueue");
  reminders = await import("../modules/jobs/reminders");
}, TIMEOUT);

afterAll(async () => {
  await t?.db.$client.end();
});

type Sent = { id: string; to: string; template: string };

const drain = async (now: Date, extra: { deliverTimeoutMs?: number } = {}) => {
  const sent: Sent[] = [];
  await outbox.sendOutbox({
    now,
    limit: 1000,
    ...extra,
    deliver: (message) => {
      sent.push(message);
      return Promise.resolve();
    },
  });
  return sent;
};

const outboxOf = async (key: string) => {
  const [row] = await t.db
    .select()
    .from(t.schema.emailOutbox)
    .where(t.orm.eq(t.schema.emailOutbox.dedupeKey, key));
  return row;
};

const bookingIn = async (hours: number, guests = 1) => {
  const { slotId } = await t.createListing({ startsInMs: hours * HOUR });
  const made = await t.confirmedBooking(slotId, guests);
  return { ...made, slotId };
};

describe("outbox delivery", () => {
  it("claims one row at a time, bounds a stuck provider call and passes the row id", async () => {
    const stuck = await t.createUser();
    const fine = await t.createUser();
    for (const user of [stuck, fine]) {
      await enqueue.enqueueEmail(t.db, {
        userId: user.id,
        template: "welcome",
        data: {},
        dedupeKey: `fix-welcome:${user.id}`,
      });
    }
    const seen: Sent[] = [];
    await outbox.sendOutbox({
      limit: 1000,
      deliverTimeoutMs: 50,
      deliver: (message) => {
        seen.push(message);
        /* The first provider call never answers. */
        return message.to === `${stuck.id}@test.local`
          ? new Promise(() => {})
          : Promise.resolve();
      },
    });

    const stuckRow = await outboxOf(`fix-welcome:${stuck.id}`);
    expect(stuckRow?.status).toBe("PENDING");
    expect(stuckRow?.lastError).toBe("delivery timed out");
    const fineRow = await outboxOf(`fix-welcome:${fine.id}`);
    expect(fineRow?.status).toBe("SENT");
    /* The provider got the stable id of the outbox row. */
    expect(seen.find((m) => m.to === `${fine.id}@test.local`)?.id).toBe(
      fineRow?.id,
    );
  });
});

describe("meeting point and reminders at send time", () => {
  it("sends nothing for a cancelled slot, even while the booking still reads CONFIRMED", async () => {
    const { bookingId, guestId, slotId } = await bookingIn(10);
    await reminders.enqueueReminders();
    await t.db
      .update(t.schema.availabilitySlot)
      .set({ status: "CANCELLED" })
      .where(t.orm.eq(t.schema.availabilitySlot.id, slotId));

    const sent = await drain(new Date());
    const mine = sent.filter((m) => m.to === `${guestId}@test.local`);
    expect(mine).toHaveLength(0);
    expect((await outboxOf(`booking-confirmed:${bookingId}`))?.status).toBe(
      "SKIPPED",
    );
    expect((await outboxOf(reminders.reminderKey(bookingId)))?.status).toBe(
      "SKIPPED",
    );
  });

  it("does not add the meeting point for anyone but the booking guest", async () => {
    const { bookingId } = await bookingIn(10);
    const stranger = await t.createUser();
    await enqueue.enqueueEmail(t.db, {
      userId: stranger.id,
      template: "booking-reminder",
      data: { bookingId },
      dedupeKey: `fix-stranger:${bookingId}`,
    });
    const sent = await drain(new Date());
    expect(sent.some((m) => m.to === `${stranger.id}@test.local`)).toBe(false);
    expect((await outboxOf(`fix-stranger:${bookingId}`))?.status).toBe(
      "SKIPPED",
    );
  });

  it("drops a delayed reminder once the session has started", async () => {
    const { bookingId, guestId } = await bookingIn(5);
    await reminders.enqueueReminders();
    const afterStart = new Date(Date.now() + 6 * HOUR);
    const sent = await drain(afterStart);
    expect(
      sent.some(
        (m) =>
          m.to === `${guestId}@test.local` && m.template === "booking-reminder",
      ),
    ).toBe(false);
    expect((await outboxOf(reminders.reminderKey(bookingId)))?.status).toBe(
      "SKIPPED",
    );
  });
});

describe("review requests", () => {
  const complete = async (bookingId: string, at: Date) =>
    t.db
      .update(t.schema.booking)
      .set({ status: "COMPLETED", completedAt: at })
      .where(t.orm.eq(t.schema.booking.id, bookingId));

  it("waits for the end of the session", async () => {
    const early = await bookingIn(10);
    /* Host marks it complete as soon as it starts; the session is 2 hours long. */
    const startedAt = new Date(Date.now() + 10 * HOUR);
    /* Marked complete well before the end, so only the end of the session can hold it back. */
    await complete(early.bookingId, new Date(startedAt.getTime() - 3 * HOUR));

    const during = await reminders.enqueueReviewRequests({
      now: new Date(startedAt.getTime() + HOUR),
    });
    expect(during.queued).toBe(0);

    const after = new Date(startedAt.getTime() + 3 * HOUR);
    await reminders.enqueueReviewRequests({ now: after });
    expect(
      await outboxOf(reminders.reviewRequestKey(early.bookingId)),
    ).toBeDefined();
  });

  it("is not sent for a fully refunded booking, at enqueue or at send time", async () => {
    const refunded = await bookingIn(10);
    const queuedLater = await bookingIn(10);
    const free = await (async () => {
      const { slotId } = await t.createListing({
        startsInMs: 10 * HOUR,
        priceHalalas: 0,
      });
      const guest = await t.createUser();
      const made = await t.service.createCheckout({
        userId: guest.id,
        slotId,
        guests: 1,
        idempotencyKey: `free_${Date.now()}_key`,
      });
      return { bookingId: made.bookingId, guestId: guest.id };
    })();
    const finished = new Date(Date.now() + 10 * HOUR);
    const now = new Date(finished.getTime() + 5 * HOUR);
    for (const booking of [refunded, queuedLater, free]) {
      await complete(booking.bookingId, finished);
    }
    const row = await t.bookingOf(refunded.bookingId);
    await t.db
      .update(t.schema.booking)
      .set({ refundedHalalas: row?.totalHalalas ?? 0 })
      .where(t.orm.eq(t.schema.booking.id, refunded.bookingId));

    /* Queue one for `queuedLater`, refund it afterwards: dropped at send time. */
    await reminders.enqueueReviewRequests({ now });
    expect(
      await outboxOf(reminders.reviewRequestKey(refunded.bookingId)),
    ).toBeUndefined();
    expect(
      await outboxOf(reminders.reviewRequestKey(free.bookingId)),
    ).toBeDefined();
    const queuedRow = await t.bookingOf(queuedLater.bookingId);
    await t.db
      .update(t.schema.booking)
      .set({ refundedHalalas: queuedRow?.totalHalalas ?? 0 })
      .where(t.orm.eq(t.schema.booking.id, queuedLater.bookingId));

    const sent = await drain(now);
    expect(
      sent.some(
        (m) =>
          m.to === `${queuedLater.guestId}@test.local` &&
          m.template === "review-request",
      ),
    ).toBe(false);
    expect(
      sent.some(
        (m) =>
          m.to === `${free.guestId}@test.local` &&
          m.template === "review-request",
      ),
    ).toBe(true);
  });
});

describe("refund sweep", () => {
  it("defers an unresolved attempt and only picks due ones", async () => {
    const { slotId } = await t.createListing({ startsInMs: 10 * HOUR });
    const { bookingId, guestId, providerRef } = await t.confirmedBooking(
      slotId,
      2,
    );
    t.payments.fakePaymentControls.timeoutRefunds(providerRef, 1);
    await t.service.cancelBooking({
      bookingId,
      actor: { id: guestId, role: "GUEST" },
    });
    const [attempt] = await t.db
      .select()
      .from(t.schema.bookingRefund)
      .where(t.orm.eq(t.schema.bookingRefund.bookingId, bookingId));
    expect(attempt?.status).toBe("PENDING");
    expect(attempt?.nextAttemptAt).toBeInstanceOf(Date);

    /* Not due yet: the sweep leaves it alone. */
    const early = await t.service.resolvePendingRefunds({
      now: new Date(),
    });
    expect(early.attempted).toBe(0);

    /* Due later: it is picked up and resolved. */
    const due = await t.service.resolvePendingRefunds({
      now: new Date(Date.now() + t.service.REFUND_RETRY_GRACE_MS + 60_000),
    });
    expect(due.attempted).toBeGreaterThanOrEqual(1);
  });

  it("a stuck attempt does not starve a newer one", async () => {
    const make = async () => {
      const { slotId } = await t.createListing({ startsInMs: 10 * HOUR });
      const made = await t.confirmedBooking(slotId, 2);
      t.payments.fakePaymentControls.timeoutRefunds(made.providerRef, 1);
      await t.service.cancelBooking({
        bookingId: made.bookingId,
        actor: { id: made.guestId, role: "GUEST" },
      });
      return made.bookingId;
    };
    const older = await make();
    const newer = await make();
    const farFuture = new Date(Date.now() + 24 * HOUR);
    await t.db
      .update(t.schema.bookingRefund)
      .set({ nextAttemptAt: farFuture })
      .where(t.orm.eq(t.schema.bookingRefund.bookingId, older));
    await t.db
      .update(t.schema.bookingRefund)
      .set({ nextAttemptAt: new Date(Date.now() - 1000) })
      .where(t.orm.eq(t.schema.bookingRefund.bookingId, newer));

    const run = await t.service.resolvePendingRefunds({ limit: 1 });
    expect(run.attempted).toBe(1);
    const [newerRow] = await t.db
      .select()
      .from(t.schema.bookingRefund)
      .where(t.orm.eq(t.schema.bookingRefund.bookingId, newer));
    const [olderRow] = await t.db
      .select()
      .from(t.schema.bookingRefund)
      .where(t.orm.eq(t.schema.bookingRefund.bookingId, older));
    expect(newerRow?.postedAt).not.toBeNull();
    expect(olderRow?.status).toBe("PENDING");
  });

  it("caps cancelled-slot work by bookings per invocation and continues next run", async () => {
    /* Earlier tests left cancelled slots with live bookings: settle them first. */
    await t.service.retryCancelledSlots(50);
    const { slotId } = await t.createListing({
      startsInMs: 30 * HOUR,
      capacity: 6,
    });
    const guests: { bookingId: string }[] = [];
    for (let index = 0; index < 3; index += 1) {
      guests.push(await t.confirmedBooking(slotId, 1));
    }
    await t.db
      .update(t.schema.availabilitySlot)
      .set({ status: "CANCELLED" })
      .where(t.orm.eq(t.schema.availabilitySlot.id, slotId));

    const live = async () =>
      (await Promise.all(guests.map((g) => t.bookingOf(g.bookingId)))).filter(
        (row) => row?.status === "CONFIRMED",
      ).length;

    const first = await t.service.retryCancelledSlots(50, { maxBookings: 1 });
    expect(first.flatMap((r) => r.cancelled)).toHaveLength(1);
    expect(await live()).toBe(2);

    const deadline = await t.service.retryCancelledSlots(50, {
      deadline: Date.now() - 1,
    });
    expect(deadline).toHaveLength(0);
    expect(await live()).toBe(2);

    await t.service.retryCancelledSlots(50, { maxBookings: 10 });
    expect(await live()).toBe(0);
  });
});
