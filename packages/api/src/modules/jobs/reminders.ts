/**
 * Reminder + review-request producers. Both only WRITE to the outbox (the sender does
 * the sending), keyed by a unique dedupe key, so:
 *  - each booking gets each email exactly once, even with two workers running at once;
 *  - rows already queued are excluded in SQL (`NOT EXISTS`), so finished work can never
 *    fill the batch and starve later bookings (#72) — the scan is ordered by start time
 *    and bounded, and the next run continues where this one stopped.
 */
import { and, asc, eq, gt, lte, ne, or, sql } from "@workspace/db";
import {
  availabilitySlot,
  booking,
  emailOutbox,
  review,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { BookingStatus, SlotStatus } from "@workspace/shared/constants";

import { bookingFacts, enqueueEmail } from "./enqueue";

const HOUR = 60 * 60_000;
export const REMINDER_WINDOW_MS = 24 * HOUR;
/** Wait this long after completion before asking for a review. */
export const REVIEW_REQUEST_DELAY_MS = 2 * HOUR;
/** Reviews are accepted for 30 days; stop asking a bit earlier. */
export const REVIEW_REQUEST_MAX_AGE_MS = 14 * 24 * HOUR;

export const reminderKey = (bookingId: string) =>
  `booking-reminder-24h:${bookingId}`;
export const reviewRequestKey = (bookingId: string) =>
  `review-request:${bookingId}`;

/** Confirmed bookings starting within the next 24 h that have no reminder queued yet. */
export const enqueueReminders = async (
  options: { now?: Date; limit?: number } = {},
) => {
  const now = options.now ?? new Date();
  const limit = options.limit ?? 200;

  const due = await db
    .select({ booking })
    .from(booking)
    .innerJoin(availabilitySlot, eq(availabilitySlot.id, booking.slotId))
    .where(
      and(
        eq(booking.status, BookingStatus.CONFIRMED),
        gt(booking.startsAt, now),
        lte(booking.startsAt, new Date(now.getTime() + REMINDER_WINDOW_MS)),
        ne(availabilitySlot.status, SlotStatus.CANCELLED),
        sql`not exists (select 1 from ${emailOutbox} where ${emailOutbox.dedupeKey} = 'booking-reminder-24h:' || ${booking.id})`,
      ),
    )
    .orderBy(asc(booking.startsAt))
    .limit(limit);

  let queued = 0;
  for (const { booking: row } of due) {
    if (
      await enqueueEmail(db, {
        userId: row.guestId,
        template: "booking-reminder",
        data: bookingFacts(row),
        dedupeKey: reminderKey(row.id),
      })
    ) {
      queued += 1;
    }
  }
  return { scanned: due.length, queued };
};

/** Completed bookings with no review and no request yet. */
export const enqueueReviewRequests = async (
  options: { now?: Date; limit?: number } = {},
) => {
  const now = options.now ?? new Date();
  const limit = options.limit ?? 200;

  const due = await db
    .select({ booking })
    .from(booking)
    .where(
      and(
        eq(booking.status, BookingStatus.COMPLETED),
        /* The review API accepts reviews only after the session ended. */
        lte(booking.endsAt, now),
        /* Fully refunded bookings are not asked (free ones stay eligible). */
        or(
          eq(booking.totalHalalas, 0),
          sql`${booking.refundedHalalas} < ${booking.totalHalalas}`,
        ),
        lte(
          booking.completedAt,
          new Date(now.getTime() - REVIEW_REQUEST_DELAY_MS),
        ),
        gt(
          booking.completedAt,
          new Date(now.getTime() - REVIEW_REQUEST_MAX_AGE_MS),
        ),
        sql`not exists (select 1 from ${review} where ${review.bookingId} = ${booking.id})`,
        sql`not exists (select 1 from ${emailOutbox} where ${emailOutbox.dedupeKey} = 'review-request:' || ${booking.id})`,
      ),
    )
    .orderBy(asc(booking.completedAt))
    .limit(limit);

  let queued = 0;
  for (const { booking: row } of due) {
    if (
      await enqueueEmail(db, {
        userId: row.guestId,
        template: "review-request",
        data: {
          bookingId: row.id,
          titleAr: row.titleAr,
          titleEn: row.titleEn,
        },
        dedupeKey: reviewRequestKey(row.id),
      })
    ) {
      queued += 1;
    }
  }
  return { scanned: due.length, queued };
};
