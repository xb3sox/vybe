/**
 * Client-safe contract of the host, payouts and uploads APIs (schemas,
 * constants, pure helpers). Import as `@workspace/api/lib/host`.
 * No database code in here.
 */
export * from "../modules/host/schema";
export * from "../modules/host/time";
export { isSaudiIban, maskIban, normalizeIban } from "../modules/payouts/iban";

export type {
  HostBookingDetail,
  HostBookingItem,
} from "../modules/host/bookings";
export type { HostListing, HostListingSummary } from "../modules/host/listings";
export type { HostOverview } from "../modules/host/overview";
export type { HostSlot } from "../modules/host/slots";
export type { EarningsDto, PayoutDto } from "../modules/payouts/service";

export { MAX_UPLOAD_BYTES, UPLOAD_ACCEPT } from "../modules/uploads/limits";
export { CITY_NAMES, getCityLabel } from "../modules/experiences/cities";
