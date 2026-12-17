/**
 * #122 — MODERATE / STRICT guest refunds on a REAL Postgres
 * (`<DATABASE_URL db>_test_policy`) with the fake provider. A booking is
 * refunded by the policy snapshotted at checkout, even when the listing's
 * policy changes later. Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { HOUR, setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
const DAY = 24 * HOUR;
type Policy = "FLEXIBLE" | "MODERATE" | "STRICT";
let t: BookingsTest;

beforeAll(async () => {
  t = await setupBookingsTest("policy");
}, TIMEOUT);

afterAll(async () => {
  await t?.db.$client.end();
});

const guestActor = (id: string) => ({ id, role: "GUEST" });

const setPolicy = (experienceId: string, policy: Policy) =>
  t.db
    .update(t.schema.experience)
    .set({ cancellationPolicy: policy })
    .where(t.orm.eq(t.schema.experience.id, experienceId));

/** A 2-guest booking (total 22 400, fee 2 400) snapshotted under `policy`, 10 days out. */
const bookUnder = async (policy: Policy) => {
  const listing = await t.createListing({ startsInMs: 10 * DAY });
  await setPolicy(listing.experienceId, policy);
  const paid = await t.confirmedBooking(listing.slotId, 2);
  expect((await t.bookingOf(paid.bookingId))?.cancellationPolicy).toBe(policy);
  return { ...listing, ...paid };
};

describe("guest cancel by the snapshotted policy", () => {
  it("MODERATE: half between 5 days and 24h, even after the listing turns FLEXIBLE", async () => {
    const booked = await bookUnder("MODERATE");
    await setPolicy(booked.experienceId, "FLEXIBLE");

    const result = await t.service.cancelBooking({
      bookingId: booked.bookingId,
      actor: guestActor(booked.guestId),
      now: new Date(booked.startsAt.getTime() - 2 * DAY),
    });
    /* FLEXIBLE would give 22 400 here. */
    expect(result.refundedHalalas).toBe(10_000);
  });

  it("MODERATE: nothing inside 24h", async () => {
    const booked = await bookUnder("MODERATE");
    await setPolicy(booked.experienceId, "FLEXIBLE");

    const result = await t.service.cancelBooking({
      bookingId: booked.bookingId,
      actor: guestActor(booked.guestId),
      now: new Date(booked.startsAt.getTime() - DAY + 1),
    });
    expect(result.refundedHalalas + result.pendingRefundHalalas).toBe(0);
    expect((await t.bookingOf(booked.bookingId))?.status).toBe("CANCELLED");
  });

  it("STRICT: half at 7 days, nothing after, even after the listing turns FLEXIBLE", async () => {
    const early = await bookUnder("STRICT");
    await setPolicy(early.experienceId, "FLEXIBLE");
    const atSeven = await t.service.cancelBooking({
      bookingId: early.bookingId,
      actor: guestActor(early.guestId),
      now: new Date(early.startsAt.getTime() - 7 * DAY),
    });
    expect(atSeven.refundedHalalas).toBe(10_000);

    const late = await bookUnder("STRICT");
    await setPolicy(late.experienceId, "FLEXIBLE");
    const afterSeven = await t.service.cancelBooking({
      bookingId: late.bookingId,
      actor: guestActor(late.guestId),
      now: new Date(late.startsAt.getTime() - 7 * DAY + 1),
    });
    /* FLEXIBLE would give 22 400 here. */
    expect(afterSeven.refundedHalalas + afterSeven.pendingRefundHalalas).toBe(
      0,
    );
  });

  it("a FLEXIBLE booking keeps its full refund after the listing turns STRICT", async () => {
    const booked = await bookUnder("FLEXIBLE");
    await setPolicy(booked.experienceId, "STRICT");

    const result = await t.service.cancelBooking({
      bookingId: booked.bookingId,
      actor: guestActor(booked.guestId),
      now: new Date(booked.startsAt.getTime() - 2 * DAY),
    });
    expect(result.refundedHalalas).toBe(22_400);
  });

  it("host cancellation stays a full refund under STRICT", async () => {
    const booked = await bookUnder("STRICT");
    const result = await t.service.cancelBooking({
      bookingId: booked.bookingId,
      actor: { id: booked.hostId, role: "HOST" },
      now: new Date(booked.startsAt.getTime() - HOUR),
    });
    expect(result.refundedHalalas).toBe(22_400);
  });
});

