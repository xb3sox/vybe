/**
 * Payout-claim funding scan on a REAL Postgres database (`<DATABASE_URL db>_test_fundcursor`)
 * with the fake provider (final review 2, P1 1). Postgres keeps microseconds; a JS Date keeps
 * milliseconds. More than one page of earnings credited inside ONE millisecond (distinct
 * microseconds) must each be read exactly once, the scan must end, and the cutoff must be
 * exact: an earning one microsecond after the request is not read. Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 300_000;
/** More than one page (50) of funding earnings. */
const EARNINGS = 61;
const BASE = "2026-10-01 10:00:00.123+00";
let t: BookingsTest;
let earnings: typeof import("../modules/payouts/earnings");

beforeAll(async () => {
  t = await setupBookingsTest("fundcursor");
  earnings = await import("../modules/payouts/earnings");
}, TIMEOUT);

afterAll(async () => {
  t?.providerModule.setPaymentProviderForTests(null);
  await t?.db.$client.end();
});

describe("payout funding scan", () => {
  it(
    "reads every earning in one millisecond exactly once and stops at the exact cutoff",
    async () => {
      const host = await t.createUser("HOST");
      const listing = await t.createListing({
        hostId: host.id,
        capacity: EARNINGS + 5,
        maxGuests: EARNINGS + 5,
      });

      /* EARNINGS funding earnings + 1 credited one microsecond after the request. */
      const refs: string[] = [];
      for (let i = 0; i <= EARNINGS; i += 1) {
        const booked = await t.confirmedBooking(listing.slotId, 1);
        const [charge] = await t.chargesOf(booked.bookingId);
        refs.push(charge?.providerChargeRef ?? "");
        const [row] = await t.db
          .insert(t.schema.hostEarning)
          .values({
            bookingId: booked.bookingId,
            hostId: host.id,
            heldHalalas: 10_000,
            feeHalalas: 1_200,
            amountHalalas: 8_800,
            currency: "SAR",
          })
          .returning({ id: t.schema.hostEarning.id });
        /* Same millisecond, distinct microseconds (.123001 …): a Date cannot carry these. */
        await t.db.execute(
          t.orm
            .sql`update host_earning set created_at = ${BASE}::timestamptz + interval '1 microsecond' * ${i + 1} where id = ${row?.id ?? ""}`,
        );
      }
      const late = refs.pop();
      const until = (
        await t.db.execute<{ at: string }>(
          t.orm
            .sql`select (${BASE}::timestamptz + interval '1 microsecond' * ${EARNINGS})::text as at`,
        )
      )[0]?.at;

      /* Count provider reads; a scan that repeats a page fails fast instead of looping. */
      const reads: string[] = [];
      const base = t.providerModule.getPaymentProvider();
      t.providerModule.setPaymentProviderForTests({
        ...base,
        fetchCharge: async (chargeRef) => {
          reads.push(chargeRef);
          if (reads.length > EARNINGS * 3) {
            throw new Error("funding scan does not terminate");
          }
          return base.fetchCharge(chargeRef);
        },
      });
      try {
        await earnings.reconcileEarningsFundingPayout(host.id, until ?? "");
      } finally {
        t.providerModule.setPaymentProviderForTests(null);
      }

      expect(reads).toHaveLength(EARNINGS);
      expect(new Set(reads)).toEqual(new Set(refs));
      expect(reads).not.toContain(late);
    },
    TIMEOUT,
  );
});
