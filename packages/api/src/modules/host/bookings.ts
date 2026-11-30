/**
 * The host's view of bookings. Reads and writes go through the bookings
 * service; this file only narrows them to "bookings on MY listings" and to
 * what a host may know about a guest: a first name and the party size.
 */
import { eq } from "@workspace/db";
import { user } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  BookingStatus,
  SlotStatus,
  UserRole,
} from "@workspace/shared/constants";

import {
  cancelBooking,
  completeBooking,
  getTrip,
  listHostBookings,
} from "../bookings/service";
import { creditCompletedBooking, hostEarningFor } from "../payouts/earnings";
import { hostError } from "./errors";
import { HostBookingsTab } from "./schema";

import type { Actor } from "../bookings/service";

export const firstNameOf = (name: string | null | undefined) =>
  (name ?? "").trim().split(/\s+/)[0] ?? "";

const TAB_STATUSES: Record<HostBookingsTab, BookingStatus[]> = {
  upcoming: [BookingStatus.CONFIRMED],
  toComplete: [BookingStatus.CONFIRMED],
  past: [BookingStatus.COMPLETED],
  cancelled: [BookingStatus.CANCELLED],
};

export const listBookingsForHost = async (
  hostId: string,
  tab: HostBookingsTab = HostBookingsTab.UPCOMING,
  now = new Date(),
) => {
  const rows = await listHostBookings({
    hostId,
    status: TAB_STATUSES[tab],
    /* Upcoming includes a session in progress; soonest first, sorted in SQL
       before the limit, so the next session is never cut off. */
    ...(tab === HostBookingsTab.UPCOMING
      ? { endsAfter: now, order: "asc" as const }
      : {}),
    /* Only sessions that have ENDED can be marked attended. */
    ...(tab === HostBookingsTab.TO_COMPLETE ? { endsBy: now } : {}),
    limit: 200,
  });

  return rows.map(({ guestId: _guestId, guestName, ...row }) => ({
    ...row,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    /** Started, not ended: listed under upcoming, cannot be marked attended yet. */
    isInProgress:
      row.startsAt.getTime() <= now.getTime() &&
      row.endsAt.getTime() > now.getTime(),
    guestFirstName: firstNameOf(guestName),
  }));
};
export type HostBookingItem = Awaited<
  ReturnType<typeof listBookingsForHost>
>[number];

/** Loads a booking only if it is on one of the actor's listings (else 404). */
const ownTrip = async (actor: Actor, bookingId: string, locale?: string) => {
  const trip = await getTrip(actor, bookingId, locale);
  const isHost =
    trip.booking.hostId === actor.id || actor.role === UserRole.ADMIN;
  if (!isHost) throw hostError("notFound");
  return trip;
};

export const getBookingForHost = async (
  actor: Actor,
  bookingId: string,
  locale = "ar",
  now = new Date(),
) => {
  const trip = await ownTrip(actor, bookingId, locale);
  const { booking: row } = trip;
  const [guest] = await db
    .select({ name: user.name, deletedAt: user.deletedAt })
    .from(user)
    .where(eq(user.id, row.guestId));

  const isConfirmed = row.status === BookingStatus.CONFIRMED;
  const hasStarted = row.startsAt.getTime() <= now.getTime();
  const hasEnded = row.endsAt.getTime() <= now.getTime();
  const heldHalalas = trip.receipt.netPaidHalalas;

  return {
    id: row.id,
    code: row.code,
    status: row.status,
    guests: row.guests,
    guestFirstName: guest?.deletedAt ? "" : firstNameOf(guest?.name),
    titleAr: row.titleAr,
    titleEn: row.titleEn,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    timezone: row.timezone,
    currency: row.currency,
    experienceId: row.experienceId,
    slotId: row.slotId,
    /** Price of the seats (what the listing charges), before Vybe's fees. */
    subtotalHalalas: row.subtotalHalalas,
    /** What the host is paid once the session is completed. */
    earning: hostEarningFor({
      subtotalHalalas: row.subtotalHalalas,
      serviceFeeHalalas: row.serviceFeeHalalas,
      heldHalalas,
    }),
    refundedHalalas: trip.receipt.refundedHalalas,
    cancelReason: row.cancelReason,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    /** Attended: allowed once the session has ended and money is held. */
    canComplete:
      isConfirmed && hasEnded && trip.slot.status !== SlotStatus.CANCELLED,
    /** Host cancellation (full refund): only before the session starts. */
    canCancel: isConfirmed && !hasStarted,
  };
};
export type HostBookingDetail = Awaited<ReturnType<typeof getBookingForHost>>;

/** Marks a booking attended, then credits the host — once, however often this runs. */
export const completeBookingForHost = async (
  actor: Actor,
  bookingId: string,
) => {
  await ownTrip(actor, bookingId);
  const completed = await completeBooking({ bookingId, actor });
  const credit = await creditCompletedBooking(bookingId);

  return {
    id: bookingId,
    status: completed?.status ?? BookingStatus.COMPLETED,
    creditedHalalas: credit?.amountHalalas ?? 0,
  };
};

/** Host cancels one booking: the guest is refunded in full by the bookings service. */
export const cancelBookingForHost = async (
  actor: Actor,
  bookingId: string,
  reason: string,
) => {
  await ownTrip(actor, bookingId);
  return cancelBooking({ bookingId, actor, reason });
};