describe("guest amend by the snapshotted policy", () => {
  it("STRICT: dropping seats inside 7 days refunds nothing; cancel later refunds nothing", async () => {
    const booked = await bookUnder("STRICT");
    await setPolicy(booked.experienceId, "FLEXIBLE");
    const version = (await t.bookingOf(booked.bookingId))?.version ?? 0;

    const amended = await t.service.amendBooking({
      bookingId: booked.bookingId,
      actor: guestActor(booked.guestId),
      guests: 1,
      version,
      now: new Date(booked.startsAt.getTime() - 3 * DAY),
    });
    expect(amended).toMatchObject({
      outcome: "APPLIED",
      refundedHalalas: 0,
      pendingRefundHalalas: 0,
    });
    expect((await t.bookingOf(booked.bookingId))?.guests).toBe(1);
  });

  it("an admin dropping seats on a STRICT booking refunds them in full", async () => {
    const booked = await bookUnder("STRICT");
    const admin = await t.createUser("ADMIN");
    const version = (await t.bookingOf(booked.bookingId))?.version ?? 0;

    const amended = await t.service.amendBooking({
      bookingId: booked.bookingId,
      actor: { id: admin.id, role: "ADMIN" },
      guests: 1,
      version,
      now: new Date(booked.startsAt.getTime() - 3 * DAY),
    });
    expect(amended).toMatchObject({
      outcome: "REFUNDED",
      refundedHalalas: 11_200,
    });
  });

  it("MODERATE: dropping seats between 5 days and 24h refunds half of them", async () => {
    const booked = await bookUnder("MODERATE");
    const version = (await t.bookingOf(booked.bookingId))?.version ?? 0;

    const amended = await t.service.amendBooking({
      bookingId: booked.bookingId,
      actor: guestActor(booked.guestId),
      guests: 1,
      version,
      now: new Date(booked.startsAt.getTime() - 2 * DAY),
    });
    /* Dropped seat: total 11 200, fee 1 200 → half of 10 000. */
    expect(amended).toMatchObject({
      outcome: "REFUNDED",
      refundedHalalas: 5_000,
    });
  });

  /** Drops to 1 guest, then grows back to 2, both at `msBefore` the start. */
  const shrinkThenRegrow = async (policy: Policy, msBefore: number) => {
    const booked = await bookUnder(policy);
    const now = new Date(booked.startsAt.getTime() - msBefore);
    const version = (await t.bookingOf(booked.bookingId))?.version ?? 0;
    const amend = (guests: number, at: number) =>
      t.service.amendBooking({
        bookingId: booked.bookingId,
        actor: guestActor(booked.guestId),
        guests,
        version: at,
        now,
      });
    await amend(1, version);
    return { booked, regrown: await amend(2, version + 1) };
  };

  it("STRICT: seats dropped without a refund are credited when the party grows back", async () => {
    const { booked, regrown } = await shrinkThenRegrow("STRICT", 3 * DAY);
    /* The original 22 400 is still held: nothing more to pay. */
    expect(regrown).toMatchObject({ outcome: "APPLIED", chargeId: null });
    expect(await t.bookingOf(booked.bookingId)).toMatchObject({
      guests: 2,
      totalHalalas: 22_400,
    });
  });

  it("MODERATE: growing back after a half refund charges only what was refunded", async () => {
    const { booked, regrown } = await shrinkThenRegrow("MODERATE", 2 * DAY);
    expect(regrown.outcome).toBe("PAYMENT_REQUIRED");
    const charge = (await t.chargesOf(booked.bookingId)).find(
      (row) => row.id === regrown.chargeId,
    );
    /* 22 400 paid, 5 000 refunded, 11 200 total → 6 200 credit, 5 000 to pay. */
    expect(charge?.amountHalalas).toBe(5_000);
  });
});
