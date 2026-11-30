/**
 * Refund-ledger races on a REAL Postgres database (`<DATABASE_URL db>_test_refundlock`) with
 * the fake provider (final review 2, P1 2–3). Both are made deterministic: the race window is
 * opened from inside the provider read / a held transaction, not left to timing.
 * - An attempt planned and sent AFTER the external-refund pass took its snapshot is ledgered
 *   once (by the attempt), never also as an "external" refund.
 * - A refund recheck and a completion-style transaction (booking FOR UPDATE, then payment)
 *   never deadlock: refund-ledger transactions take the booking before the payment.
 * Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupHostTest } from "./host-fixtures";

import type { HostTest } from "./host-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: HostTest;

beforeAll(async () => {
  t = await setupHostTest("refundlock");
}, TIMEOUT);

afterAll(async () => {
  t?.providerModule.setPaymentProviderForTests(null);
  await t?.cleanup();
});

const refundsOf = async (bookingId: string) =>
  (await t.movementsOf(bookingId)).filter((row) => row.type === "REFUND");

/** A posted (sent, not yet confirmed) refund attempt on the booking's only charge. */
const openAttempt = async (bookingId: string, amountHalalas: number) => {
  const [charge] = await t.chargesOf(bookingId);
  const [attempt] = await t.db
    .insert(t.schema.bookingRefund)
    .values({
      bookingId,
      paymentId: charge?.paymentId ?? "",
      chargeId: charge?.id ?? "",
      kind: "LATE",
      provider: charge?.provider ?? "",
      providerChargeRef: charge?.providerChargeRef ?? "",
      amountHalalas,
      baseRefundedHalalas: 0,
      postedAt: new Date(),
    })
    .returning();
  return { attempt, chargeRef: charge?.providerChargeRef ?? "" };
};

/** Resolves once some backend of this database waits on a row lock. */
const lockWaiter = async () => {
  for (let i = 0; i < 200; i += 1) {
    const [row] = await t.db.execute<{ n: number }>(
      t.orm.sql`select count(*)::int as n from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock'`,
    );
    if ((row?.n ?? 0) > 0) return;
    await new Promise((resolve) => {
      setTimeout(resolve, 25);
    });
  }
  throw new Error("no transaction ever waited on a lock");
};

describe("refund ledger races", () => {
  it(
    "an attempt sent after the external pass's snapshot is ledgered once, not twice",
    async () => {
      const host = await t.signIn({ role: "HOST" });
      const { bookingId } = await t.startedBooking(host.id);
      const done = await t.hostCall(
        `/host/bookings/${bookingId}/complete`,
        host,
        { method: "POST" },
      );
      expect(done.status).toBe(200);
      expect((await t.balanceOf(host.id))?.availableHalalas).toBe(17_600);

      /* The pass snapshots "no open attempt"; then, before it reads the provider, an
         attempt is planned and sent (the provider now shows its 11,200). */
      const base = t.providerModule.getPaymentProvider();
      let attemptId = "";
      t.providerModule.setPaymentProviderForTests({
        ...base,
        fetchCharge: async (chargeRef) => {
          if (!attemptId) {
            const { attempt } = await openAttempt(bookingId, 11_200);
            attemptId = attempt?.id ?? "-";
            await base.refund({ chargeRef, amountHalalas: 11_200 });
          }
          return base.fetchCharge(chargeRef);
        },
      });
      try {
        await t.service.reconcileExternalRefunds(bookingId);
      } finally {
        t.providerModule.setPaymentProviderForTests(null);
      }
      /* The attempt's own path confirms it. */
      await t.service.resolvePendingRefunds({ bookingId });

      const refunds = await refundsOf(bookingId);
      expect(refunds.map((row) => row.amountHalalas)).toEqual([11_200]);
      const [attempt] = await t.db
        .select()
        .from(t.schema.bookingRefund)
        .where(t.orm.eq(t.schema.bookingRefund.id, attemptId));
      expect(attempt?.status).toBe("SUCCEEDED");
      /* Held 11,200 − 2,400 fee = 8,800 → host keeps 7,744 (debited once). */
      expect((await t.balanceOf(host.id))?.availableHalalas).toBe(7_744);
    },
    TIMEOUT,
  );

  it(
    "a refund recheck and a completion-style lock (booking, then payment) never deadlock",
    async () => {
      const host = await t.signIn({ role: "HOST" });
      const { bookingId, providerRef } = await t.startedBooking(host.id);
      /* A previously ambiguous refund becomes visible at the provider. */
      const { attempt } = await openAttempt(bookingId, 5_000);
      t.payments.fakePaymentControls.externalRefund(providerRef, 5_000);

      let holding!: () => void;
      const held = new Promise<void>((resolve) => {
        holding = resolve;
      });
      /* Completion order: booking FOR UPDATE, then (once the recheck is waiting) payment. */
      const completion = t.db.transaction(async (tx) => {
        await tx.execute(
          t.orm.sql`select id from booking where id = ${bookingId} for update`,
        );
        holding();
        await lockWaiter();
        await tx.execute(
          t.orm
            .sql`select id from payment where booking_id = ${bookingId} for update`,
        );
      });
      await held;
      const recheck = t.service.resolvePendingRefunds({ bookingId });

      const results = await Promise.allSettled([completion, recheck]);
      for (const result of results) {
        if (result.status === "rejected") throw result.reason;
      }

      const [row] = await t.db
        .select()
        .from(t.schema.bookingRefund)
        .where(t.orm.eq(t.schema.bookingRefund.id, attempt?.id ?? ""));
      expect(row?.status).toBe("SUCCEEDED");
      expect((await refundsOf(bookingId)).map((r) => r.amountHalalas)).toEqual([
        5_000,
      ]);
    },
    TIMEOUT,
  );
});
