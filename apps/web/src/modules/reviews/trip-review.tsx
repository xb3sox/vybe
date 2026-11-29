"use client";

import { useState } from "react";

import { ReviewState } from "@workspace/api/lib/reviews";
import { formatDate, useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { RatingStars } from "~/modules/common/components/rating-stars";

import { ReviewForm } from "./review-form";

import type { ReviewStateDto } from "@workspace/api/lib/reviews";
import type { UiLabels } from "~/modules/common/components/ui-labels";

interface TripReviewProps {
  readonly bookingId: string;
  readonly title: string;
  readonly state: ReviewStateDto;
  readonly ui: UiLabels;
}

const Shell = ({ children }: { readonly children: React.ReactNode }) => (
  <section
    id="review"
    className="bg-card flex scroll-mt-24 flex-col gap-4 rounded-xl border p-4 md:p-6"
  >
    {children}
  </section>
);

/** The review card on a trip: write it, see it, edit it for a day, read the host reply. */
export const TripReview = ({
  bookingId,
  title,
  state,
  ui,
}: TripReviewProps) => {
  const { t } = useTranslation("reviews");
  const [isEditing, setIsEditing] = useState(false);
  const date = (value: string) =>
    formatDate(value, { locale: ui.locale, dateStyle: "medium" });

  if (state.state === ReviewState.NOT_COMPLETED) {
    return (
      <Shell>
        <p className="type-body text-muted-foreground flex items-center gap-2">
          <Icons.Star aria-hidden className="size-5 shrink-0" />
          {t("state.notCompleted")}
        </p>
      </Shell>
    );
  }

  if (state.state === ReviewState.WINDOW_CLOSED) {
    return (
      <Shell>
        <p className="type-body text-muted-foreground">
          {t("state.windowClosed")}
        </p>
      </Shell>
    );
  }

  if (state.state === ReviewState.ELIGIBLE) {
    return (
      <Shell>
        <ReviewForm mode="create" bookingId={bookingId} title={title} />
        {state.reviewableUntil && (
          <p className="type-caption text-muted-foreground">
            {t("state.reviewableUntil", { date: date(state.reviewableUntil) })}
          </p>
        )}
      </Shell>
    );
  }

  const review = state.review;
  if (!review) return null;

  return (
    <Shell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="type-title text-foreground">{t("state.yourReview")}</h3>
        {review.canEdit && !isEditing && (
          <Button
            variant="ghost"
            className="min-h-11 gap-1.5"
            onClick={() => setIsEditing(true)}
          >
            <Icons.Pencil aria-hidden className="size-4" />
            {t("form.edit")}
          </Button>
        )}
      </div>

      {isEditing ? (
        <ReviewForm
          mode="edit"
          reviewId={review.id}
          rating={review.rating}
          comment={review.comment}
          onDone={() => setIsEditing(false)}
        />
      ) : (
        <>
          <p className="type-small text-muted-foreground flex items-center gap-2">
            <RatingStars
              ui={ui}
              rating={review.rating}
              reviewCount={Number.MAX_SAFE_INTEGER}
              variant="full"
              showCount={false}
            />
            <time dateTime={review.createdAt}>{date(review.createdAt)}</time>
          </p>
          <p className="type-body text-foreground measure text-pretty whitespace-pre-line">
            <bdi>{review.comment}</bdi>
          </p>
          {review.hidden && (
            <p className="type-small text-warning-foreground bg-warning/10 rounded-lg p-3">
              {t("state.hidden")}
            </p>
          )}
          {review.canEdit && (
            <p className="type-caption text-muted-foreground">
              {t("state.editableUntil", { date: date(review.editableUntil) })}
            </p>
          )}
          {review.hostReply && (
            <div className="border-border ms-1 flex flex-col gap-1 border-s-2 ps-4">
              <p className="type-small text-foreground font-medium">
                {t("state.hostReply")}
              </p>
              <p className="type-body text-muted-foreground measure text-pretty whitespace-pre-line">
                <bdi>{review.hostReply}</bdi>
              </p>
            </div>
          )}
        </>
      )}
    </Shell>
  );
};
