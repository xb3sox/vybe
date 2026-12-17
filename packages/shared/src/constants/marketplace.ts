/**
 * Vybe marketplace vocabulary. Single source of truth for the Postgres enums
 * in `@workspace/db/schema` and for API/UI code (safe to import on the client).
 */

type Values<T> = T[keyof T];

export const UserRole = {
  GUEST: "GUEST",
  HOST: "HOST",
  ADMIN: "ADMIN",
} as const;
export type UserRole = Values<typeof UserRole>;

export const AccountType = {
  INDIVIDUAL: "INDIVIDUAL",
  BUSINESS: "BUSINESS",
} as const;
export type AccountType = Values<typeof AccountType>;

export const ExperienceStatus = {
  DRAFT: "DRAFT",
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
  PAUSED: "PAUSED",
  ARCHIVED: "ARCHIVED",
} as const;
export type ExperienceStatus = Values<typeof ExperienceStatus>;

export const ExperienceCategory = {
  DESERT: "DESERT",
  HERITAGE: "HERITAGE",
  FOOD: "FOOD",
  ADVENTURE: "ADVENTURE",
  NATURE: "NATURE",
  SEA: "SEA",
  ARTS: "ARTS",
  WORKSHOP: "WORKSHOP",
  WELLNESS: "WELLNESS",
  SPORTS: "SPORTS",
  FAMILY: "FAMILY",
} as const;
export type ExperienceCategory = Values<typeof ExperienceCategory>;

/** Who an experience is for. Stored as a text[] on the listing. */
export const AudienceTag = {
  EVERYONE: "EVERYONE",
  FAMILIES: "FAMILIES",
  WOMEN_ONLY: "WOMEN_ONLY",
  MEN_ONLY: "MEN_ONLY",
  KIDS: "KIDS",
  COUPLES: "COUPLES",
  GROUPS: "GROUPS",
} as const;
export type AudienceTag = Values<typeof AudienceTag>;

export const CancellationPolicy = {
  /** Full refund 24h+ before start, half of (total - fee) inside 24h. */
  FLEXIBLE: "FLEXIBLE",
  /** Full refund 5d+ before start, half from 5d to 24h, nothing inside 24h. */
  MODERATE: "MODERATE",
  /** Half of (total - fee) 7d+ before start, nothing after. */
  STRICT: "STRICT",
} as const;
export type CancellationPolicy = Values<typeof CancellationPolicy>;

export const SlotStatus = {
  OPEN: "OPEN",
  FULL: "FULL",
  CANCELLED: "CANCELLED",
} as const;
export type SlotStatus = Values<typeof SlotStatus>;

export const BookingStatus = {
  /** Seats held, waiting for a provider-confirmed capture (expires at `holdExpiresAt`). */
  PENDING_PAYMENT: "PENDING_PAYMENT",
  CONFIRMED: "CONFIRMED",
  CANCELLED: "CANCELLED",
  COMPLETED: "COMPLETED",
  EXPIRED: "EXPIRED",
} as const;
export type BookingStatus = Values<typeof BookingStatus>;

export const PaymentStatus = {
  PENDING: "PENDING",
  PAID: "PAID",
  PARTIALLY_REFUNDED: "PARTIALLY_REFUNDED",
  REFUNDED: "REFUNDED",
  FAILED: "FAILED",
} as const;
export type PaymentStatus = Values<typeof PaymentStatus>;

/** One provider payment attempt for a booking: the checkout, or a party-size increase. */
export const BookingChargeKind = {
  INITIAL: "INITIAL",
  AMEND: "AMEND",
} as const;
export type BookingChargeKind = Values<typeof BookingChargeKind>;

export const BookingChargeStatus = {
  PENDING: "PENDING",
  PAID: "PAID",
  FAILED: "FAILED",
  EXPIRED: "EXPIRED",
  /** Provider says paid but amount/currency do not match: seats released, money held for a human. */
  REVIEW: "REVIEW",
} as const;
export type BookingChargeStatus = Values<typeof BookingChargeStatus>;

