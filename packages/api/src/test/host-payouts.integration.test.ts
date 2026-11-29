/**
 * Earnings and payouts on a REAL Postgres database
 * (`<DATABASE_URL db>_test_hostpay`): the host credit is written exactly once
 * on completion, the ledger adds up, payout requests cannot race, and the
 * balance can never go negative. Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupHostTest, VALID_IBAN } from "./host-fixtures";

import type { SignedInUser } from "./bookings-fixtures";
import type { HostTest } from "./host-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: HostTest;

beforeAll(async () => {
  t = await setupHostTest("hostpay");
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

const json = async <T>(response: Response) => (await response.json()) as T;

interface Earnings {
  availableHalalas: number;
  reservedHalalas: number;
  paidOutHalalas: number;
  upcomingHalalas: number;
  hasOpenPayout: boolean;
  destination: { label: string; holderName: string } | null;
  payouts: { id: string; status: string; amountHalalas: number }[];
  earnings: { amountHalalas: number }[];
}

const earningsOf = async (host: SignedInUser) =>
  json<Earnings>(await t.hostCall("/payouts", host));

const saveIban = (host: SignedInUser, iban = VALID_IBAN) =>
  t.hostCall("/payouts/destination", host, {
    method: "PUT",
    json: { holderName: "Noura Al-Harbi", iban },
  });

const request = (host: SignedInUser, amountHalalas: number, key: string) =>
  t.hostCall("/payouts", host, {
    json: { amountHalalas, idempotencyKey: key },
  });

/** A host with `count` completed bookings of 2 guests at SAR 100 (earns 17,600 each). */
const hostWithEarnings = async (count = 1) => {
  const host = await t.signIn({ role: "HOST" });
  for (let index = 0; index < count; index += 1) {
    const { bookingId } = await t.startedBooking(host.id);
    const done = await t.hostCall(
      `/host/bookings/${bookingId}/complete`,
      host,
      {
        method: "POST",
      },
    );
    expect(done.status).toBe(200);
  }
  return host;
};

