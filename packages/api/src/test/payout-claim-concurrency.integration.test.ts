/**
 * Payout claim speed on a REAL Postgres database (`<DATABASE_URL db>_test_claimconc`)
 * with the fake provider: the claim reads the provider for its funding
 * earnings a few at a time (bounded), yet still reconciles EVERY one of them
 * before the claim is granted — a refund on the last earning is still seen.
 * Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { HOUR } from "./bookings-fixtures";
import { setupHostTest, VALID_IBAN } from "./host-fixtures";

import type { HostTest } from "./host-fixtures";
import type { PaymentProvider } from "@workspace/payments";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
const DAY = 24 * HOUR;
const EARNINGS = 6;
let t: HostTest;
let claimPayout: (typeof import("../modules/moderation/payouts"))["claimPayout"];
let FUNDING_RECONCILE_CONCURRENCY: number;

beforeAll(async () => {
  t = await setupHostTest("claimconc");
  ({ claimPayout } = await import("../modules/moderation/payouts"));
  ({ FUNDING_RECONCILE_CONCURRENCY } =
    await import("../modules/payouts/earnings"));
}, TIMEOUT);

afterAll(async () => {
  t?.providerModule.setPaymentProviderForTests(null);
  await t?.cleanup();
});

/** The fake provider, with provider reads slowed down and counted. */
const countingProvider = (base: PaymentProvider) => {
  const stats = { running: 0, peak: 0, reads: [] as string[] };
  const provider: PaymentProvider = {
    ...base,
    fetchCharge: async (chargeRef) => {
      stats.running += 1;
      stats.peak = Math.max(stats.peak, stats.running);
      stats.reads.push(chargeRef);
      try {
        await new Promise((resolve) => {
          setTimeout(resolve, 25);
        });
        return await base.fetchCharge(chargeRef);
      } finally {
        stats.running -= 1;
      }
    },
  };
  return { provider, stats };
};

describe("payout claim reconciliation", () => {
  it(
    "reads the provider a few bookings at a time and still sees a refund on the last earning",
    async () => {
      const host = await t.signIn({ role: "HOST" });
      const bookings = [];
      for (let i = 0; i < EARNINGS; i += 1) {
        const booking = await t.startedBooking(host.id);
        expect(
          (
            await t.hostCall(
              `/host/bookings/${booking.bookingId}/complete`,
              host,
              { method: "POST" },
            )
          ).status,
        ).toBe(200);
        /* Old credits (outside the request-time window), oldest first. */
        await t.db
          .update(t.schema.hostEarning)
          .set({ createdAt: new Date(Date.now() - (60 - i) * DAY) })
          .where(t.orm.eq(t.schema.hostEarning.bookingId, booking.bookingId));
        bookings.push(booking);
      }

      await t.hostCall("/payouts/destination", host, {
        method: "PUT",
        json: { holderName: "Noura Al-Harbi", iban: VALID_IBAN },
      });
      const available = (await t.balanceOf(host.id))?.availableHalalas ?? 0;
      const requested = await t.hostCall("/payouts", host, {
        json: { amountHalalas: available, idempotencyKey: "claim-conc-all" },
      });
      expect(requested.status).toBe(201);
      const { id } = (await requested.json()) as { id: string };

      /* After the request, the LAST earning (beyond the first batch) is refunded in the dashboard. */
      const last = bookings.at(-1);
      t.payments.fakePaymentControls.externalRefund(
        last?.providerRef ?? "",
        11_200,
      );

      const { provider, stats } = countingProvider(
        t.providerModule.getPaymentProvider(),
      );
      t.providerModule.setPaymentProviderForTests(provider);
      try {
        const admin = { id: (await t.createUser("ADMIN")).id, name: "Ops" };
        await expect(claimPayout({ id, actor: admin })).rejects.toMatchObject({
          status: 409,
        });
      } finally {
        t.providerModule.setPaymentProviderForTests(null);
      }

      /* Every funding booking was read; never more than the bound at once, but in parallel. */
      expect(new Set(stats.reads).size).toBe(EARNINGS);
      expect(stats.peak).toBeLessThanOrEqual(FUNDING_RECONCILE_CONCURRENCY);
      expect(stats.peak).toBeGreaterThan(1);

      const [row] = await t.db
        .select()
        .from(t.schema.payout)
        .where(t.orm.eq(t.schema.payout.id, id));
      expect(row?.status).toBe("REJECTED");
    },
    TIMEOUT,
  );

  it(
    "refuses the claim when an open refund's charge cannot be read at the provider",
    async () => {
      const host = await t.signIn({ role: "HOST" });
      const booking = await t.startedBooking(host.id);
      expect(
        (
          await t.hostCall(
            `/host/bookings/${booking.bookingId}/complete`,
            host,
            {
              method: "POST",
            },
          )
        ).status,
      ).toBe(200);
      await t.db
        .update(t.schema.hostEarning)
        .set({ createdAt: new Date(Date.now() - 50 * DAY) })
        .where(t.orm.eq(t.schema.hostEarning.bookingId, booking.bookingId));
      await t.hostCall("/payouts/destination", host, {
        method: "PUT",
        json: { holderName: "Noura Al-Harbi", iban: VALID_IBAN },
      });
      const available = (await t.balanceOf(host.id))?.availableHalalas ?? 0;
      const requested = await t.hostCall("/payouts", host, {
        json: { amountHalalas: available, idempotencyKey: "claim-strict-read" },
      });
      expect(requested.status).toBe(201);
      const { id } = (await requested.json()) as { id: string };

      /* A refund for this charge was sent and is still open (outcome unknown)… */
      const [charge] = await t.chargesOf(booking.bookingId);
      await t.db.insert(t.schema.bookingRefund).values({
        bookingId: booking.bookingId,
        paymentId: charge?.paymentId ?? "",
        chargeId: charge?.id ?? "",
        kind: "LATE",
        provider: charge?.provider ?? "",
        providerChargeRef: charge?.providerChargeRef ?? "",
        amountHalalas: 5_000,
        baseRefundedHalalas: 0,
        postedAt: new Date(),
      });

      /* …and the provider cannot be read right now. */
      const base = t.providerModule.getPaymentProvider();
      t.providerModule.setPaymentProviderForTests({
        ...base,
        fetchCharge: () => Promise.reject(new Error("provider down")),
      });
      try {
        const admin = { id: (await t.createUser("ADMIN")).id, name: "Ops" };
        await expect(claimPayout({ id, actor: admin })).rejects.toMatchObject({
          status: 503,
        });
      } finally {
        t.providerModule.setPaymentProviderForTests(null);
      }

      /* Not claimed: still waiting for an admin once the provider answers. */
      const claims = await t.db
        .select()
        .from(t.schema.payoutClaim)
        .where(t.orm.eq(t.schema.payoutClaim.payoutId, id));
      expect(claims).toHaveLength(0);
    },
    TIMEOUT,
  );
});
