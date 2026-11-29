/**
 * Booking lifecycle on a REAL Postgres database (`<DATABASE_URL db>_test_bklife`)
 * with the fake provider: hold expiry, refund tiers, amendments, ownership,
 * slot cancellation, completion. Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { CRON_SECRET, HOUR, setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
const DAY = 24 * HOUR;
let t: BookingsTest;

beforeAll(async () => {
  t = await setupBookingsTest("bklife");
}, TIMEOUT);

afterAll(async () => {
  await t?.db.$client.end();
});

const guestActor = (id: string) => ({ id, role: "GUEST" });

describe("hold expiry", () => {
  it("releases seats exactly once across parallel runs, then refunds a late payment", async () => {
    const guest = await t.createUser();
    const { slotId } = await t.createListing({ capacity: 4 });
    const { bookingId, providerRef } = await t.checkout(guest.id, slotId, 3);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(1);

    const later = new Date(Date.now() + 16 * 60_000);
    const runs = await Promise.all([
      t.service.expireHolds({ now: later }),
      t.service.expireHolds({ now: later }),
      t.service.expireHolds({ now: later }),
    ]);
    expect(runs.reduce((sum, run) => sum + run.expired, 0)).toBe(1);
    expect((await t.bookingOf(bookingId))?.status).toBe("EXPIRED");
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);
    expect((await t.service.expireHolds({ now: later })).expired).toBe(0);

    /* The guest pays anyway (webhook arrives late): captured, then refunded in full. */
    await t.payAndWebhook(providerRef);
    await t.deliverWebhook(providerRef);
    const movements = await t.movementsOf(bookingId);
    expect(movements.map((row) => row.type).sort()).toEqual([
      "CAPTURE",
      "REFUND",
    ]);
    expect((await t.bookingOf(bookingId))?.status).toBe("EXPIRED");
    expect((await t.paymentOf(bookingId))?.status).toBe("REFUNDED");
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);
  });

  it("is reachable only with the cron secret", async () => {
    const path = "/bookings/cron/expire-holds";
    expect((await t.call(path, null, { method: "POST" })).status).toBe(401);
    expect(
      (
        await t.call(path, null, {
          method: "POST",
          headers: { authorization: "Bearer wrong" },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await t.call(path, null, {
          method: "POST",
          headers: { authorization: `Bearer ${CRON_SECRET}` },
        })
      ).status,
    ).toBe(200);
  });
});

describe("guest cancellation refund tiers (Asia/Riyadh)", () => {
  /* 20:00 in Riyadh (UTC+3, no DST) on a fixed future day. */
  const startsAt = new Date("2027-03-12T20:00:00+03:00");

  it("is pinned to a Riyadh-local session time", () => {
    const local = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Riyadh",
      hour: "2-digit",
      minute: "2-digit",
    }).format(startsAt);
    expect(local).toBe("20:00");
  });

  it("refunds in full at exactly 24h before start (20:00 the day before)", async () => {
    const { slotId } = await t.createListing({ startsAt });
    const { bookingId, guestId } = await t.confirmedBooking(slotId, 2);
    const result = await t.service.cancelBooking({
      bookingId,
      actor: guestActor(guestId),
      now: new Date(startsAt.getTime() - DAY),
    });
    expect(result.refundedHalalas).toBe(22_400);
    expect((await t.paymentOf(bookingId))?.status).toBe("REFUNDED");
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(10);
  });

  it("refunds half of (total − fee) one millisecond after the boundary", async () => {
    const { slotId } = await t.createListing({ startsAt });
    const { bookingId, guestId } = await t.confirmedBooking(slotId, 2);
    const result = await t.service.cancelBooking({
      bookingId,
      actor: guestActor(guestId),
      now: new Date(startsAt.getTime() - DAY + 1),
    });
    expect(result.refundedHalalas).toBe(10_000);
    const booking = await t.bookingOf(bookingId);
    expect(booking).toMatchObject({
      status: "CANCELLED",
      refundedHalalas: 10_000,
    });
    expect((await t.paymentOf(bookingId))?.status).toBe("PARTIALLY_REFUNDED");
    const refunds = (await t.movementsOf(bookingId)).filter(
      (row) => row.type === "REFUND",
    );
    expect(refunds).toHaveLength(1);
  });

  it("refuses a guest cancellation at start; host/admin cancellations refund in full", async () => {
    const { slotId, hostId } = await t.createListing({ startsAt });
    const late = await t.confirmedBooking(slotId, 1);
    await expect(
      t.service.cancelBooking({
        bookingId: late.bookingId,
        actor: guestActor(late.guestId),
        now: startsAt,
      }),
    ).rejects.toMatchObject({ code: "bookings:error.tooLate" });

    const byHost = await t.service.cancelBooking({
      bookingId: late.bookingId,
      actor: { id: hostId, role: "HOST" },
      now: new Date(startsAt.getTime() - HOUR),
    });
    expect(byHost.refundedHalalas).toBe(11_200);
  });
});