describe("host credit on completion", () => {
  it("credits the host share once, however often completion and accrual run", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { bookingId } = await t.startedBooking(host.id, { guests: 2 });

    /* Confirmed, not completed: nothing is payable yet, only an estimate. */
    const before = await earningsOf(host);
    expect(before).toMatchObject({
      availableHalalas: 0,
      upcomingHalalas: 17_600,
    });

    const responses = await Promise.all(
      Array.from({ length: 4 }, () =>
        t.hostCall(`/host/bookings/${bookingId}/complete`, host, {
          method: "POST",
        }),
      ),
    );
    /* One wins; the others find it already completed. */
    expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
    expect(responses.filter((r) => r.status === 409)).toHaveLength(3);

    await Promise.all([
      t.earnings.creditCompletedBooking(bookingId),
      t.earnings.creditCompletedBooking(bookingId),
      t.earnings.accrueHostEarnings({ hostId: host.id }),
      t.earnings.accrueHostEarnings(),
      earningsOf(host),
    ]);

    const rows = await t.db
      .select()
      .from(t.schema.hostEarning)
      .where(t.orm.eq(t.schema.hostEarning.bookingId, bookingId));
    expect(rows).toHaveLength(1);
    /* Guest paid 20,000 + 2,400 fee. Host: 20,000 − 12% = 17,600. */
    expect(rows[0]).toMatchObject({
      hostId: host.id,
      heldHalalas: 22_400,
      feeHalalas: 2_400,
      amountHalalas: 17_600,
    });
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 17_600,
      reservedHalalas: 0,
      paidOutHalalas: 0,
    });
    expect(await earningsOf(host)).toMatchObject({
      availableHalalas: 17_600,
      upcomingHalalas: 0,
    });
  });

  it("credits bookings completed by the cron, and nothing for unpaid or cancelled ones", async () => {
    const host = await t.signIn({ role: "HOST" });
    const paid = await t.startedBooking(host.id, { guests: 1 });
    const cancelled = await t.createListing({ hostId: host.id });
    const refunded = await t.confirmedBooking(cancelled.slotId, 3);
    await t.service.cancelBooking({
      bookingId: refunded.bookingId,
      actor: { id: host.id, role: "HOST" },
    });
    const unpaid = await t.createListing({ hostId: host.id });
    await t.checkout((await t.createUser()).id, unpaid.slotId, 2);

    await t.service.completeDueBookings();
    expect((await t.bookingOf(paid.bookingId))?.status).toBe("COMPLETED");
    /* The cron completed it without us: the earnings page still credits it. */
    expect((await t.balanceOf(host.id))?.availableHalalas ?? 0).toBe(0);

    const view = await earningsOf(host);
    expect(view.availableHalalas).toBe(8_800);
    expect(view.earnings).toHaveLength(1);

    /* The ledger adds up: balance = Σ(held − guest fee − host fee) of completed bookings. */
    const completed = await t.db
      .select()
      .from(t.schema.booking)
      .where(
        t.orm.and(
          t.orm.eq(t.schema.booking.hostId, host.id),
          t.orm.eq(t.schema.booking.status, "COMPLETED"),
        ),
      );
    let expected = 0;
    for (const row of completed) {
      const payment = await t.paymentOf(row.id);
      const { held } = await t.db.transaction((tx) =>
        t.service.settledTotals(tx, payment?.id ?? ""),
      );
      const base = held - row.serviceFeeHalalas;
      expected += base - Math.round(base * 0.12);
    }
    expect(expected).toBe(8_800);
    const balance = await t.balanceOf(host.id);
    expect(
      (balance?.availableHalalas ?? 0) +
        (balance?.reservedHalalas ?? 0) +
        (balance?.paidOutHalalas ?? 0),
    ).toBe(expected);
  });

  it("computes the share from money held, never from the booking total", async () => {
    const { hostEarningFor } = t.earnings;
    expect(
      hostEarningFor({
        subtotalHalalas: 20_000,
        serviceFeeHalalas: 2_400,
        heldHalalas: 22_400,
      }),
    ).toEqual({
      baseHalalas: 20_000,
      feeHalalas: 2_400,
      amountHalalas: 17_600,
    });
    /* Nothing captured, or everything refunded: nothing earned. */
    for (const heldHalalas of [0, 2_400, -50]) {
      expect(
        hostEarningFor({
          subtotalHalalas: 20_000,
          serviceFeeHalalas: 2_400,
          heldHalalas,
        }).amountHalalas,
      ).toBe(0);
    }
    /* Partly refunded outside Vybe: only what is left is shared. */
    expect(
      hostEarningFor({
        subtotalHalalas: 20_000,
        serviceFeeHalalas: 2_400,
        heldHalalas: 12_400,
      }),
    ).toEqual({ baseHalalas: 10_000, feeHalalas: 1_200, amountHalalas: 8_800 });
    /* Odd halalas round half-up, and fee + earning always equals the base. */
    const odd = hostEarningFor({
      subtotalHalalas: 3_333,
      serviceFeeHalalas: 400,
      heldHalalas: 3_733,
    });
    expect(odd.feeHalalas + odd.amountHalalas).toBe(3_333);
    expect(odd.feeHalalas).toBe(400);
  });
});

