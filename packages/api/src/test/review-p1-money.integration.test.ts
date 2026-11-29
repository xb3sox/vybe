/**
 * Final cross-slice review (P1s) on a REAL Postgres database
 * (`<DATABASE_URL db>_test_p1money`) with the fake provider: admin booking
 * access needs session MFA, checkout never charges a price the guest did not
 * see, completion waits for the session end, a capture stranded after hold
 * expiry is refunded, an ambiguous refund is never sent twice, and a payout
 * claim sees provider refunds first. Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { HOUR } from "./bookings-fixtures";
import { setupHostTest, VALID_IBAN } from "./host-fixtures";

import type { SignedInUser } from "./bookings-fixtures";
import type { HostTest } from "./host-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: HostTest;
let claimPayout: (typeof import("../modules/moderation/payouts"))["claimPayout"];
let holds: typeof import("../modules/bookings/holds");
let refunds: typeof import("../modules/bookings/refunds");

beforeAll(async () => {
  t = await setupHostTest("p1money");
  ({ claimPayout } = await import("../modules/moderation/payouts"));
  holds = await import("../modules/bookings/holds");
  refunds = await import("../modules/bookings/refunds");
}, TIMEOUT);

afterAll(async () => {
  t?.providerModule.setPaymentProviderForTests(null);
  await t?.cleanup();
});

const refundAttemptsOf = (bookingId: string) =>
  t.db
    .select()
    .from(t.schema.bookingRefund)
    .where(t.orm.eq(t.schema.bookingRefund.bookingId, bookingId));

/** Gives the signed-in admin a session that passed two-factor (what `requireAdminSecurity` checks). */
const passSecondFactor = async (admin: SignedInUser) => {
  await t.db
    .update(t.schema.user)
    .set({ twoFactorEnabled: true })
    .where(t.orm.eq(t.schema.user.id, admin.id));
  const sessions = await t.db
    .select({ id: t.schema.session.id })
    .from(t.schema.session)
    .where(t.orm.eq(t.schema.session.userId, admin.id));
  await t.db.insert(t.schema.sessionMfa).values(
    sessions.map((row) => ({
      sessionId: row.id,
      userId: admin.id,
      method: "totp",
    })),
  );
};

describe("admin booking access needs session MFA (P1-1)", () => {
  it("an admin without a second-factor session cannot read or change other people's bookings", async () => {
    const { slotId } = await t.createListing({ startsInMs: 72 * HOUR });
    const { bookingId } = await t.confirmedBooking(slotId, 1);
    const admin = await t.signIn({ role: "ADMIN" });

    expect((await t.call(`/bookings/${bookingId}`, admin)).status).toBe(404);
    expect(
      (await t.hostCall(`/host/bookings/${bookingId}`, admin)).status,
    ).toBe(404);
    expect(
      (
        await t.call(`/bookings/${bookingId}/cancel`, admin, {
          method: "POST",
          json: { reason: "no" },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await t.call(`/bookings/slots/${slotId}/cancel`, admin, {
          method: "POST",
        })
      ).status,
    ).toBe(404);
    expect((await t.bookingOf(bookingId))?.status).toBe("CONFIRMED");
    expect((await t.slotOf(slotId))?.status).not.toBe("CANCELLED");

    /* The same admin, once this session passed two-factor: the override applies. */
    await passSecondFactor(admin);
    expect((await t.call(`/bookings/${bookingId}`, admin)).status).toBe(200);
    expect(
      (await t.hostCall(`/host/bookings/${bookingId}`, admin)).status,
    ).toBe(200);
  });
});

describe("checkout charges only the price the guest saw (P1-2)", () => {
  it("refuses a stale total with a typed 409 before holding any seat", async () => {
    const guest = await t.signIn();
    const { slotId, experienceId } = await t.createListing({
      priceHalalas: 10_000,
      capacity: 5,
    });
    /* Shown at 2 × 100 + 12% = 224 SAR; then the host raises the price. */
    await t.db
      .update(t.schema.experience)
      .set({ priceHalalas: 15_000 })
      .where(t.orm.eq(t.schema.experience.id, experienceId));

    const stale = await t.call("/bookings/checkout", guest, {
      method: "POST",
      json: {
        slotId,
        guests: 2,
        idempotencyKey: "p1-price-stale",
        expectedTotalHalalas: 22_400,
        currency: "SAR",
      },
    });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { code: string }).code).toBe(
      "bookings:error.priceChanged",
    );
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(5);

    /* A request without the shown total is refused outright. */
    expect(
      (
        await t.call("/bookings/checkout", guest, {
          method: "POST",
          json: { slotId, guests: 2, idempotencyKey: "p1-price-missing" },
        })
      ).status,
    ).toBe(422);

    /* The guest confirms the new total: booked at exactly that price. */
    const confirmed = await t.call("/bookings/checkout", guest, {
      method: "POST",
      json: {
        slotId,
        guests: 2,
        idempotencyKey: "p1-price-new",
        expectedTotalHalalas: 33_600,
        currency: "SAR",
      },
    });
    expect(confirmed.status).toBe(201);
    const { bookingId } = (await confirmed.json()) as { bookingId: string };
    expect((await t.bookingOf(bookingId))?.totalHalalas).toBe(33_600);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(3);
  });
});