describe("amendments", () => {
  it("amend 4 → 2 refunds the difference, then cancel refunds exactly what is still held (#64)", async () => {
    const { slotId } = await t.createListing({ capacity: 6 });
    const { bookingId, guestId } = await t.confirmedBooking(slotId, 4);
    const before = await t.bookingOf(bookingId);
    expect(before?.totalHalalas).toBe(44_800);

    const amended = await t.service.amendBooking({
      bookingId,
      actor: guestActor(guestId),
      guests: 2,
      version: before?.version ?? 0,
    });
    expect(amended).toMatchObject({
      outcome: "REFUNDED",
      refundedHalalas: 22_400,
    });
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);
    expect((await t.paymentOf(bookingId))?.status).toBe("PARTIALLY_REFUNDED");

    const cancelled = await t.service.cancelBooking({
      bookingId,
      actor: guestActor(guestId),
    });
    expect(cancelled.refundedHalalas).toBe(22_400);

    const movements = await t.movementsOf(bookingId);
    const sum = (type: string) =>
      movements
        .filter((row) => row.type === type)
        .reduce((total, row) => total + row.amountHalalas, 0);
    expect(sum("CAPTURE")).toBe(44_800);
    expect(sum("REFUND")).toBe(44_800);
    expect(await t.paymentOf(bookingId)).toMatchObject({
      status: "REFUNDED",
      refundedHalalas: 44_800,
    });
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(6);
  });

  it("amend 2 → 3 charges the difference, applies only after the provider confirms, and a stale version is refused", async () => {
    const { slotId } = await t.createListing({ capacity: 6 });
    const { bookingId, guestId } = await t.confirmedBooking(slotId, 2);
    const version = (await t.bookingOf(bookingId))?.version ?? 0;

    const amended = await t.service.amendBooking({
      bookingId,
      actor: guestActor(guestId),
      guests: 3,
      version,
    });
    expect(amended).toMatchObject({
      outcome: "PAYMENT_REQUIRED",
      deltaHalalas: 11_200,
    });
    expect((await t.bookingOf(bookingId))?.guests).toBe(2);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(3);

    await expect(
      t.service.amendBooking({
        bookingId,
        actor: guestActor(guestId),
        guests: 4,
        version: version - 1,
      }),
    ).rejects.toMatchObject({ code: "bookings:error.staleVersion" });

    const created = await t.service.ensureProviderPayment({
      chargeId: amended.chargeId ?? "",
      locale: "en",
    });
    await t.payAndWebhook(created.providerRef ?? "");
    await t.deliverWebhook(created.providerRef ?? "");
    const booking = await t.bookingOf(bookingId);
    expect(booking).toMatchObject({ guests: 3, totalHalalas: 33_600 });
    expect(
      (await t.movementsOf(bookingId)).filter((row) => row.type === "CAPTURE"),
    ).toHaveLength(2);

    /* Full refund is split across both provider charges, newest first. */
    const cancelled = await t.service.cancelBooking({
      bookingId,
      actor: guestActor(guestId),
    });
    expect(cancelled.refundedHalalas).toBe(33_600);
    const refunds = (await t.movementsOf(bookingId)).filter(
      (row) => row.type === "REFUND",
    );
    expect(
      refunds.map((row) => row.amountHalalas).sort((a, b) => a - b),
    ).toEqual([11_200, 22_400]);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(6);
  });

  it("an unpaid increase expires and gives back only the extra seats", async () => {
    const { slotId } = await t.createListing({ capacity: 6 });
    const { bookingId, guestId } = await t.confirmedBooking(slotId, 2);
    const version = (await t.bookingOf(bookingId))?.version ?? 0;
    await t.service.amendBooking({
      bookingId,
      actor: guestActor(guestId),
      guests: 5,
      version,
    });
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(1);

    await t.service.expireHolds({ now: new Date(Date.now() + 16 * 60_000) });
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);
    expect((await t.bookingOf(bookingId))?.status).toBe("CONFIRMED");
  });
});

