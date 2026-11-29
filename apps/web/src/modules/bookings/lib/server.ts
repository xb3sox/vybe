import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/server";

/** Server reads go through the API (the real gate); null = not found / not yours. */
export const getTrips = () => handle(api.bookings.$get)();

export const getTrip = (id: string) =>
  handle(api.bookings[":id"].$get, { throwOnError: false })({
    param: { id },
  });

export const getCheckoutQuote = (slot: string, guests: number) =>
  handle(api.bookings.quote.$get, { throwOnError: false })({
    query: { slot, guests: String(guests) },
  });

export const getFakePayment = (ref: string) =>
  handle(api.payments.fake[":ref"].$get, { throwOnError: false })({
    param: { ref },
  });

export type TripsData = Awaited<ReturnType<typeof getTrips>>;
export type TripData = NonNullable<Awaited<ReturnType<typeof getTrip>>>;
export type QuoteData = NonNullable<
  Awaited<ReturnType<typeof getCheckoutQuote>>
>;
