/**
 * Booking rules from the old app's API suite (`main:tests/api.test.ts`) that
 * had no v2 test yet (#17, mapped in docs/audit/closeout.md). REAL Postgres
 * (`<DATABASE_URL db>_test_oldbook`), fake payment provider. Never weaken these.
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
  t = await setupBookingsTest("oldbook");
}, TIMEOUT);

afterAll(async () => {
  await t?.db.$client.end();
});

const codeOf = async (response: Response) =>
  ((await response.json()) as { code?: string }).code;

describe("party size", () => {
  it("refuses zero guests, fewer than the listing minimum and more than the seats left", async () => {
    const guest = await t.signIn();
    const { experienceId, slotId } = await t.createListing({ capacity: 3 });
    await t.db
      .update(t.schema.experience)
      .set({ minGuests: 2 })
      .where(t.orm.eq(t.schema.experience.id, experienceId));

    const quote = (guests: number) =>
      t.call(`/bookings/quote?slot=${slotId}&guests=${guests}`, guest);

    expect((await quote(0)).status).toBe(422);
    const belowMin = await quote(1);
    expect(belowMin.status).toBe(422);
    expect(await codeOf(belowMin)).toBe("bookings:error.guestsOutOfRange");
    expect((await quote(2)).status).toBe(200);
    const overSeats = await quote(4);
    expect(overSeats.status).toBe(409);
    expect(await codeOf(overSeats)).toBe("bookings:error.soldOut");

    const checkout = await t.call("/bookings/checkout", guest, {
      method: "POST",
      json: {
        slotId,
        guests: 1,
        idempotencyKey: "below-minimum",
        expectedTotalHalalas: 11_200,
        currency: "SAR",
      },
    });
    expect(checkout.status).toBe(422);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(3);
  });
});

describe("idempotency keys", () => {
  it("are scoped to the caller: two guests sending the same key get their own bookings", async () => {
    const { slotId } = await t.createListing({ capacity: 6 });
    const json = {
      slotId,
      guests: 1,
      idempotencyKey: "shared-client-key",
      expectedTotalHalalas: 11_200,
      currency: "SAR",
    };
    const first = await t.call("/bookings/checkout", await t.signIn(), {
      method: "POST",
      json,
    });
    const second = await t.call("/bookings/checkout", await t.signIn(), {
      method: "POST",
      json,
    });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const a = (await first.json()) as { bookingId: string };
    const b = (await second.json()) as { bookingId: string };
    expect(a.bookingId).not.toBe(b.bookingId);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);
  });
});

describe("cancellation guards", () => {
  it("refuses a second cancellation of the same booking and refunds once", async () => {
    const { slotId } = await t.createListing();
    const paid = await t.confirmedBooking(slotId, 1);
    const actor = { id: paid.guestId, role: "GUEST" };

    const first = await t.service.cancelBooking({
      bookingId: paid.bookingId,
      actor,
    });
    expect(first.refundedHalalas).toBe(11_200);
    await expect(
      t.service.cancelBooking({ bookingId: paid.bookingId, actor }),
    ).rejects.toMatchObject({ code: "bookings:error.notCancellable" });

    const refunds = (await t.movementsOf(paid.bookingId)).filter(
      (row) => row.type === "REFUND",
    );
    expect(refunds).toHaveLength(1);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(10);
  });

  it("writes in-app notices: paid → guest and host, guest cancel → both again", async () => {
    const { slotId, hostId } = await t.createListing();
    const paid = await t.confirmedBooking(slotId, 1);
    const typesOf = async (userId: string) =>
      (
        await t.db
          .select({ type: t.schema.notification.type })
          .from(t.schema.notification)
          .where(t.orm.eq(t.schema.notification.userId, userId))
      )
        .map((row) => row.type)
        .sort();

    expect(await typesOf(paid.guestId)).toEqual(["BOOKING_CONFIRMED"]);
    expect(await typesOf(hostId)).toEqual(["NEW_BOOKING"]);

    await t.service.cancelBooking({
      bookingId: paid.bookingId,
      actor: { id: paid.guestId, role: "GUEST" },
    });
    expect(await typesOf(paid.guestId)).toEqual([
      "BOOKING_CANCELLED",
      "BOOKING_CONFIRMED",
    ]);
    expect(await typesOf(hostId)).toEqual(["BOOKING_CANCELLED", "NEW_BOOKING"]);
  });

  it("refuses a host cancelling one booking once the session has started", async () => {
    const startsAt = new Date(Date.now() + 48 * HOUR);
    const { slotId, hostId } = await t.createListing({ startsAt });
    const paid = await t.confirmedBooking(slotId, 1);

    await expect(
      t.service.cancelBooking({
        bookingId: paid.bookingId,
        actor: { id: hostId, role: "HOST" },
        now: startsAt,
      }),
    ).rejects.toMatchObject({ code: "bookings:error.tooLate" });
    expect((await t.bookingOf(paid.bookingId))?.status).toBe("CONFIRMED");
  });
});
