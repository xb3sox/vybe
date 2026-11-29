import { formatDate } from "@workspace/i18n";

import { RatingStars } from "~/modules/common/components/rating-stars";
import { ReportButton } from "~/modules/profile/report/report-button";

import type { ReviewDto } from "@workspace/api/lib/experiences";
import type { UiLabels } from "~/modules/common/components/ui-labels";

export interface ReviewLabels {
  readonly guest: string;
  readonly hostReply: string;
}

interface ReviewItemProps {
  readonly review: ReviewDto;
  readonly ui: UiLabels;
  readonly labels: ReviewLabels;
}

/** One review. Plain props only, so the server and the "show more" client list share it. */
export const ReviewItem = ({ review, ui, labels }: ReviewItemProps) => {
  const name = review.author.name || labels.guest;

  return (
    <article className="flex flex-col gap-3">
      <header className="flex items-center gap-3">
        <span
          aria-hidden
          className="bg-secondary text-foreground font-heading type-title grid size-11 shrink-0 place-items-center rounded-full"
        >
          {name.charAt(0).toUpperCase()}
        </span>
        <div className="flex min-w-0 flex-col">
          <p className="type-body text-foreground font-medium">
            <bdi>{name}</bdi>
          </p>
          <p className="type-small text-muted-foreground flex items-center gap-2">
            {/* Always a real score here: one review is one rating. */}
            <RatingStars
              ui={ui}
              rating={review.rating}
              reviewCount={Number.MAX_SAFE_INTEGER}
              variant="full"
              showCount={false}
            />
            <time dateTime={review.createdAt}>
              {formatDate(review.createdAt, {
                locale: ui.locale,
                dateStyle: undefined,
                month: "long",
                year: "numeric",
              })}
            </time>
          </p>
        </div>
      </header>
      <p className="type-body text-foreground measure text-pretty whitespace-pre-line">
        <bdi>{review.comment}</bdi>
      </p>
      <ReportButton
        targetType="REVIEW"
        targetId={review.id}
        className="-ms-2 w-fit"
      />
      {review.hostReply && (
        <div className="border-border ms-1 flex flex-col gap-1 border-s-2 ps-4">
          <p className="type-small text-foreground font-medium">
            {labels.hostReply}
          </p>
          <p className="type-body text-muted-foreground measure text-pretty whitespace-pre-line">
            <bdi>{review.hostReply}</bdi>
          </p>
        </div>
      )}
    </article>
  );
};