describe("ownership (HTTP)", () => {
  it("another user cannot read, cancel or amend someone else's booking", async () => {
    const owner = await t.signIn();
    const stranger = await t.signIn();
    const { slotId } = await t.createListing();
    const { bookingId } = await t.confirmedBooking(slotId, 1, owner.id);

    expect((await t.call(`/bookings/${bookingId}`, owner)).status).toBe(200);
    expect((await t.call(`/bookings/${bookingId}`, stranger)).status).toBe(404);
    expect(
      (
        await t.call(`/bookings/${bookingId}/cancel`, stranger, {
          method: "POST",
          json: {},
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await t.call(`/bookings/${bookingId}/amend`, stranger, {
          method: "POST",
          json: { guests: 2, version: 2 },
        })
      ).status,
    ).toBe(404);
    expect((await t.bookingOf(bookingId))?.status).toBe("CONFIRMED");

    const list = (await (await t.call("/bookings", stranger)).json()) as {
      upcoming: unknown[];
    };
    expect(list.upcoming).toHaveLength(0);
  });
});

describe("slot cancellation (#65)", () => {
  it("refunds every booking in full; a failed refund is retried while the others succeed", async () => {
    const { slotId, hostId } = await t.createListing({ capacity: 10 });
    const first = await t.confirmedBooking(slotId, 2);
    const second = await t.confirmedBooking(slotId, 3);
    t.payments.fakePaymentControls.failRefunds(second.providerRef, 1);

    const result = await t.service.cancelSlot({
      slotId,
      actor: { id: hostId, role: "HOST" },
    });
    expect(result.cancelled.map((row) => row.bookingId)).toEqual([
      first.bookingId,
    ]);
    expect(result.failed.map((row) => row.bookingId)).toEqual([
      second.bookingId,
    ]);
    expect((await t.slotOf(slotId))?.status).toBe("CANCELLED");
    expect((await t.bookingOf(second.bookingId))?.status).toBe("CONFIRMED");

    /* A cancelled slot can never complete or earn. */
    await expect(
      t.service.completeBooking({
        bookingId: second.bookingId,
        actor: { id: hostId, role: "HOST" },
        now: new Date(Date.now() + 100 * HOUR),
      }),
    ).rejects.toMatchObject({ code: "bookings:error.notComplete" });
    await t.service.completeDueBookings(new Date(Date.now() + 100 * HOUR));
    expect((await t.bookingOf(second.bookingId))?.status).toBe("CONFIRMED");

    await t.service.retryCancelledSlots();
    expect(await t.bookingOf(second.bookingId)).toMatchObject({
      status: "CANCELLED",
      refundedHalalas: 33_600,
    });
    expect((await t.paymentOf(first.bookingId))?.status).toBe("REFUNDED");
    expect((await t.slotOf(slotId))?.status).toBe("CANCELLED");
  });

  it("only the listing's host or an admin can cancel a slot", async () => {
    const { slotId } = await t.createListing();
    const otherHost = await t.createUser("HOST");
    await expect(
      t.service.cancelSlot({
        slotId,
        actor: { id: otherHost.id, role: "HOST" },
      }),
    ).rejects.toMatchObject({ code: "bookings:error.notFound" });
    expect((await t.slotOf(slotId))?.status).toBe("OPEN");
  });
});

describe("completion", () => {
  it("completes a paid booking after start; the earnings ledger only sees settled captures", async () => {
    const { slotId, hostId, startsAt } = await t.createListing({
      startsInMs: 2 * HOUR,
    });
    const paid = await t.confirmedBooking(slotId, 1);
    const unpaid = await t.checkout((await t.createUser()).id, slotId, 1);

    await expect(
      t.service.completeBooking({
        bookingId: paid.bookingId,
        actor: { id: hostId, role: "HOST" },
      }),
    ).rejects.toMatchObject({ code: "bookings:error.notComplete" });

    const after = new Date(startsAt.getTime() + 3 * HOUR);
    await t.service.completeDueBookings(after);
    expect((await t.bookingOf(paid.bookingId))?.status).toBe("COMPLETED");
    expect((await t.bookingOf(unpaid.bookingId))?.status).toBe(
      "PENDING_PAYMENT",
    );

    const payment = await t.paymentOf(paid.bookingId);
    const totals = await t.db.transaction((tx) =>
      t.service.settledTotals(tx, payment?.id ?? ""),
    );
    expect(totals).toEqual({ captured: 11_200, refunded: 0, held: 11_200 });
    const unpaidPayment = await t.paymentOf(unpaid.bookingId);
    const none = await t.db.transaction((tx) =>
      t.service.settledTotals(tx, unpaidPayment?.id ?? ""),
    );
    expect(none.captured).toBe(0);
  });
});
