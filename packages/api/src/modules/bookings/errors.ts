import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

/** Translated booking errors — every key exists in `bookings.json` (ar + en) under `error.*`. */
export const BookingErrorKey = {
  notFound: HttpStatusCode.NOT_FOUND,
  slotUnavailable: HttpStatusCode.CONFLICT,
  soldOut: HttpStatusCode.CONFLICT,
  ownListing: HttpStatusCode.FORBIDDEN,
  guestsOutOfRange: HttpStatusCode.UNPROCESSABLE_ENTITY,
  alreadyBooked: HttpStatusCode.CONFLICT,
  idempotencyConflict: HttpStatusCode.CONFLICT,
  notCancellable: HttpStatusCode.CONFLICT,
  tooLate: HttpStatusCode.CONFLICT,
  notAmendable: HttpStatusCode.CONFLICT,
  staleVersion: HttpStatusCode.CONFLICT,
  amendPending: HttpStatusCode.CONFLICT,
  forbidden: HttpStatusCode.FORBIDDEN,
  providerUnavailable: HttpStatusCode.SERVICE_UNAVAILABLE,
  refundFailed: HttpStatusCode.BAD_GATEWAY,
  amountMismatch: HttpStatusCode.CONFLICT,
  notComplete: HttpStatusCode.CONFLICT,
  belowMinimum: HttpStatusCode.UNPROCESSABLE_ENTITY,
  /** The price moved since the guest saw it: show the new total, ask again. */
  priceChanged: HttpStatusCode.CONFLICT,
  /** The listing is women/men only and the guest did not confirm it (or it changed): re-quote. */
  audienceNotAcknowledged: HttpStatusCode.CONFLICT,
} as const;
export type BookingErrorKey = keyof typeof BookingErrorKey;

export const bookingError = (key: BookingErrorKey) =>
  new HttpException(BookingErrorKey[key], { code: `bookings:error.${key}` });

/** Postgres error code of a failed statement (drizzle wraps the driver error in `cause`). */
export const pgErrorCode = (error: unknown) => {
  const source = (error as { cause?: unknown }).cause ?? error;
  return (source as { code?: string } | null)?.code;
};

export const isUniqueViolation = (error: unknown) =>
  pgErrorCode(error) === "23505";
export const isCheckViolation = (error: unknown) =>
  pgErrorCode(error) === "23514";