/** One refund request to the provider, recorded BEFORE it is sent (never sent twice blindly). */
export const BookingRefundStatus = {
  PENDING: "PENDING",
  SUCCEEDED: "SUCCEEDED",
  /** Sent, never confirmed and never seen at the provider: not re-sent, waits for a human. */
  REVIEW: "REVIEW",
} as const;
export type BookingRefundStatus = Values<typeof BookingRefundStatus>;

export const BookingRefundKind = {
  /** Cancellation refund: counts toward booking.refundedHalalas. */
  CANCEL: "CANCEL",
  /** Smaller party. */
  AMEND: "AMEND",
  /** Paid after the hold was gone / session started / already refunded. */
  LATE: "LATE",
} as const;
export type BookingRefundKind = Values<typeof BookingRefundKind>;

export const MoneyMovementType = {
  CAPTURE: "CAPTURE",
  REFUND: "REFUND",
  PAYOUT: "PAYOUT",
} as const;
export type MoneyMovementType = Values<typeof MoneyMovementType>;

export const PayoutStatus = {
  PENDING: "PENDING",
  PAID: "PAID",
  REJECTED: "REJECTED",
} as const;
export type PayoutStatus = Values<typeof PayoutStatus>;

export const ReportTargetType = {
  EXPERIENCE: "EXPERIENCE",
  USER: "USER",
  POST: "POST",
  REVIEW: "REVIEW",
  COMMUNITY: "COMMUNITY",
  MESSAGE: "MESSAGE",
} as const;
export type ReportTargetType = Values<typeof ReportTargetType>;

export const ReportStatus = {
  OPEN: "OPEN",
  RESOLVED: "RESOLVED",
  DISMISSED: "DISMISSED",
} as const;
export type ReportStatus = Values<typeof ReportStatus>;

export const UploadStatus = {
  /** Uploaded but not referenced yet — expired by a cleanup job. */
  PENDING: "PENDING",
  ATTACHED: "ATTACHED",
  DELETED: "DELETED",
} as const;
export type UploadStatus = Values<typeof UploadStatus>;

export const NotificationType = {
  BOOKING_CONFIRMED: "BOOKING_CONFIRMED",
  BOOKING_CANCELLED: "BOOKING_CANCELLED",
  BOOKING_AMENDED: "BOOKING_AMENDED",
  NEW_BOOKING: "NEW_BOOKING",
  REVIEW_RECEIVED: "REVIEW_RECEIVED",
  COMPLETION: "COMPLETION",
  REMINDER: "REMINDER",
  MESSAGE: "MESSAGE",
  COMMUNITY: "COMMUNITY",
  PAYOUT: "PAYOUT",
  ADMIN: "ADMIN",
} as const;
export type NotificationType = Values<typeof NotificationType>;

export const ReminderWindow = {
  /** More than 2h and up to 24h before start. */
  H24: "H24",
  /** Up to 2h before start. */
  H2: "H2",
} as const;
export type ReminderWindow = Values<typeof ReminderWindow>;

/** Tuple of a const map's values, in declaration order (for `pgEnum` / `z.enum`). */
export const enumValues = <T extends Record<string, string>>(map: T) =>
  Object.values(map) as [Values<T>, ...Values<T>[]];

/* Money: integer halalas everywhere (1 SAR = 100 halalas). Never floats. */
export const DEFAULT_CURRENCY = "SAR";
export const HALALAS_PER_UNIT = 100;
/** Guest service fee: round(subtotal * 12%). */
export const SERVICE_FEE_BPS = 1200;
/** Host share of a completed booking total: 88%. */
export const HOST_SHARE_BPS = 8800;
export const BPS_DENOMINATOR = 10_000;
/**
 * Saudi VAT: 15%. Guest prices are VAT-inclusive (ZATCA consumer pricing), so
 * VAT is a line *inside* the total: round(total * VAT_BPS / (BPS_DENOMINATOR + VAT_BPS)).
 * The formula lives in `@workspace/payments/pricing`.
 */
export const VAT_BPS = 1500;
/** Seats are held this long while the guest pays at the provider. */
export const BOOKING_HOLD_MINUTES = 15;

export const DEFAULT_TIMEZONE = "Asia/Riyadh";
export const DEFAULT_COUNTRY = "SA";
