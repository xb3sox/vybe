/**
 * Vybe transactional emails (marketplace events). Variables are plain, serialisable
 * facts (ids, halalas, ISO instants) — templates format them for the recipient's
 * locale and the listing time zone, so nothing rendered is ever stored.
 */
export const VybeEmailTemplate = {
  BOOKING_CONFIRMED: "booking-confirmed",
  BOOKING_CANCELLED: "booking-cancelled",
  REFUND_ISSUED: "refund-issued",
  BOOKING_AMENDED: "booking-amended",
  BOOKING_REMINDER: "booking-reminder",
  REVIEW_REQUEST: "review-request",
  HOST_NEW_BOOKING: "host-new-booking",
  HOST_BOOKING_CANCELLED: "host-booking-cancelled",
  HOST_LISTING_APPROVED: "host-listing-approved",
  HOST_LISTING_REJECTED: "host-listing-rejected",
  HOST_PAYOUT_PAID: "host-payout-paid",
  WELCOME: "welcome",
} as const;

export type VybeEmailTemplate =
  (typeof VybeEmailTemplate)[keyof typeof VybeEmailTemplate];

/** Every Vybe email links back to the app and greets the recipient by first name. */
interface VybeBase {
  /** Public origin of the app, no trailing slash (e.g. https://vybe.sa). */
  origin: string;
  /** Recipient's display name (greeting only). */
  name: string;
}

/** Price snapshot + terms of one booking, as the guest agreed to them. */
export interface VybeBookingFacts {
  bookingId: string;
  code: string;
  titleAr: string;
  titleEn: string;
  /** ISO instants. */
  startsAt: string;
  endsAt: string;
  /** IANA zone of the listing. */
  timezone: string;
  guests: number;
  subtotalHalalas: number;
  serviceFeeHalalas: number;
  /** VAT already inside the total (a receipt line, not an extra charge). */
  vatHalalas: number;
  totalHalalas: number;
  currency: string;
  /** Only for recipients who may know it (confirmed guests, reminders). */
  meetingPointAr?: string | null;
  meetingPointEn?: string | null;
}

type Booking = VybeBase & VybeBookingFacts;

export type VybeEmailVariables = {
  [VybeEmailTemplate.BOOKING_CONFIRMED]: Booking;
  [VybeEmailTemplate.BOOKING_CANCELLED]: Booking & {
    /** Refund owed for this cancellation (0 = none). */
    refundHalalas: number;
    cancelledBy: "GUEST" | "HOST" | "ADMIN" | "SYSTEM";
  };
  [VybeEmailTemplate.REFUND_ISSUED]: VybeBase & {
    bookingId: string;
    code: string;
    titleAr: string;
    titleEn: string;
    amountHalalas: number;
    currency: string;
  };
  [VybeEmailTemplate.BOOKING_AMENDED]: Booking & {
    /** Money returned by this change (0 = none). */
    refundHalalas: number;
  };
  [VybeEmailTemplate.BOOKING_REMINDER]: Booking;
  [VybeEmailTemplate.REVIEW_REQUEST]: VybeBase & {
    bookingId: string;
    titleAr: string;
    titleEn: string;
  };
  [VybeEmailTemplate.HOST_NEW_BOOKING]: Booking & { guestName: string };
  [VybeEmailTemplate.HOST_BOOKING_CANCELLED]: Booking & {
    guestName: string;
  };
  [VybeEmailTemplate.HOST_LISTING_APPROVED]: VybeBase & {
    experienceId: string;
    titleAr: string;
    titleEn: string;
  };
  [VybeEmailTemplate.HOST_LISTING_REJECTED]: VybeBase & {
    experienceId: string;
    titleAr: string;
    titleEn: string;
    reason: string | null;
  };
  [VybeEmailTemplate.HOST_PAYOUT_PAID]: VybeBase & {
    amountHalalas: number;
    currency: string;
  };
  [VybeEmailTemplate.WELCOME]: VybeBase;
};