describe("completion waits for the session end (P1-3)", () => {
  it("a host cannot complete (and be credited) while the session is still running", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { slotId } = await t.createListing({ hostId: host.id });
    const { bookingId } = await t.confirmedBooking(slotId, 2);
    const started = new Date(Date.now() - HOUR);
    const ends = new Date(Date.now() + HOUR);
    await t.db
      .update(t.schema.availabilitySlot)
      .set({ startsAt: started, endsAt: ends })
      .where(t.orm.eq(t.schema.availabilitySlot.id, slotId));
    await t.db
      .update(t.schema.booking)
      .set({ startsAt: started, endsAt: ends })
      .where(t.orm.eq(t.schema.booking.id, bookingId));

    const detail = (await (
      await t.hostCall(`/host/bookings/${bookingId}`, host)
    ).json()) as { canComplete: boolean };
    expect(detail.canComplete).toBe(false);
    const done = await t.hostCall(
      `/host/bookings/${bookingId}/complete`,
      host,
      {
        method: "POST",
      },
    );
    expect(done.status).toBe(409);
    expect((await t.bookingOf(bookingId))?.status).toBe("CONFIRMED");
    expect((await t.balanceOf(host.id))?.availableHalalas ?? 0).toBe(0);

    /* Once it has ended it completes. */
    const completed = await t.service.completeBooking({
      bookingId,
      actor: { id: host.id, role: "HOST" },
      now: new Date(ends.getTime() + 1000),
    });
    expect(completed?.status).toBe("COMPLETED");
  });
});

describe("a capture stranded after hold expiry is refunded (P1-4)", () => {
  it("re-reads expired charges and refunds a late capture in full", async () => {
    const guest = await t.createUser();
    const { slotId } = await t.createListing({ capacity: 4 });
    const { bookingId, providerRef } = await t.checkout(guest.id, slotId, 2);
    /* The guest pays, but every notification is lost… */
    t.payments.fakePaymentControls.settle(providerRef, "paid", "mada");

    /* …and the provider cannot be read until the hold is released for good. */
    const real = t.service.getPaymentProvider();
    t.providerModule.setPaymentProviderForTests({
      ...real,
      fetchPayment: () => Promise.reject(new Error("provider down")),
    });
    const later = new Date(Date.now() + 3 * HOUR);
    try {
      const expiry = await t.service.expireHolds({ now: later });
      expect(expiry.expired).toBeGreaterThanOrEqual(1);
    } finally {
      t.providerModule.setPaymentProviderForTests(null);
    }
    expect((await t.bookingOf(bookingId))?.status).toBe("EXPIRED");
    expect(await t.movementsOf(bookingId)).toHaveLength(0);

    const run = await holds.reconcileExpiredCharges({ now: later });
    expect(run.refunded).toBe(1);
    const movements = await t.movementsOf(bookingId);
    expect(movements.map((row) => row.type).sort()).toEqual([
      "CAPTURE",
      "REFUND",
    ]);
    expect(movements.find((row) => row.type === "REFUND")?.amountHalalas).toBe(
      22_400,
    );
    expect(
      t.payments.fakePaymentControls.peek(providerRef).refundedHalalas,
    ).toBe(22_400);
    expect((await t.bookingOf(bookingId))?.status).toBe("EXPIRED");

    /* Running again changes nothing. */
    await holds.reconcileExpiredCharges({ now: later });
    expect(await t.movementsOf(bookingId)).toHaveLength(2);
  });
});

