import { getReviewState } from "./lib/server";
import { TripReview } from "./trip-review";

import type { UiLabels } from "~/modules/common/components/ui-labels";

interface TripReviewSectionProps {
  readonly bookingId: string;
  readonly title: string;
  readonly ui: UiLabels;
}

/** Server wrapper for the trip page: asks the API where this booking stands with its review. */
export const TripReviewSection = async ({
  bookingId,
  title,
  ui,
}: TripReviewSectionProps) => {
  const state = await getReviewState(bookingId);

  if (!state) return null;

  return (
    <TripReview bookingId={bookingId} title={title} state={state} ui={ui} />
  );
};
