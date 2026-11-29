import { and, desc, inArray } from "@workspace/db";
import { booking, experience } from "@workspace/db/schema";
import { db } from "@workspace/db/server";

import { otherOf } from "./access";

import type { BookingStatus } from "@workspace/shared/constants";

interface ThreadRow {
  experienceId: string | null;
  userAId: string;
  userBId: string;
}

export interface ListingCard {
  id: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  timezone: string;
  /** First-party upload key of the cover photo. */
  image: string | null;
}

export interface LinkedBooking {
  id: string;
  hostId: string;
  status: BookingStatus;
  startsAt: Date;
  timezone: string;
}

export interface ThreadContext {
  listings: Map<string, ListingCard>;
  bookings: Map<string, LinkedBooking>;
}

/**
 * What each thread is about: the listing card and the latest booking between the pair for that
 * listing (so the header can say "Confirmed, 12 Dec"). One query each, whatever the page size.
 */
export const loadContext = async (
  rows: ThreadRow[],
): Promise<ThreadContext> => {
  const listings = new Map<string, ListingCard>();
  const bookings = new Map<string, LinkedBooking>();
  const experienceIds = [
    ...new Set(
      rows.flatMap((row) => (row.experienceId ? [row.experienceId] : [])),
    ),
  ];
  if (experienceIds.length === 0) return { listings, bookings };

  const found = await db
    .select({
      id: experience.id,
      slug: experience.slug,
      titleAr: experience.titleAr,
      titleEn: experience.titleEn,
      timezone: experience.timezone,
      images: experience.images,
    })
    .from(experience)
    .where(inArray(experience.id, experienceIds));

  for (const { images, ...row } of found) {
    listings.set(row.id, { ...row, image: images[0] ?? null });
  }

  const people = [
    ...new Set(rows.flatMap((row) => [row.userAId, row.userBId])),
  ];
  const latest = await db
    .selectDistinctOn([booking.experienceId, booking.guestId], {
      id: booking.id,
      experienceId: booking.experienceId,
      guestId: booking.guestId,
      hostId: booking.hostId,
      status: booking.status,
      startsAt: booking.startsAt,
      timezone: booking.timezone,
    })
    .from(booking)
    .where(
      and(
        inArray(booking.experienceId, experienceIds),
        inArray(booking.guestId, people),
      ),
    )
    .orderBy(booking.experienceId, booking.guestId, desc(booking.createdAt));

  for (const row of latest) {
    bookings.set(`${row.experienceId}:${row.guestId}`, row);
  }

  return { listings, bookings };
};

/** The listing + booking of one thread, shaped for the client. Dates are ISO strings. */
export const contextFor = (
  row: ThreadRow,
  context: ThreadContext,
  me: string,
) => {
  const experienceId = row.experienceId;
  /* Either participant can be the guest of the booking. */
  const linked = experienceId
    ? (context.bookings.get(`${experienceId}:${me}`) ??
      context.bookings.get(`${experienceId}:${otherOf(row, me)}`) ??
      null)
    : null;

  return {
    listing: (experienceId && context.listings.get(experienceId)) || null,
    booking: linked
      ? {
          id: linked.id,
          status: linked.status,
          startsAt: linked.startsAt.toISOString(),
          timezone: linked.timezone,
          /** True when I am the host of this booking (the host area has its own detail page). */
          iAmHost: linked.hostId === me,
        }
      : null,
  };
};