describe("an ambiguous partial refund is never sent twice (P1-5)", () => {
  it("keeps it open, never re-sends it, then parks it for a human", async () => {
    /* Inside 24h: the guest is owed 10 000 of 22 400 (a partial refund). */
    const { slotId } = await t.createListing({ startsInMs: 10 * HOUR });
    const { bookingId, guestId, providerRef } = await t.confirmedBooking(
      slotId,
      2,
    );
    t.payments.fakePaymentControls.dropRefunds(providerRef, 1);
    const result = await t.service.cancelBooking({
      bookingId,
      actor: { id: guestId, role: "GUEST" },
    });
    expect(result).toMatchObject({ pendingRefundHalalas: 10_000 });

    /* Well past the old retry grace: still nothing re-sent. */
    await t.service.resolvePendingRefunds({
      now: new Date(Date.now() + refunds.REFUND_RETRY_GRACE_MS + 60_000),
    });
    expect(
      t.payments.fakePaymentControls.peek(providerRef).refundedHalalas,
    ).toBe(0);
    expect((await refundAttemptsOf(bookingId))[0]).toMatchObject({
      status: "PENDING",
    });

    /* After the bound it goes to REVIEW: out of the sweep, still owed. */
    const pastBound = Date.now() + refunds.REFUND_REVIEW_AFTER_MS + HOUR;
    await t.service.resolvePendingRefunds({ now: new Date(pastBound) });
    await t.service.resolvePendingRefunds({
      now: new Date(pastBound + 2 * HOUR),
    });
    const [attempt] = await refundAttemptsOf(bookingId);
    expect(attempt?.status).toBe("REVIEW");
    expect(
      t.payments.fakePaymentControls.peek(providerRef).refundedHalalas,
    ).toBe(0);
    expect(await refundAttemptsOf(bookingId)).toHaveLength(1);
    expect(
      await t.db.transaction((tx) => refunds.openRefundTotal(tx, bookingId)),
    ).toBe(10_000);
  });
});

describe("a payout claim sees provider refunds first (P1-6)", () => {
  it("refuses to claim a request that a dashboard refund has eaten into", async () => {
    const host = await t.signIn({ role: "HOST" });
    const booking = await t.startedBooking(host.id);
    expect(
      (
        await t.hostCall(`/host/bookings/${booking.bookingId}/complete`, host, {
          method: "POST",
        })
      ).status,
    ).toBe(200);
    await t.hostCall("/payouts/destination", host, {
      method: "PUT",
      json: { holderName: "Noura Al-Harbi", iban: VALID_IBAN },
    });
    const requested = await t.hostCall("/payouts", host, {
      json: { amountHalalas: 17_600, idempotencyKey: "p1-claim-refund" },
    });
    expect(requested.status).toBe(201);
    const { id } = (await requested.json()) as { id: string };

    /* After the request, an operator refunds half in the provider dashboard. */
    t.payments.fakePaymentControls.externalRefund(booking.providerRef, 11_200);

    const admin = { id: (await t.createUser("ADMIN")).id, name: "Ops" };
    await expect(claimPayout({ id, actor: admin })).rejects.toMatchObject({
      status: 409,
    });
    const claims = await t.db
      .select()
      .from(t.schema.payoutClaim)
      .where(t.orm.eq(t.schema.payoutClaim.payoutId, id));
    expect(claims).toHaveLength(0);
    const [row] = await t.db
      .select()
      .from(t.schema.payout)
      .where(t.orm.eq(t.schema.payout.id, id));
    expect(row?.status).toBe("REJECTED");
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 7_744,
      reservedHalalas: 0,
    });
  });
});

