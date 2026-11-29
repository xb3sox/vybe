import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/server";

/** The guest's review state for one of their bookings (null = not theirs). */
export const getReviewState = (bookingId: string) =>
  handle(api.reviews.booking[":bookingId"].$get, { throwOnError: false })({
    param: { bookingId },
  });

export const getHostReviews = (page: number, unreplied: boolean) =>
  handle(api.reviews.host.$get)({
    query: { page: String(page), unreplied: unreplied ? "true" : "false" },
  });

export type ReviewStateData = NonNullable<
  Awaited<ReturnType<typeof getReviewState>>
>;
export type HostReviewsData = Awaited<ReturnType<typeof getHostReviews>>;
