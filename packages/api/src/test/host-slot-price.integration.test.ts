/**
 * Per-session price on a REAL Postgres database (`<DATABASE_URL db>_test_slotprice`):
 * the host sets / clears it with the listing price rules, and the ONE pricing
 * path (`sessionUnitPrice` → `quoteFor`) uses it for the listing page, the
 * checkout quote, the expected-total check, the booking snapshot, refunds and
 * host earnings. Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupHostTest } from "./host-fixtures";

import type { HostTest } from "./host-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const LISTING_PRICE = 10_000;
const SESSION_PRICE = 15_000;
let t: HostTest;

beforeAll(async () => {
  t = await setupHostTest("slotprice");
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

const json = async <T>(response: Response) => (await response.json()) as T;

interface HostSlotRow {
  id: string;
  priceHalalas: number | null;
  listingPriceHalalas: number;
}

const setPrice = (
  host: Parameters<HostTest["hostCall"]>[1],
  slotId: string,
  priceHalalas: number | null,
) =>
  t.hostCall(`/host/slots/${slotId}/price`, host, {
    method: "PUT",
    json: { priceHalalas },
  });

describe("per-session price", () => {
  it("is set with the listing price rules, by the owner only, and can be cleared", async () => {
    const host = await t.signIn({ role: "HOST" });
    const listing = await t.createListing({
      hostId: host.id,
      priceHalalas: LISTING_PRICE,
    });

    /* Same rules as the listing price: 0 (free) or at least 10 SAR, at most 50 000 SAR. */
    for (const bad of [500, -100, 10.5, 5_000_001]) {
      expect((await setPrice(host, listing.slotId, bad)).status).toBe(422);
    }
    expect((await setPrice(host, listing.slotId, SESSION_PRICE)).status).toBe(
      200,
    );

    /* Someone else's session is a 404. */
    const stranger = await t.signIn({ role: "HOST" });
    expect(
      (await setPrice(stranger, listing.slotId, SESSION_PRICE)).status,
    ).toBe(404);

    const list = await t.hostCall(
      `/host/slots?experienceId=${listing.experienceId}&to=${new Date(
        Date.now() + 10 * DAY_MS,
      )
        .toISOString()
        .slice(0, 10)}`,
      host,
    );
    const rows = await json<HostSlotRow[]>(list);
    expect(rows.find((row) => row.id === listing.slotId)).toMatchObject({
      priceHalalas: SESSION_PRICE,
      listingPriceHalalas: LISTING_PRICE,
    });

    /* null = back to the listing price. */
    expect((await setPrice(host, listing.slotId, null)).status).toBe(200);
    const { getSlots } = await import("../modules/experiences/detail");
    const [slot] = await getSlots(listing.experienceId);
    expect(slot?.priceHalalas).toBeNull();

    /* A session that has started cannot be repriced. */
    await t.db
      .update(t.schema.availabilitySlot)
      .set({ startsAt: new Date(Date.now() - 60_000) })
      .where(t.orm.eq(t.schema.availabilitySlot.id, listing.slotId));
    const started = await setPrice(host, listing.slotId, SESSION_PRICE);
    expect((await json<{ code: string }>(started)).code).toBe(
      "host:error.slotStarted",
    );
  });

  it("creates sessions at their own price in one go", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { experienceId } = await t.createListing({ hostId: host.id });
    const date = new Date(Date.now() + 5 * DAY_MS).toISOString().slice(0, 10);

    const refused = await t.hostCall("/host/slots", host, {
      json: { experienceId, date, time: "18:00", capacity: 4, priceHalalas: 1 },
    });
    expect(refused.status).toBe(422);

    const response = await t.hostCall("/host/slots", host, {
      json: {
        experienceId,
        date,
        time: "18:00",
        capacity: 4,
        priceHalalas: 0,
      },
    });
    expect(response.status).toBe(201);
    const { created } = await json<{ created: { id: string }[] }>(response);
    const [row] = await t.db
      .select()
      .from(t.schema.slotPrice)
      .where(t.orm.eq(t.schema.slotPrice.slotId, created[0]?.id ?? ""));
    /* 0 is a real price (a free session), not "unset". */
    expect(row?.priceHalalas).toBe(0);
  });

  it(
    "prices the listing page, quote, checkout, snapshot, refund and earnings at the session price",
    async () => {
      const host = await t.signIn({ role: "HOST" });
      const listing = await t.createListing({
        hostId: host.id,
        priceHalalas: LISTING_PRICE,
      });
      expect((await setPrice(host, listing.slotId, SESSION_PRICE)).status).toBe(
        200,
      );

      /* Listing page: the session carries its own price. */
      const { getSlots } = await import("../modules/experiences/detail");
      const [slot] = await getSlots(listing.experienceId);
      expect(slot?.priceHalalas).toBe(SESSION_PRICE);

      /* Checkout quote: 2 × 150 SAR + 12% fee. */
      const guest = await t.signIn();
      const quoted = await t.call(
        `/bookings/quote?slot=${listing.slotId}&guests=2`,
        guest,
      );
      const { quote } = await json<{
        quote: { unitPriceHalalas: number; totalHalalas: number };
      }>(quoted);
      expect(quote).toMatchObject({
        unitPriceHalalas: SESSION_PRICE,
        totalHalalas: 33_600,
      });

      /* The expected-total check: the listing-price total is refused. */
      const stale = await t.call("/bookings/checkout", guest, {
        method: "POST",
        json: {
          slotId: listing.slotId,
          guests: 2,
          idempotencyKey: "slot-price-stale-1",
          expectedTotalHalalas: 22_400,
          currency: "SAR",
        },
      });
      expect(stale.status).toBe(409);
      expect((await json<{ code: string }>(stale)).code).toBe(
        "bookings:error.priceChanged",
      );

      /* Paid at the session price; the booking snapshots it. */
      const paid = await t.confirmedBooking(listing.slotId, 2);
      const booking = await t.bookingOf(paid.bookingId);
      expect(booking).toMatchObject({
        unitPriceHalalas: SESSION_PRICE,
        subtotalHalalas: 30_000,
        totalHalalas: 33_600,
      });
      expect((await t.paymentOf(paid.bookingId))?.amountHalalas).toBe(33_600);

      /* A later price change never touches the booking. */
      expect((await setPrice(host, listing.slotId, 20_000)).status).toBe(200);
      expect((await t.bookingOf(paid.bookingId))?.totalHalalas).toBe(33_600);

      /* Host earnings come from the snapshot: 300 SAR − 10% host fee. */
      await t.db
        .update(t.schema.booking)
        .set({ status: "COMPLETED", completedAt: new Date() })
        .where(t.orm.eq(t.schema.booking.id, paid.bookingId));
      const credited = await t.earnings.creditCompletedBooking(paid.bookingId);
      expect(credited?.baseHalalas).toBe(30_000);
    },
    TIMEOUT,
  );

  it("refunds a cancelled session at the price the guest paid", async () => {
    const host = await t.signIn({ role: "HOST" });
    const listing = await t.createListing({
      hostId: host.id,
      priceHalalas: LISTING_PRICE,
    });
    await setPrice(host, listing.slotId, SESSION_PRICE);
    const paid = await t.confirmedBooking(listing.slotId, 1);

    const cancelled = await t.hostCall(
      `/host/slots/${listing.slotId}/cancel`,
      host,
      { json: { reason: "Weather warning for the area" } },
    );
    expect(cancelled.status).toBe(200);
    expect(
      (await json<{ refundedHalalas: number }>(cancelled)).refundedHalalas,
    ).toBe(16_800);
    expect((await t.paymentOf(paid.bookingId))?.refundedHalalas).toBe(16_800);
  });
});
