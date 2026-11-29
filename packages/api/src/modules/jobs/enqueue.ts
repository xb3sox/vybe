/**
 * Writing to the email outbox. Always call INSIDE the transaction of the event the
 * email announces: the row exists if and only if that change was committed.
 * Facts only (ids, amounts, ISO instants): the recipient address is read at send time.
 */
import { sql } from "@workspace/db";
import { emailOutbox, user } from "@workspace/db/schema";
import { vatIncludedIn } from "@workspace/payments/pricing";
import { NotificationType } from "@workspace/shared/constants";

import type { Tx } from "../notifications/notify";
import type { Booking } from "@workspace/db/schema";
import type { EmailTemplate } from "@workspace/email";

export interface EnqueueEmailInput {
  userId: string;
  template: EmailTemplate;
  data: Record<string, unknown>;
  /** Unique per logical email: the same key never produces a second row. */
  dedupeKey: string;
  /** Earliest send time (default: now). */
  sendAfter?: Date;
}

/** Returns true when a new row was queued, false when the dedupe key already existed. */
export const enqueueEmail = async (
  tx: Pick<Tx, "insert">,
  input: EnqueueEmailInput,
) => {
  const inserted = await tx
    .insert(emailOutbox)
    .values({
      userId: input.userId,
      template: input.template,
      /* The recipient saved locale, read in the same statement (default ar). */
      locale: sql`coalesce((select ${user.locale} from ${user} where ${user.id} = ${input.userId}), 'ar')`,
      data: input.data,
      dedupeKey: input.dedupeKey,
      /* App clock, like the sender due check (the database clock may differ by a few ms). */
      nextAttemptAt: input.sendAfter ?? new Date(),
    })
    .onConflictDoNothing({ target: emailOutbox.dedupeKey })
    .returning({ id: emailOutbox.id });
  return inserted.length === 1;
};

export type BookingSnapshotSource = Pick<
  Booking,
  | "id"
  | "code"
  | "titleAr"
  | "titleEn"
  | "startsAt"
  | "endsAt"
  | "timezone"
  | "guests"
  | "subtotalHalalas"
  | "serviceFeeHalalas"
  | "totalHalalas"
  | "currency"
>;

/** The price and terms the guest agreed to, frozen at the moment of the event. */
export const bookingFacts = (b: BookingSnapshotSource) => ({
  bookingId: b.id,
  code: b.code,
  titleAr: b.titleAr,
  titleEn: b.titleEn,
  startsAt: b.startsAt.toISOString(),
  endsAt: b.endsAt.toISOString(),
  timezone: b.timezone,
  guests: b.guests,
  subtotalHalalas: b.subtotalHalalas,
  serviceFeeHalalas: b.serviceFeeHalalas,
  vatHalalas: vatIncludedIn(b.totalHalalas),
  totalHalalas: b.totalHalalas,
  currency: b.currency,
});

export interface BookingEmailExtra {
  /** Refund owed by this cancellation / amendment. */
  refundHalalas?: number;
  cancelledBy?: "GUEST" | "HOST" | "ADMIN" | "SYSTEM";
}

/**
 * Bookings slice hook (called from `bookings/ledger.ts#notify`, next to the in-app
 * notification): the email that goes with a booking notification, if any.
 */
export const enqueueBookingEmail = async (
  tx: Pick<Tx, "insert">,
  input: {
    userId: string;
    type: NotificationType;
    booking: BookingSnapshotSource & Pick<Booking, "guestId" | "version">;
    extra?: BookingEmailExtra;
  },
) => {
  const { booking: b, userId, type } = input;
  const base = {
    userId,
    data: { ...bookingFacts(b), ...input.extra },
  };
  const isGuest = userId === b.guestId;

  if (type === NotificationType.BOOKING_CONFIRMED) {
    return enqueueEmail(tx, {
      ...base,
      template: "booking-confirmed",
      dedupeKey: `booking-confirmed:${b.id}`,
    });
  }
  if (type === NotificationType.NEW_BOOKING) {
    return enqueueEmail(tx, {
      ...base,
      template: "host-new-booking",
      dedupeKey: `host-new-booking:${b.id}`,
    });
  }
  if (type === NotificationType.BOOKING_CANCELLED) {
    return enqueueEmail(tx, {
      ...base,
      template: isGuest ? "booking-cancelled" : "host-booking-cancelled",
      dedupeKey: `booking-cancelled:${b.id}:${isGuest ? "guest" : "host"}`,
    });
  }
  if (type === NotificationType.BOOKING_AMENDED) {
    return enqueueEmail(tx, {
      ...base,
      template: "booking-amended",
      dedupeKey: `booking-amended:${b.id}:v${b.version}`,
    });
  }
  return false;
};
