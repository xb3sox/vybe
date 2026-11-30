import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

/** Translated host errors — every key exists in `host.json` (ar + en) under `error.*`. */
export const HostErrorKey = {
  notFound: HttpStatusCode.NOT_FOUND,
  alreadyHost: HttpStatusCode.CONFLICT,
  hostRevoked: HttpStatusCode.FORBIDDEN,
  staleVersion: HttpStatusCode.CONFLICT,
  listingIncomplete: HttpStatusCode.UNPROCESSABLE_ENTITY,
  listingLocked: HttpStatusCode.FORBIDDEN,
  listingArchived: HttpStatusCode.CONFLICT,
  /** The new city is in another time zone and the listing still has upcoming sessions. */
  zoneChangeHasSessions: HttpStatusCode.CONFLICT,
  listingNotPausable: HttpStatusCode.CONFLICT,
  listingHasBookings: HttpStatusCode.CONFLICT,
  listingNotDeletable: HttpStatusCode.CONFLICT,
  alreadyInReview: HttpStatusCode.CONFLICT,
  tooManyPhotos: HttpStatusCode.UNPROCESSABLE_ENTITY,
  slotInPast: HttpStatusCode.UNPROCESSABLE_ENTITY,
  slotTooFar: HttpStatusCode.UNPROCESSABLE_ENTITY,
  tooManySlots: HttpStatusCode.UNPROCESSABLE_ENTITY,
  slotExists: HttpStatusCode.CONFLICT,
  slotStarted: HttpStatusCode.CONFLICT,
  slotCancelled: HttpStatusCode.CONFLICT,
  capacityBelowBooked: HttpStatusCode.CONFLICT,
  payoutBelowMinimum: HttpStatusCode.UNPROCESSABLE_ENTITY,
  payoutExceedsBalance: HttpStatusCode.CONFLICT,
  payoutOpen: HttpStatusCode.CONFLICT,
  payoutNoDestination: HttpStatusCode.UNPROCESSABLE_ENTITY,
  idempotencyConflict: HttpStatusCode.CONFLICT,
} as const;
export type HostErrorKey = keyof typeof HostErrorKey;

export const hostError = (key: HostErrorKey) =>
  new HttpException(HostErrorKey[key], { code: `host:error.${key}` });
