import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/server";

import type { HostBookingsTab } from "@workspace/api/lib/host";

/** Server reads go through the API (the real gate); null = not found / not yours. */
export const getOverview = () => handle(api.host.overview.$get)();

export const getListings = () => handle(api.host.listings.$get)();

export const getListing = (id: string) =>
  handle(api.host.listings[":id"].$get, { throwOnError: false })({
    param: { id },
  });

export const getSlots = (query: {
  from?: string;
  to?: string;
  experienceId?: string;
}) => handle(api.host.slots.$get)({ query });

export const getBookings = (tab: HostBookingsTab) =>
  handle(api.host.bookings.$get)({ query: { tab } });

export const getBooking = (id: string) =>
  handle(api.host.bookings[":id"].$get, { throwOnError: false })({
    param: { id },
  });

export const getEarnings = () => handle(api.payouts.$get)();

export type OverviewData = Awaited<ReturnType<typeof getOverview>>;
export type ListingsData = Awaited<ReturnType<typeof getListings>>;
export type ListingData = NonNullable<Awaited<ReturnType<typeof getListing>>>;
export type SlotsData = Awaited<ReturnType<typeof getSlots>>;
export type BookingsData = Awaited<ReturnType<typeof getBookings>>;
export type BookingData = NonNullable<Awaited<ReturnType<typeof getBooking>>>;
export type EarningsData = Awaited<ReturnType<typeof getEarnings>>;
