/**
 * Refund safety + payment edge cases on a REAL Postgres database
 * (`<DATABASE_URL db>_test_bkrefund`) with the fake provider: refund
 * attempts never sent twice, external refunds reconciled, slot-cancel
 * fairness, invoice callback, pre-refunded payments, session-start cutoff,
 * provider minimum / free bookings. Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { HOUR, setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: BookingsTest;

beforeAll(async () => {
  t = await setupBookingsTest("bkrefund");
}, TIMEOUT);

afterAll(async () => {
  await t?.db.$client.end();
});

const guestActor = (id: string) => ({ id, role: "GUEST" });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const refundsOf = async (bookingId: string) =>
  (await t.movementsOf(bookingId))
    .filter((row) => row.type === "REFUND")
    .map((row) => row.amountHalalas)
    .sort((a, b) => a - b);

describe("refund attempts (#1, #2, #7)", () => {
  it("a refund that timed out is resolved from the provider, never sent twice", async () => {
    /* Inside 24h: the guest is owed half of (total − fee) = 10 000 of 22 400. */
    const { slotId } = await t.createListing({ startsInMs: 10 * HOUR });
    const { bookingId, guestId, providerRef } = await t.confirmedBooking(
      slotId,
      2,
    );
    t.payments.fakePaymentControls.timeoutRefunds(providerRef, 1);

    const result = await t.service.cancelBooking({
      bookingId,
      actor: guestActor(guestId),
    });
    /* Money moved at the provider, but we only know it was sent. */
    expect(result).toMatchObject({
      status: "CANCELLED",
      refundedHalalas: 0,
      pendingRefundHalalas: 10_000,
    });
    expect(
      t.payments.fakePaymentControls.peek(providerRef).refundedHalalas,
    ).toBe(10_000);

    /* Resolution reads the charge back and closes the attempt WITHOUT a second request. */
    await t.service.resolvePendingRefunds();
    await t.service.resolvePendingRefunds({
      now: new Date(Date.now() + t.service.REFUND_RETRY_GRACE_MS + 60_000),
    });
    expect(
      t.payments.fakePaymentControls.peek(providerRef).refundedHalalas,
    ).toBe(10_000);
    expect(await refundsOf(bookingId)).toEqual([10_000]);
    expect(await t.bookingOf(bookingId)).toMatchObject({
      refundedHalalas: 10_000,
    });
    expect((await t.paymentOf(bookingId))?.status).toBe("PARTIALLY_REFUNDED");
  });

  it("a refund made outside Vybe is reconciled before the rest is computed", async () => {
    const { slotId, hostId } = await t.createListing();
    const { bookingId, providerRef } = await t.confirmedBooking(slotId, 2);
    /* An operator refunds 10 000 in the provider dashboard. */
    t.payments.fakePaymentControls.externalRefund(providerRef, 10_000);

    const result = await t.service.cancelBooking({
      bookingId,
      actor: { id: hostId, role: "HOST" },
    });
    expect(result).toMatchObject({
      refundedHalalas: 12_400,
      pendingRefundHalalas: 0,
    });
    expect(await refundsOf(bookingId)).toEqual([10_000, 12_400]);
    expect(
      t.payments.fakePaymentControls.peek(providerRef).refundedHalalas,
    ).toBe(22_400);
    expect((await t.paymentOf(bookingId))?.status).toBe("REFUNDED");
  });
});

describe("slot cancelled before the guest cancels (#3)", () => {
  it("a guest cancelling inside 24h on a cancelled slot still gets a full refund", async () => {
    const { slotId } = await t.createListing({ startsInMs: 10 * HOUR });
    const { bookingId, guestId } = await t.confirmedBooking(slotId, 2);
    await t.db
      .update(t.schema.availabilitySlot)
      .set({ status: "CANCELLED" })
      .where(t.orm.eq(t.schema.availabilitySlot.id, slotId));

    const result = await t.service.cancelBooking({
      bookingId,
      actor: guestActor(guestId),
    });
    expect(result.refundedHalalas).toBe(22_400);
  });
});

