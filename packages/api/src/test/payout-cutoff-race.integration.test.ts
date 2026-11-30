/**
 * Payout cutoff vs a concurrent credit on a REAL Postgres database
 * (`<DATABASE_URL db>_test_cutoffrace`), fake provider (final review 2, P1 1 follow-up).
 * The payout request's transaction STARTS, then (before it takes the balance lock) a credit
 * commits; the request then reserves that credit. The claim must still reconcile that
 * earning: the payout's cutoff is stamped after the lock, not at transaction start.
 * Deterministic: the request is paused inside its transaction by a test hook.
 * Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupHostTest, VALID_IBAN } from "./host-fixtures";

import type { HostTest } from "./host-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

/** The next host_balance lock waits here (inside its transaction) until released. */
const gate = vi.hoisted(() => ({
  pause: null as null | { reached: () => void; release: Promise<void> },
}));

vi.mock("../modules/payouts/share", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("../modules/payouts/share")>();
  return {
    ...real,
    lockHostBalance: async (
      ...args: Parameters<typeof real.lockHostBalance>
    ) => {
      const pause = gate.pause;
      if (pause) {
        gate.pause = null;
        pause.reached();
        await pause.release;
      }
      return real.lockHostBalance(...args);
    },
  };
});

const TIMEOUT = 180_000;
let t: HostTest;
let claimPayout: (typeof import("../modules/moderation/payouts"))["claimPayout"];

beforeAll(async () => {
  t = await setupHostTest("cutoffrace");
  ({ claimPayout } = await import("../modules/moderation/payouts"));
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

describe("payout cutoff", () => {
  it(
    "an earning credited while the request waited for the lock is reconciled at claim time",
    async () => {
      const host = await t.signIn({ role: "HOST" });
      const complete = (bookingId: string) =>
        t.hostCall(`/host/bookings/${bookingId}/complete`, host, {
          method: "POST",
        });
      const first = await t.startedBooking(host.id);
      expect((await complete(first.bookingId)).status).toBe(200);
      const late = await t.startedBooking(host.id);
      await t.hostCall("/payouts/destination", host, {
        method: "PUT",
        json: { holderName: "Noura Al-Harbi", iban: VALID_IBAN },
      });

      /* The request opens its transaction, then waits before the balance lock… */
      let reached!: () => void;
      const atLock = new Promise<void>((resolve) => {
        reached = resolve;
      });
      let release!: () => void;
      gate.pause = {
        reached,
        release: new Promise<void>((resolve) => {
          release = resolve;
        }),
      };
      const request = t.hostCall("/payouts", host, {
        json: { amountHalalas: 35_200, idempotencyKey: "cutoff-race" },
      });
      await atLock;
      /* …while the second booking completes and is credited (its own transaction, committed). */
      expect((await complete(late.bookingId)).status).toBe(200);
      release();
      /* Both credits fund it: 17,600 + 17,600. */
      const requested = await request;
      expect(requested.status).toBe(201);
      const { id } = (await requested.json()) as { id: string };

      /* After the request, the LATE booking is refunded in the provider dashboard. */
      t.payments.fakePaymentControls.externalRefund(late.providerRef, 11_200);
      const admin = { id: (await t.createUser("ADMIN")).id, name: "Ops" };
      await expect(claimPayout({ id, actor: admin })).rejects.toMatchObject({
        status: 409,
      });
      const [row] = await t.db
        .select()
        .from(t.schema.payout)
        .where(t.orm.eq(t.schema.payout.id, id));
      expect(row?.status).toBe("REJECTED");
    },
    TIMEOUT,
  );
});
