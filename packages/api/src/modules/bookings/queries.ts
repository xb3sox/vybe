/** Read models: guest trips, trip detail + receipt, host booking lists. */
import { and, asc, desc, eq, gt, gte, inArray, lt, lte } from "@workspace/db";
import {
  availabilitySlot,
  booking,
  bookingCharge,
  experience,
  moneyMovement,
  payment,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { vatIncludedIn } from "@workspace/payments/pricing";
import {
  BookingChargeKind,
  BookingChargeStatus,
  BookingStatus,
  UserRole,
} from "@workspace/shared/constants";

import { getMeetingPointForBooking } from "../experiences/detail";
import { bookingError } from "./errors";

import type { Actor } from "./cancel";

const tripColumns = {
  id: booking.id,
  code: booking.code,
  status: booking.status,
  guests: booking.guests,
  totalHalalas: booking.totalHalalas,
  refundedHalalas: booking.refundedHalalas,
  currency: booking.currency,
  titleAr: booking.titleAr,
  titleEn: booking.titleEn,
  startsAt: booking.startsAt,
  endsAt: booking.endsAt,
  timezone: booking.timezone,
  holdExpiresAt: booking.holdExpiresAt,
  experienceSlug: experience.slug,
  city: experience.city,
  image: experience.images,
};

export type TripSummary = Awaited<
  ReturnType<typeof listTrips>
>["upcoming"][number];

const isLive = (status: string) =>
  status === BookingStatus.CONFIRMED ||
  status === BookingStatus.PENDING_PAYMENT;

/** Guest trips split into upcoming / past / cancelled. Unpaid holds are hidden once expired. */
export const listTrips = async (userId: string, now = new Date()) => {
  const rows = await db
    .select(tripColumns)
    .from(booking)
    .innerJoin(experience, eq(experience.id, booking.experienceId))
    .where(
      and(
        eq(booking.guestId, userId),
        inArray(booking.status, [
          BookingStatus.PENDING_PAYMENT,
          BookingStatus.CONFIRMED,
          BookingStatus.COMPLETED,
          BookingStatus.CANCELLED,
        ]),
      ),
    )
    .orderBy(asc(booking.startsAt));

  const trips = rows.map((row) => ({ ...row, image: row.image[0] ?? null }));

  return {
    upcoming: trips.filter(
      (trip) => isLive(trip.status) && trip.endsAt.getTime() > now.getTime(),
    ),
    past: trips
      .filter(
        (trip) =>
          trip.status === BookingStatus.COMPLETED ||
          (trip.status === BookingStatus.CONFIRMED &&
            trip.endsAt.getTime() <= now.getTime()),
      )
      .reverse(),
    cancelled: trips
      .filter((trip) => trip.status === BookingStatus.CANCELLED)
      .reverse(),
  };
};

/**
 * One booking with its receipt. Guests see their own; the host of the listing
 * and admins may read it too. Anyone else gets 404 (ids cannot be probed).
 */
export const getTrip = async (
  actor: Actor,
  bookingId: string,
  locale = "ar",
) => {
  const [row] = await db
    .select({
      booking,
      experience: {
        slug: experience.slug,
        city: experience.city,
        district: experience.district,
        minGuests: experience.minGuests,
        maxGuests: experience.maxGuests,
        images: experience.images,
      },
      slot: {
        status: availabilitySlot.status,
        seatsLeft: availabilitySlot.seatsLeft,
      },
      payment: {
        id: payment.id,
        method: payment.method,
        status: payment.status,
        provider: payment.provider,
        providerRef: payment.providerRef,
        refundedHalalas: payment.refundedHalalas,
      },
      hostName: user.name,
    })
    .from(booking)
    .innerJoin(experience, eq(experience.id, booking.experienceId))
    .innerJoin(availabilitySlot, eq(availabilitySlot.id, booking.slotId))
    .innerJoin(user, eq(user.id, booking.hostId))
    .leftJoin(payment, eq(payment.bookingId, booking.id))
    .where(eq(booking.id, bookingId));

  const canRead =
    row &&
    (row.booking.guestId === actor.id ||
      row.booking.hostId === actor.id ||
      actor.role === UserRole.ADMIN);
  if (!row || !canRead) throw bookingError("notFound");

  const movements = row.payment?.id
    ? await db
        .select({
          type: moneyMovement.type,
          amountHalalas: moneyMovement.amountHalalas,
          createdAt: moneyMovement.createdAt,
        })
        .from(moneyMovement)
        .where(eq(moneyMovement.paymentId, row.payment.id))
        .orderBy(asc(moneyMovement.createdAt))
    : [];

  const [pendingCharge] = await db
    .select({
      id: bookingCharge.id,
      kind: bookingCharge.kind,
      amountHalalas: bookingCharge.amountHalalas,
      guests: bookingCharge.guests,
      redirectUrl: bookingCharge.redirectUrl,
      holdExpiresAt: bookingCharge.holdExpiresAt,
    })
    .from(bookingCharge)
    .where(
      and(
        eq(bookingCharge.bookingId, bookingId),
        eq(bookingCharge.status, BookingChargeStatus.PENDING),
      ),
    )
    .orderBy(desc(bookingCharge.createdAt))
    .limit(1);

  const captured = movements
    .filter((movement) => movement.type === "CAPTURE")
    .reduce((sum, movement) => sum + movement.amountHalalas, 0);
  const refunded = movements
    .filter((movement) => movement.type === "REFUND")
    .reduce((sum, movement) => sum + movement.amountHalalas, 0);

  const { booking: trip } = row;
  /* Exact meeting point: only a guest with a CONFIRMED booking, or the host / an admin. */
  const mayMeet =
    (trip.guestId === actor.id && trip.status === BookingStatus.CONFIRMED) ||
    trip.hostId === actor.id ||
    actor.role === UserRole.ADMIN;
  const meeting = mayMeet
    ? await getMeetingPointForBooking(trip.experienceId, locale)
    : null;

  return {
    ...row,
    meeting,
    isGuest: trip.guestId === actor.id,
    /* Guest may amend/cancel: confirmed, not started, slot still on. */
    canChange:
      trip.guestId === actor.id &&
      trip.status === BookingStatus.CONFIRMED &&
      trip.startsAt.getTime() > Date.now() &&
      row.slot.status !== "CANCELLED",
    receipt: {
      unitPriceHalalas: trip.unitPriceHalalas,
      guests: trip.guests,
      subtotalHalalas: trip.subtotalHalalas,
      serviceFeeHalalas: trip.serviceFeeHalalas,
      vatHalalas: vatIncludedIn(trip.totalHalalas),
      totalHalalas: trip.totalHalalas,
      currency: trip.currency,
      capturedHalalas: captured,
      refundedHalalas: refunded,
      netPaidHalalas: captured - refunded,
      method: row.payment?.method ?? null,
      reference: trip.code,
      providerRef: row.payment?.providerRef ?? null,
      movements,
    },
    pendingCharge: pendingCharge
      ? {
          ...pendingCharge,
          isAmend: pendingCharge.kind === BookingChargeKind.AMEND,
        }
      : null,
  };
};

export type TripDetail = Awaited<ReturnType<typeof getTrip>>;

/** For the host slice: bookings on the host's listings, newest sessions first. */
export const listHostBookings = async (input: {
  hostId: string;
  /** Only bookings on this listing. */
  experienceId?: string;
  status?: (typeof BookingStatus)[keyof typeof BookingStatus][];
  from?: Date;
  to?: Date;
  /** Session still running or ahead at this instant (endsAt > endsAfter). */
  endsAfter?: Date;
  /** Session over by this instant (endsAt <= endsBy). */
  endsBy?: Date;
  limit?: number;
  /** "asc" = soonest first (applied before the limit). Default: latest first. */
  order?: "asc" | "desc";
}) =>
  db
    .select({
      id: booking.id,
      code: booking.code,
      status: booking.status,
      guests: booking.guests,
      totalHalalas: booking.totalHalalas,
      refundedHalalas: booking.refundedHalalas,
      currency: booking.currency,
      titleAr: booking.titleAr,
      titleEn: booking.titleEn,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      timezone: booking.timezone,
      slotId: booking.slotId,
      experienceId: booking.experienceId,
      guestId: booking.guestId,
      guestName: user.name,
    })
    .from(booking)
    .innerJoin(user, eq(user.id, booking.guestId))
    .where(
      and(
        eq(booking.hostId, input.hostId),
        input.experienceId
          ? eq(booking.experienceId, input.experienceId)
          : undefined,
        input.status?.length
          ? inArray(booking.status, input.status)
          : inArray(booking.status, [
              BookingStatus.CONFIRMED,
              BookingStatus.COMPLETED,
              BookingStatus.CANCELLED,
            ]),
        input.from ? gte(booking.startsAt, input.from) : undefined,
        input.to ? lt(booking.startsAt, input.to) : undefined,
        input.endsAfter ? gt(booking.endsAt, input.endsAfter) : undefined,
        input.endsBy ? lte(booking.endsAt, input.endsBy) : undefined,
      ),
    )
    .orderBy(
      input.order === "asc" ? asc(booking.startsAt) : desc(booking.startsAt),
    )
    .limit(Math.min(input.limit ?? 100, 500));

/** Bookings on one slot (host calendar / admin): live ones first. */
export const listSlotBookings = async (slotId: string) =>
  db
    .select({
      id: booking.id,
      code: booking.code,
      status: booking.status,
      guests: booking.guests,
      guestId: booking.guestId,
      totalHalalas: booking.totalHalalas,
    })
    .from(booking)
    .where(eq(booking.slotId, slotId))
    .orderBy(asc(booking.status), asc(booking.createdAt));