describe("invoice callback (#4)", () => {
  it("only triggers a fetch-to-confirm for one of our invoices", async () => {
    const guest = await t.createUser();
    const { slotId } = await t.createListing();
    const { bookingId, providerRef } = await t.checkout(guest.id, slotId, 1);

    const post = (body: unknown) =>
      t.app.request("/api/payments/callbacks/fake", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    /* Not paid yet: a forged "paid" invoice body changes nothing. */
    const early = await post({ id: providerRef, status: "paid", amount: 1 });
    expect(early.status).toBe(200);
    expect((await t.bookingOf(bookingId))?.status).toBe("PENDING_PAYMENT");

    t.payments.fakePaymentControls.settle(providerRef, "paid");
    expect((await post({ id: providerRef })).status).toBe(200);
    expect((await t.bookingOf(bookingId))?.status).toBe("CONFIRMED");

    expect((await post({ id: "inv_unknown" })).status).toBe(200);
    expect((await post({ nope: true })).status).toBe(400);
    expect((await post({ id: providerRef })).status).toBe(200);
    expect(await t.movementsOf(bookingId)).toHaveLength(1);
  });
});

describe("payment already refunded at the provider (#5)", () => {
  it("is captured, the refund ledgered, nothing confirmed, seats released", async () => {
    const guest = await t.createUser();
    const { slotId } = await t.createListing({ capacity: 4 });
    const { bookingId, providerRef } = await t.checkout(guest.id, slotId, 2);
    t.payments.fakePaymentControls.settle(providerRef, "paid");
    t.payments.fakePaymentControls.externalRefund(providerRef, 5_000);

    await t.deliverWebhook(providerRef);
    expect((await t.bookingOf(bookingId))?.status).toBe("EXPIRED");
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);
    const movements = await t.movementsOf(bookingId);
    expect(movements.filter((row) => row.type === "CAPTURE")).toHaveLength(1);
    /* 5 000 refunded by the operator + the remaining 17 400 by us. */
    expect(await refundsOf(bookingId)).toEqual([5_000, 17_400]);
    expect(
      t.payments.fakePaymentControls.peek(providerRef).refundedHalalas,
    ).toBe(22_400);
    expect((await t.paymentOf(bookingId))?.status).toBe("REFUNDED");
  });
});

describe("session start cutoff (#9)", () => {
  it("an increase paid before the start but settled after it is refunded and its seats freed", async () => {
    const { slotId, startsAt } = await t.createListing({
      capacity: 10,
      startsInMs: 6_000,
    });
    const { bookingId, guestId } = await t.confirmedBooking(slotId, 2);
    const version = (await t.bookingOf(bookingId))?.version ?? 0;
    const amended = await t.service.amendBooking({
      bookingId,
      actor: guestActor(guestId),
      guests: 3,
      version,
    });
    const charge = (await t.chargesOf(bookingId)).find(
      (row) => row.kind === "AMEND",
    );
    /* The hold never outlives the session start. */
    expect(charge?.holdExpiresAt.getTime()).toBeLessThanOrEqual(
      startsAt.getTime(),
    );

    const created = await t.service.ensureProviderPayment({
      chargeId: amended.chargeId ?? "",
      locale: "ar",
    });
    t.payments.fakePaymentControls.settle(created.providerRef ?? "", "paid");
    await sleep(Math.max(0, startsAt.getTime() - Date.now()) + 500);

    await t.deliverWebhook(created.providerRef ?? "");
    expect(await t.bookingOf(bookingId)).toMatchObject({
      guests: 2,
      totalHalalas: 22_400,
    });
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(8);
    expect(await refundsOf(bookingId)).toEqual([11_200]);
  }, 30_000);
});

