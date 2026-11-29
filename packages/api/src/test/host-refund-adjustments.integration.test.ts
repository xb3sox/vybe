/**
 * Refunds vs host earnings, and the frozen payout destination, on a REAL
 * Postgres database (`<DATABASE_URL db>_test_hostadj`): a refund can never
 * leave a host paid for money the guest got back, and a payout always goes to
 * the account it was requested for. Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupHostTest, VALID_IBAN } from "./host-fixtures";

import type { SignedInUser } from "./bookings-fixtures";
import type { HostTest } from "./host-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
/** Another valid Saudi IBAN (mod-97 = 1). */
const SECOND_IBAN = "SA4420000001234567891234";
let t: HostTest;
let moderation: typeof import("../modules/moderation/payouts") &
  typeof import("../modules/moderation/payout-reveal");

beforeAll(async () => {
  t = await setupHostTest("hostadj");
  moderation = {
    ...(await import("../modules/moderation/payouts")),
    ...(await import("../modules/moderation/payout-reveal")),
  };
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

const json = async <T>(response: Response) => (await response.json()) as T;

const saveIban = (host: SignedInUser, iban = VALID_IBAN) =>
  t.hostCall("/payouts/destination", host, {
    method: "PUT",
    json: { holderName: "Noura Al-Harbi", iban },
  });

const request = (host: SignedInUser, amountHalalas: number, key: string) =>
  t.hostCall("/payouts", host, {
    json: { amountHalalas, idempotencyKey: key },
  });

/** A completed, credited booking: guest paid 22,400, host earned 17,600. */
const creditedBooking = async (host: SignedInUser) => {
  const booking = await t.startedBooking(host.id);
  const done = await t.hostCall(
    `/host/bookings/${booking.bookingId}/complete`,
    host,
    { method: "POST" },
  );
  expect(done.status).toBe(200);
  return booking;
};

const adjustmentsOf = (bookingId: string) =>
  t.db
    .select()
    .from(t.schema.hostEarningAdjustment)
    .where(t.orm.eq(t.schema.hostEarningAdjustment.bookingId, bookingId));

const payoutOf = async (id: string) => {
  const [row] = await t.db
    .select()
    .from(t.schema.payout)
    .where(t.orm.eq(t.schema.payout.id, id));
  return row;
};

describe("refunds and host earnings", () => {
  it("credits only what is still held when the provider refunded before completion", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { bookingId, providerRef } = await t.startedBooking(host.id);
    /* An operator refunds half in the provider dashboard; Vybe has not heard of it. */
    t.payments.fakePaymentControls.externalRefund(providerRef, 11_200);

    const done = await t.hostCall(
      `/host/bookings/${bookingId}/complete`,
      host,
      {
        method: "POST",
      },
    );
    expect(done.status).toBe(200);
    /* Held 11,200 − 2,400 guest fee = 8,800 → host 7,744. */
    expect(await json<Record<string, unknown>>(done)).toMatchObject({
      creditedHalalas: 7_744,
    });
    expect((await t.balanceOf(host.id))?.availableHalalas).toBe(7_744);
    expect(await adjustmentsOf(bookingId)).toEqual([]);
  });

  it("debits the host once when a refund settles after the credit", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { bookingId, providerRef } = await creditedBooking(host);
    expect((await t.balanceOf(host.id))?.availableHalalas).toBe(17_600);

    t.payments.fakePaymentControls.externalRefund(providerRef, 11_200);
    await Promise.all([
      t.service.reconcileExternalRefunds(bookingId),
      t.earnings.reconcileRecentEarnings(host.id),
    ]);
    await t.service.reconcileExternalRefunds(bookingId);
    await t.earnings.accrueHostEarnings({ hostId: host.id });

    const rows = await adjustmentsOf(bookingId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      hostId: host.id,
      heldHalalas: 11_200,
      amountHalalas: 9_856,
      appliedHalalas: 9_856,
    });
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 7_744,
      reservedHalalas: 0,
    });

    /* The rest is refunded too: the host keeps nothing for this booking. */
    t.payments.fakePaymentControls.externalRefund(providerRef, 11_200);
    await t.service.reconcileExternalRefunds(bookingId);
    expect(await adjustmentsOf(bookingId)).toHaveLength(2);
    expect((await t.balanceOf(host.id))?.availableHalalas).toBe(0);
  });

  it("reconciles before reserving: a payout request cannot outrun a provider refund", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { providerRef } = await creditedBooking(host);
    await saveIban(host);
    t.payments.fakePaymentControls.externalRefund(providerRef, 11_200);

    const tooMuch = await request(host, 17_600, "key-outrun-refund");
    expect(tooMuch.status).toBe(409);
    expect((await json<{ code: string }>(tooMuch)).code).toBe(
      "host:error.payoutExceedsBalance",
    );
    expect((await request(host, 7_744, "key-what-is-left")).status).toBe(201);
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 0,
      reservedHalalas: 7_744,
    });
  });

  it("releases an unclaimed payout request instead of going negative", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { bookingId, providerRef } = await creditedBooking(host);
    await saveIban(host);
    const open = await json<{ id: string }>(
      await request(host, 17_600, "key-unclaimed"),
    );
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 0,
      reservedHalalas: 17_600,
    });

    t.payments.fakePaymentControls.externalRefund(providerRef, 11_200);
    await t.service.reconcileExternalRefunds(bookingId);

    expect(await payoutOf(open.id)).toMatchObject({
      status: "REJECTED",
      note: "REFUND_ADJUSTMENT",
    });
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 7_744,
      reservedHalalas: 0,
      paidOutHalalas: 0,
    });
    /* The host can ask again for what is really theirs. */
    expect((await request(host, 7_744, "key-after-hold")).status).toBe(201);
  });

  it("never touches a claimed payout: the debt is taken from the next earnings", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { bookingId, providerRef } = await creditedBooking(host);
    await saveIban(host);
    const open = await json<{ id: string }>(
      await request(host, 17_600, "key-claimed"),
    );
    const admin = { id: (await t.createUser("ADMIN")).id, name: "Ops" };
    await moderation.claimPayout({ id: open.id, actor: admin });

    t.payments.fakePaymentControls.externalRefund(providerRef, 11_200);
    await t.service.reconcileExternalRefunds(bookingId);

    /* The operator may already be sending it: left alone, nothing negative. */
    expect((await payoutOf(open.id))?.status).toBe("PENDING");
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 0,
      reservedHalalas: 17_600,
    });
    expect((await adjustmentsOf(bookingId))[0]).toMatchObject({
      amountHalalas: 9_856,
      appliedHalalas: 0,
    });

    /* The next completed booking (17,600) pays the 9,856 back first. */
    await creditedBooking(host);
    expect((await adjustmentsOf(bookingId))[0]?.appliedHalalas).toBe(9_856);
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 7_744,
      reservedHalalas: 17_600,
    });
  });
});

