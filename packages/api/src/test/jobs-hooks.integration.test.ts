/**
 * The events enqueue their emails in the SAME transaction: booking confirmed (guest +
 * host), cancelled (guest + host), refund issued, amended, listing decisions, payout
 * paid. Real Postgres, fake payment provider.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<(input: unknown) => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: BookingsTest;
let outbox: typeof import("../modules/jobs/outbox");

beforeAll(async () => {
  t = await setupBookingsTest("jobshook");
  outbox = await import("../modules/jobs/outbox");
}, TIMEOUT);

afterAll(async () => {
  await t?.db.$client.end();
});

const rowsFor = (userId: string) =>
  t.db
    .select()
    .from(t.schema.emailOutbox)
    .where(t.orm.eq(t.schema.emailOutbox.userId, userId));

const templatesFor = async (userId: string) =>
  (await rowsFor(userId)).map((row) => row.template).sort();

describe("booking events", () => {
  it("confirms: receipt to the guest, new booking to the host, once even on a replayed webhook", async () => {
    const { slotId, hostId } = await t.createListing({ priceHalalas: 20_000 });
    const guest = await t.createUser();
    await t.db
      .update(t.schema.user)
      .set({ locale: "en" })
      .where(t.orm.eq(t.schema.user.id, guest.id));
    const result = await t.checkout(guest.id, slotId, 2);
    expect((await t.payAndWebhook(result.providerRef)).status).toBe(200);
    await t.deliverWebhook(result.providerRef);

    const [mail] = await rowsFor(guest.id);
    expect(await templatesFor(guest.id)).toEqual(["booking-confirmed"]);
    expect(mail?.locale).toBe("en");
    expect(mail?.data).toMatchObject({
      bookingId: result.bookingId,
      guests: 2,
      subtotalHalalas: 40_000,
      serviceFeeHalalas: 4_800,
      vatHalalas: 5_843,
      totalHalalas: 44_800,
    });
    expect(await templatesFor(hostId)).toContain("host-new-booking");
    expect(
      (await rowsFor(hostId)).filter((r) => r.template === "host-new-booking"),
    ).toHaveLength(1);
  });

  it("does not queue anything for a booking that was never paid", async () => {
    const { slotId } = await t.createListing();
    const guest = await t.createUser();
    await t.checkout(guest.id, slotId, 1);
    expect(await rowsFor(guest.id)).toHaveLength(0);
  });

  it("guest cancel: cancellation + refund amount to the guest, notice to the host, refund-issued after the refund", async () => {
    const { slotId, hostId } = await t.createListing({ priceHalalas: 20_000 });
    const { bookingId, guestId } = await t.confirmedBooking(slotId, 1);
    const hostBefore = (await rowsFor(hostId)).length;

    const cancel = await t.service.cancelBooking({
      bookingId,
      actor: { id: guestId, role: "GUEST" },
    });
    expect(cancel.refundedHalalas).toBe(22_400);

    const guestRows = await rowsFor(guestId);
    expect(guestRows.map((r) => r.template).sort()).toEqual([
      "booking-cancelled",
      "booking-confirmed",
      "refund-issued",
    ]);
    const cancelled = guestRows.find((r) => r.template === "booking-cancelled");
    expect(cancelled?.data).toMatchObject({
      refundHalalas: 22_400,
      cancelledBy: "GUEST",
    });
    const refund = guestRows.find((r) => r.template === "refund-issued");
    expect(refund?.data).toMatchObject({
      amountHalalas: 22_400,
      bookingId,
    });

    const hostRows = await rowsFor(hostId);
    expect(hostRows.length).toBe(hostBefore + 1);
    expect(hostRows.map((r) => r.template)).toContain("host-booking-cancelled");
  });

  it("host cancel: the guest is told it was the host, the host gets no email about their own action", async () => {
    const { slotId, hostId } = await t.createListing({ priceHalalas: 10_000 });
    const { bookingId, guestId } = await t.confirmedBooking(slotId, 1);
    await t.service.cancelBooking({
      bookingId,
      actor: { id: hostId, role: "HOST" },
    });
    const cancelled = (await rowsFor(guestId)).find(
      (r) => r.template === "booking-cancelled",
    );
    expect(cancelled?.data).toMatchObject({ cancelledBy: "HOST" });
    expect(
      (await rowsFor(hostId)).some(
        (r) => r.template === "host-booking-cancelled",
      ),
    ).toBe(false);
  });

  it("amend to fewer guests: updated receipt with the refund", async () => {
    const { slotId } = await t.createListing({ priceHalalas: 20_000 });
    const { bookingId, guestId } = await t.confirmedBooking(slotId, 2);
    const row = await t.bookingOf(bookingId);
    await t.service.amendBooking({
      bookingId,
      actor: { id: guestId, role: "GUEST" },
      guests: 1,
      version: row?.version ?? 0,
    });
    const amended = (await rowsFor(guestId)).find(
      (r) => r.template === "booking-amended",
    );
    expect(amended?.data).toMatchObject({
      guests: 1,
      totalHalalas: 22_400,
      refundHalalas: 22_400,
    });
  });

  it("sends the confirmation, in the saved locale, through the sender", async () => {
    const { slotId } = await t.createListing();
    const { guestId, bookingId } = await t.confirmedBooking(slotId, 1);
    const delivered: {
      to: string;
      template: string;
      variables: Record<string, unknown>;
    }[] = [];
    await outbox.sendOutbox({
      limit: 1000,
      deliver: (message) => {
        delivered.push(message);
        return Promise.resolve();
      },
    });
    const mine = delivered.find(
      (m) =>
        m.to === `${guestId}@test.local` && m.template === "booking-confirmed",
    );
    expect(mine?.variables.bookingId).toBe(bookingId);
    expect(mine?.variables).toHaveProperty("meetingPointEn");
    expect(String(mine?.variables.origin)).toMatch(/^http/);
  });
});