/* ---- Re-review follow-ups (R1–R4) ---- */

const DAY = 24 * HOUR;

const refundsOf = async (bookingId: string) =>
  (await t.movementsOf(bookingId))
    .filter((row) => row.type === "REFUND")
    .map((row) => row.amountHalalas)
    .sort((a, b) => a - b);

/** A guest cancels inside 24 h (owed 10 000 of 22 400) and the refund request is lost. */
const lostPartialRefund = async () => {
  const { slotId } = await t.createListing({ startsInMs: 10 * HOUR });
  const made = await t.confirmedBooking(slotId, 2);
  t.payments.fakePaymentControls.dropRefunds(made.providerRef, 1);
  await t.service.cancelBooking({
    bookingId: made.bookingId,
    actor: { id: made.guestId, role: "GUEST" },
  });
  return made;
};

const owedOn = (bookingId: string) =>
  t.db.transaction((tx) => refunds.openRefundTotal(tx, bookingId));

describe("a payout claim reconciles every earning that funds it (R1)", () => {
  it("an old, refunded earning cannot fund the claimed transfer", async () => {
    const host = await t.signIn({ role: "HOST" });
    const booking = await t.startedBooking(host.id);
    expect(
      (
        await t.hostCall(`/host/bookings/${booking.bookingId}/complete`, host, {
          method: "POST",
        })
      ).status,
    ).toBe(200);
    /* Credited 40 days ago: outside the request-time window. */
    await t.db
      .update(t.schema.hostEarning)
      .set({ createdAt: new Date(Date.now() - 40 * DAY) })
      .where(t.orm.eq(t.schema.hostEarning.bookingId, booking.bookingId));
    await t.hostCall("/payouts/destination", host, {
      method: "PUT",
      json: { holderName: "Noura Al-Harbi", iban: VALID_IBAN },
    });
    const requested = await t.hostCall("/payouts", host, {
      json: { amountHalalas: 17_600, idempotencyKey: "r1-old-earning" },
    });
    expect(requested.status).toBe(201);
    const { id } = (await requested.json()) as { id: string };

    t.payments.fakePaymentControls.externalRefund(booking.providerRef, 11_200);

    const admin = { id: (await t.createUser("ADMIN")).id, name: "Ops" };
    await expect(claimPayout({ id, actor: admin })).rejects.toMatchObject({
      status: 409,
    });
    const [row] = await t.db
      .select()
      .from(t.schema.payout)
      .where(t.orm.eq(t.schema.payout.id, id));
    expect(row?.status).toBe("REJECTED");
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 7_744,
      reservedHalalas: 0,
    });
  });
});

describe("REVIEW refunds are still re-read (R2)", () => {
  it("a refund that lands after REVIEW is ledgered and closes the attempt", async () => {
    const { bookingId, providerRef } = await lostPartialRefund();
    const pastBound = Date.now() + refunds.REFUND_REVIEW_AFTER_MS + HOUR;
    await t.service.resolvePendingRefunds({ now: new Date(pastBound) });
    expect((await refundAttemptsOf(bookingId))[0]?.status).toBe("REVIEW");

    /* The request did go through after all (or an operator refunded it). */
    t.payments.fakePaymentControls.externalRefund(providerRef, 10_000);
    await t.service.resolvePendingRefunds({ bookingId });

    expect((await refundAttemptsOf(bookingId))[0]).toMatchObject({
      status: "SUCCEEDED",
      refundedHalalas: 10_000,
    });
    expect(await refundsOf(bookingId)).toEqual([10_000]);
    expect(await owedOn(bookingId)).toBe(0);
    expect((await t.bookingOf(bookingId))?.refundedHalalas).toBe(10_000);
    /* Never re-sent: the provider only saw the one refund. */
    expect(
      t.payments.fakePaymentControls.peek(providerRef).refundedHalalas,
    ).toBe(10_000);
  });
});