describe("payout destination snapshot", () => {
  it("freezes the IBAN on the request and reveals it only to the claimer, audited", async () => {
    const host = await t.signIn({ role: "HOST" });
    await creditedBooking(host);
    await saveIban(host);
    const open = await json<{ id: string; destinationLabel: string }>(
      await request(host, 10_000, "key-snapshot"),
    );

    /* The host changes bank details while the request is pending. */
    expect((await saveIban(host, SECOND_IBAN)).status).toBe(200);

    const [snapshot] = await t.db
      .select()
      .from(t.schema.payoutDestinationSnapshot)
      .where(t.orm.eq(t.schema.payoutDestinationSnapshot.payoutId, open.id));
    expect(snapshot?.ibanLast4).toBe("7519");
    expect(snapshot?.ibanCiphertext).not.toContain("608010167519");
    expect(open.destinationLabel).toContain("7519");

    const admin = { id: (await t.createUser("ADMIN")).id, name: "Ops" };
    const other = { id: (await t.createUser("ADMIN")).id, name: "Other" };
    /* Not claimed yet, or claimed by someone else: no IBAN. */
    await expect(
      moderation.revealPayout({ id: open.id, actor: admin }),
    ).rejects.toMatchObject({ status: 409 });
    await moderation.claimPayout({ id: open.id, actor: admin });
    await expect(
      moderation.revealPayout({ id: open.id, actor: other }),
    ).rejects.toMatchObject({ status: 409 });

    /* The claimer sees the account the request was made for, not the new one. */
    expect(
      await moderation.revealPayout({ id: open.id, actor: admin }),
    ).toEqual({ id: open.id, holderName: "Noura Al-Harbi", iban: VALID_IBAN });

    const audit = await t.db
      .select()
      .from(t.schema.adminAuditLog)
      .where(t.orm.eq(t.schema.adminAuditLog.targetId, open.id));
    const reveals = audit.filter((row) => row.action === "payout.reveal");
    expect(reveals).toHaveLength(1);
    expect(reveals[0]?.actorId).toBe(admin.id);
    expect(JSON.stringify(audit)).not.toContain(VALID_IBAN);

    /* Settled: nothing more to reveal. */
    await moderation.approvePayout({
      id: open.id,
      reference: "TRANSFER-SNAPSHOT-1",
      actor: admin,
    });
    await expect(
      moderation.revealPayout({ id: open.id, actor: admin }),
    ).rejects.toMatchObject({ status: 409 });
  });
});