describe("provider minimum and free bookings (#10)", () => {
  it("refuses a total below the provider minimum before holding any seat", async () => {
    const guest = await t.createUser();
    const { slotId } = await t.createListing({ priceHalalas: 30, capacity: 5 });
    await expect(
      t.service.createCheckout({
        userId: guest.id,
        slotId,
        guests: 1,
        idempotencyKey: "below-minimum",
      }),
    ).rejects.toMatchObject({ code: "bookings:error.belowMinimum" });
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(5);
  });

  it("confirms a free booking at once, with no invoice", async () => {
    const guest = await t.signIn();
    const { slotId } = await t.createListing({ priceHalalas: 0, capacity: 5 });
    const response = await t.call("/bookings/checkout", guest, {
      method: "POST",
      json: {
        slotId,
        guests: 2,
        idempotencyKey: "free-booking-1",
        expectedTotalHalalas: 0,
        currency: "SAR",
      },
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      bookingId: string;
      chargeId: string | null;
      redirectUrl: string;
    };
    expect(body.chargeId).toBeNull();
    expect(body.redirectUrl).toContain("/checkout/return?booking=");
    expect((await t.bookingOf(body.bookingId))?.status).toBe("CONFIRMED");
    expect(await t.chargesOf(body.bookingId)).toHaveLength(0);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(3);
  });
});

describe("slot cancellation (#65)", () => {
  it("refunds every booking in full; a failed refund stays owed and is retried while the others succeed", async () => {
    const { slotId, hostId } = await t.createListing({ capacity: 10 });
    const first = await t.confirmedBooking(slotId, 2);
    const second = await t.confirmedBooking(slotId, 3);
    t.payments.fakePaymentControls.failRefunds(second.providerRef, 1);

    const result = await t.service.cancelSlot({
      slotId,
      actor: { id: hostId, role: "HOST" },
    });
    expect(result.failed).toEqual([]);
    const byId = Object.fromEntries(
      result.cancelled.map((row) => [row.bookingId, row]),
    );
    expect(byId[first.bookingId]).toMatchObject({
      refundedHalalas: 22_400,
      pendingRefundHalalas: 0,
    });
    /* The provider refused: the booking is cancelled, the refund is owed (not lost). */
    expect(byId[second.bookingId]).toMatchObject({
      refundedHalalas: 0,
      pendingRefundHalalas: 33_600,
    });
    expect((await t.slotOf(slotId))?.status).toBe("CANCELLED");
    expect(await t.bookingOf(second.bookingId)).toMatchObject({
      status: "CANCELLED",
      refundedHalalas: 0,
    });

    /* Inside the grace period nothing is re-sent; after it the cron sends it once. */
    await t.service.resolvePendingRefunds();
    expect((await t.bookingOf(second.bookingId))?.refundedHalalas).toBe(0);
    await t.service.resolvePendingRefunds({
      now: new Date(Date.now() + t.service.REFUND_RETRY_GRACE_MS + 60_000),
    });
    expect(await t.bookingOf(second.bookingId)).toMatchObject({
      status: "CANCELLED",
      refundedHalalas: 33_600,
    });
    expect((await t.paymentOf(second.bookingId))?.status).toBe("REFUNDED");
    expect((await t.paymentOf(first.bookingId))?.status).toBe("REFUNDED");
    expect(
      t.payments.fakePaymentControls.peek(second.providerRef).refundedHalalas,
    ).toBe(33_600);
  });

  it("a confirmed booking on a cancelled slot can never complete or earn", async () => {
    const { slotId, hostId } = await t.createListing({ capacity: 10 });
    const { bookingId } = await t.confirmedBooking(slotId, 2);
    /* The gap between "slot cancelled" and "its bookings refunded". */
    await t.db
      .update(t.schema.availabilitySlot)
      .set({ status: "CANCELLED" })
      .where(t.orm.eq(t.schema.availabilitySlot.id, slotId));

    await expect(
      t.service.completeBooking({
        bookingId,
        actor: { id: hostId, role: "HOST" },
        now: new Date(Date.now() + 100 * HOUR),
      }),
    ).rejects.toMatchObject({ code: "bookings:error.notComplete" });
    await t.service.completeDueBookings(new Date(Date.now() + 100 * HOUR));
    expect((await t.bookingOf(bookingId))?.status).toBe("CONFIRMED");

    await t.service.retryCancelledSlots();
    expect(await t.bookingOf(bookingId)).toMatchObject({
      status: "CANCELLED",
      refundedHalalas: 22_400,
    });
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
