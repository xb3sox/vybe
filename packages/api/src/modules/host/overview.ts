/** Host home: what is on today, what is next, what needs the host, and money at a glance. */
import { BookingStatus, ExperienceStatus } from "@workspace/shared/constants";

import { getEarnings } from "../payouts/service";
import { listBookingsForHost } from "./bookings";
import { listHostListings } from "./listings";
import { HostBookingsTab } from "./schema";
import { listHostSlots } from "./slots";
import { addDays, localDayOf } from "./time";

const UPCOMING_DAYS = 14;

export const getHostOverview = async (hostId: string, now = new Date()) => {
  const today = localDayOf(now);
  const [listings, slots, toComplete, upcoming, earnings] = await Promise.all([
    listHostListings(hostId, now),
    listHostSlots(
      hostId,
      { from: today, to: addDays(today, UPCOMING_DAYS) },
      now,
    ),
    listBookingsForHost(hostId, HostBookingsTab.TO_COMPLETE, now),
    listBookingsForHost(hostId, HostBookingsTab.UPCOMING, now),
    getEarnings(hostId),
  ]);

  const live = slots.filter((slot) => slot.status !== "CANCELLED");
  const count = (status: string) =>
    listings.filter((listing) => listing.status === status).length;

  return {
    today,
    todaySessions: live.filter((slot) => slot.day === today),
    upcomingSessions: live
      .filter((slot) => slot.day !== today && !slot.hasStarted)
      .slice(0, 6),
    actions: {
      /** Sessions that ended with guests not marked attended yet. */
      bookingsToComplete: toComplete.filter(
        (row) =>
          row.status === BookingStatus.CONFIRMED &&
          new Date(row.endsAt).getTime() <= now.getTime(),
      ).length,
      drafts: count(ExperienceStatus.DRAFT),
      rejected: listings
        .filter((listing) => listing.status === ExperienceStatus.REJECTED)
        .map((listing) => ({
          id: listing.id,
          titleAr: listing.titleAr,
          titleEn: listing.titleEn,
          rejectionNote: listing.rejectionNote,
        })),
      /** Live listings guests cannot book because no session is scheduled. */
      liveWithoutSessions: listings
        .filter(
          (listing) =>
            listing.status === ExperienceStatus.APPROVED &&
            listing.upcomingSlots === 0,
        )
        .map((listing) => ({
          id: listing.id,
          titleAr: listing.titleAr,
          titleEn: listing.titleEn,
        })),
      payoutDestinationMissing:
        !earnings.destination && earnings.availableHalalas > 0,
    },
    listings: {
      total: listings.length,
      live: count(ExperienceStatus.APPROVED),
      pending: count(ExperienceStatus.PENDING),
      draft: count(ExperienceStatus.DRAFT),
      rejected: count(ExperienceStatus.REJECTED),
      paused: count(ExperienceStatus.PAUSED),
    },
    upcomingGuests: upcoming.reduce((sum, row) => sum + row.guests, 0),
    upcomingBookings: upcoming.length,
    earnings: {
      currency: earnings.currency,
      availableHalalas: earnings.availableHalalas,
      reservedHalalas: earnings.reservedHalalas,
      upcomingHalalas: earnings.upcomingHalalas,
      paidOutHalalas: earnings.paidOutHalalas,
    },
  };
};
export type HostOverview = Awaited<ReturnType<typeof getHostOverview>>;
