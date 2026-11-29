import { REVIEWS_PAGE_SIZE } from "@workspace/api/lib/experiences";
import { formatNumber } from "@workspace/i18n";
import { Icons } from "@workspace/ui-web/icons";

import {
  MIN_REVIEWS_FOR_RATING,
  RatingStars,
} from "~/modules/common/components/rating-stars";

import { MoreReviews } from "./more-reviews";
import { ReviewItem } from "./review-item";

import type { ExperienceDetailDto } from "@workspace/api/lib/experiences";
import type { TFunction } from "@workspace/i18n";
import type { UiLabels } from "~/modules/common/components/ui-labels";

interface ReviewsProps {
  readonly experience: ExperienceDetailDto;
  readonly t: TFunction<"experiences">;
  readonly ui: UiLabels;
}

const STARS = [5, 4, 3, 2, 1] as const;

/** Rating summary and reviews. The score only appears once there are enough reviews. */
export const Reviews = ({ experience, t, ui }: ReviewsProps) => {
  const { reviews, slug } = experience;
  const { locale } = ui;
  const labels = {
    guest: t("detail.reviews.guest"),
    hostReply: t("detail.reviews.hostReply"),
    more: t("detail.reviews.more"),
  };
  const hasScore = reviews.count >= MIN_REVIEWS_FOR_RATING;
  const number = (value: number) => formatNumber(value, { locale });

  return (
    <section aria-labelledby="reviews" className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h2 id="reviews" className="type-h2 text-foreground">
          {t("detail.reviews.title")}
        </h2>
        <p className="type-body text-muted-foreground">
          {t("detail.reviews.verified")}
        </p>
      </div>

      {reviews.count === 0 ? (
        <div className="bg-card flex flex-col gap-1.5 rounded-xl border p-6">
          <h3 className="type-title text-foreground">
            {t("detail.reviews.empty.title")}
          </h3>
          <p className="type-body text-muted-foreground text-pretty">
            {t("detail.reviews.empty.body")}
          </p>
        </div>
      ) : (
        <>
          {hasScore ? (
            <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:gap-12">
              <div className="flex flex-col gap-1.5">
                <p className="type-numeric font-heading text-foreground text-5xl font-semibold">
                  {formatNumber(reviews.average, {
                    locale,
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  })}
                </p>
                <RatingStars
                  ui={ui}
                  rating={reviews.average}
                  reviewCount={reviews.count}
                  variant="full"
                />
              </div>
              <ul className="flex w-full max-w-sm flex-col gap-1.5">
                {STARS.map((stars) => {
                  const count = reviews.distribution[stars - 1] ?? 0;

                  return (
                    <li
                      key={stars}
                      className="type-small type-numeric text-muted-foreground flex items-center gap-3"
                    >
                      <span className="flex w-8 items-center gap-1">
                        {number(stars)}
                        <Icons.Star
                          aria-hidden
                          className="size-3 fill-current"
                        />
                      </span>
                      <span
                        aria-hidden
                        className="bg-secondary h-2 flex-1 overflow-hidden rounded-full"
                      >
                        <span
                          className="bg-foreground block h-full rounded-full"
                          style={{
                            width: `${(count / reviews.count) * 100}%`,
                          }}
                        />
                      </span>
                      <span className="w-6 text-end">{number(count)}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <p className="type-body type-numeric text-foreground font-medium">
              {t("detail.reviews.few", { count: number(reviews.count) })}
            </p>
          )}

          <ul className="grid gap-x-12 gap-y-10 sm:grid-cols-2">
            {reviews.items.map((review) => (
              <li key={review.id}>
                <ReviewItem review={review} ui={ui} labels={labels} />
              </li>
            ))}
            <MoreReviews
              slug={slug}
              shown={reviews.items.length}
              total={reviews.count}
              pageSize={REVIEWS_PAGE_SIZE}
              ui={ui}
              labels={labels}
            />
          </ul>
        </>
      )}
    </section>
  );
};