describe("payout requests", () => {
  it("checks the minimum, the balance and the destination", async () => {
    const host = await hostWithEarnings();

    /* No IBAN yet. */
    const noIban = await request(host, 10_000, "key-no-iban-1");
    expect(noIban.status).toBe(422);
    expect((await json<{ code: string }>(noIban)).code).toBe(
      "host:error.payoutNoDestination",
    );
    await saveIban(host);

    expect((await request(host, 4_999, "key-too-small")).status).toBe(422);
    expect((await request(host, 100.5, "key-fraction")).status).toBe(422);
    const tooMuch = await request(host, 17_601, "key-too-much");
    expect(tooMuch.status).toBe(409);
    expect((await json<{ code: string }>(tooMuch)).code).toBe(
      "host:error.payoutExceedsBalance",
    );
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 17_600,
      reservedHalalas: 0,
    });

    const ok = await request(host, 17_600, "key-all-of-it");
    expect(ok.status).toBe(201);
    expect(await json<Record<string, unknown>>(ok)).toMatchObject({
      status: "PENDING",
      amountHalalas: 17_600,
      destinationLabel: "SA•• •••• •••• •••• •••• 7519",
    });
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 0,
      reservedHalalas: 17_600,
    });
    expect(await earningsOf(host)).toMatchObject({
      hasOpenPayout: true,
      availableHalalas: 0,
    });

    /* Guests and unverified hosts cannot request. */
    expect(
      (await request(await t.signIn(), 10_000, "key-guest-1")).status,
    ).toBe(403);
  });

  it("lets exactly one of two parallel requests through", async () => {
    const host = await hostWithEarnings(2);
    await saveIban(host);
    expect((await t.balanceOf(host.id))?.availableHalalas).toBe(35_200);

    const responses = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        request(host, 20_000, `key-race-${index}`),
      ),
    );
    const created = responses.filter((response) => response.status === 201);
    expect(created).toHaveLength(1);
    for (const response of responses.filter((r) => r.status !== 201)) {
      expect(response.status).toBe(409);
      expect((await json<{ code: string }>(response)).code).toBe(
        "host:error.payoutOpen",
      );
    }

    const rows = await t.db
      .select()
      .from(t.schema.payout)
      .where(t.orm.eq(t.schema.payout.hostId, host.id));
    expect(rows).toHaveLength(1);
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 15_200,
      reservedHalalas: 20_000,
      paidOutHalalas: 0,
    });
  });

  it("returns the same payout for a retried request, and refuses a changed one", async () => {
    const host = await hostWithEarnings();
    await saveIban(host);

    const [first, retry] = await Promise.all([
      request(host, 6_000, "key-retry-same"),
      request(host, 6_000, "key-retry-same"),
    ]);
    expect([first.status, retry.status].sort((a, b) => a - b)).toEqual([
      200, 201,
    ]);
    const a = await json<{ id: string }>(first);
    const b = await json<{ id: string }>(retry);
    expect(a.id).toBe(b.id);
    expect((await request(host, 6_000, "key-retry-same")).status).toBe(200);
    expect((await request(host, 7_000, "key-retry-same")).status).toBe(409);

    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 11_600,
      reservedHalalas: 6_000,
    });
    const rows = await t.db
      .select()
      .from(t.schema.payout)
      .where(t.orm.eq(t.schema.payout.hostId, host.id));
    expect(rows).toHaveLength(1);
  });

  it("never lets the balance go negative, and follows the admin decision", async () => {
    const host = await hostWithEarnings();
    await saveIban(host);
    const paidOut = await json<{ id: string }>(
      await request(host, 10_000, "key-first-payout"),
    );

    /* The database itself refuses an overdraft, whatever the code does. */
    await expect(
      t.db
        .update(t.schema.hostBalance)
        .set({ availableHalalas: -1 })
        .where(t.orm.eq(t.schema.hostBalance.hostId, host.id)),
    ).rejects.toThrow(/Failed query/);

    /* Admin settles (admin slice): reserved → paid out. */
    const [row] = await t.db
      .select()
      .from(t.schema.payout)
      .where(t.orm.eq(t.schema.payout.id, paidOut.id));
    await t.db.transaction(async (tx) => {
      await t.payouts.applyPayoutDecision(tx, {
        payout: row!,
        decision: "PAID",
      });
      await tx
        .update(t.schema.payout)
        .set({ status: "PAID" })
        .where(t.orm.eq(t.schema.payout.id, paidOut.id));
    });
    expect(await t.balanceOf(host.id)).toMatchObject({
      availableHalalas: 7_600,
      reservedHalalas: 0,
      paidOutHalalas: 10_000,
    });

    /* Next request, then a rejection: the money comes back. */
    const second = await json<{ id: string }>(
      await request(host, 7_600, "key-second-payout"),
    );
    expect((await request(host, 5_000, "key-third-payout")).status).toBe(409);
    const [open] = await t.db
      .select()
      .from(t.schema.payout)
      .where(t.orm.eq(t.schema.payout.id, second.id));
    await t.db.transaction(async (tx) => {
      await t.payouts.applyPayoutDecision(tx, {
        payout: open!,
        decision: "REJECTED",
      });
      await tx
        .update(t.schema.payout)
        .set({ status: "REJECTED" })
        .where(t.orm.eq(t.schema.payout.id, second.id));
    });
    const balance = await t.balanceOf(host.id);
    expect(balance).toMatchObject({
      availableHalalas: 7_600,
      reservedHalalas: 0,
      paidOutHalalas: 10_000,
    });
    /* Earned 17,600 in total: available + reserved + paid out still adds up. */
    expect(
      (balance?.availableHalalas ?? 0) +
        (balance?.reservedHalalas ?? 0) +
        (balance?.paidOutHalalas ?? 0),
    ).toBe(17_600);
    const view = await earningsOf(host);
    expect(view.hasOpenPayout).toBe(false);
    expect(view.payouts.map((p) => p.status)).toEqual(["REJECTED", "PAID"]);
  });
});