describe("a partly visible refund keeps the rest owed (R3)", () => {
  it("ledgers the visible part, parks the rest in REVIEW, closes it once all is visible", async () => {
    const { bookingId, providerRef } = await lostPartialRefund();
    t.payments.fakePaymentControls.externalRefund(providerRef, 4_000);
    await t.service.resolvePendingRefunds({
      now: new Date(Date.now() + refunds.REFUND_RETRY_GRACE_MS + 60_000),
    });

    expect((await refundAttemptsOf(bookingId))[0]).toMatchObject({
      status: "REVIEW",
      refundedHalalas: 4_000,
    });
    expect(await refundsOf(bookingId)).toEqual([4_000]);
    expect(await owedOn(bookingId)).toBe(6_000);

    t.payments.fakePaymentControls.externalRefund(providerRef, 6_000);
    await t.service.resolvePendingRefunds({ bookingId });
    expect((await refundAttemptsOf(bookingId))[0]?.status).toBe("SUCCEEDED");
    expect(await refundsOf(bookingId)).toEqual([4_000, 6_000]);
    expect(await owedOn(bookingId)).toBe(0);
    expect((await t.bookingOf(bookingId))?.refundedHalalas).toBe(10_000);
  });
});

describe("expired charges stay queued until the provider answers (R4)", () => {
  it("refunds a capture found long after the hold, and stops only on a final answer", async () => {
    const guest = await t.createUser();
    const { slotId } = await t.createListing({ capacity: 4 });
    const paid = await t.checkout(guest.id, slotId, 2);
    const unpaid = await t.checkout((await t.createUser()).id, slotId, 1);
    t.payments.fakePaymentControls.settle(paid.providerRef, "paid", "mada");
    t.payments.fakePaymentControls.settle(unpaid.providerRef, "failed");

    /* Unreachable at expiry, and for more than a week after it. */
    const real = t.service.getPaymentProvider();
    t.providerModule.setPaymentProviderForTests({
      ...real,
      fetchPayment: () => Promise.reject(new Error("provider down")),
    });
    const later = new Date(Date.now() + 10 * DAY);
    try {
      await t.service.expireHolds({ now: later });
      await holds.reconcileExpiredCharges({ now: later });
    } finally {
      t.providerModule.setPaymentProviderForTests(null);
    }
    expect((await t.bookingOf(paid.bookingId))?.status).toBe("EXPIRED");
    expect(await t.movementsOf(paid.bookingId)).toHaveLength(0);

    /* The provider is back: the next due run settles and refunds it. */
    const next = new Date(later.getTime() + holds.EXPIRED_RECHECK_MS + 1000);
    await holds.reconcileExpiredCharges({ now: next });
    expect(await refundsOf(paid.bookingId)).toEqual([22_400]);

    /* A final "not paid" answer takes the other charge out of the queue. */
    const [closed] = await t.chargesOf(unpaid.bookingId);
    expect(closed?.providerFinalAt).toBeInstanceOf(Date);
    await holds.reconcileExpiredCharges({
      now: new Date(next.getTime() + 2 * holds.EXPIRED_RECHECK_MS),
    });
    const [after] = await t.chargesOf(unpaid.bookingId);
    expect(after?.updatedAt.getTime()).toBe(closed?.updatedAt.getTime());
  });
});
