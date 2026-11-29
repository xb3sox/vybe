"use client";

import { useState, useTransition } from "react";

import { handle } from "@workspace/api/utils";
import { buttonVariants } from "@workspace/ui-web/button";

import { api } from "~/lib/api/client";

import { ReviewItem } from "./review-item";

import type { ReviewLabels } from "./review-item";
import type { ReviewDto } from "@workspace/api/lib/experiences";
import type { UiLabels } from "~/modules/common/components/ui-labels";

interface MoreReviewsProps {
  readonly slug: string;
  /** Reviews already on the page (rendered by the server). */
  readonly shown: number;
  readonly total: number;
  readonly pageSize: number;
  readonly ui: UiLabels;
  readonly labels: ReviewLabels & { readonly more: string };
}

/** Loads the next pages of reviews on demand. The first page is server-rendered. */
export const MoreReviews = ({
  slug,
  shown,
  total,
  pageSize,
  ui,
  labels,
}: MoreReviewsProps) => {
  const [extra, setExtra] = useState<ReviewDto[]>([]);
  /* The next page is tracked on its own: reviews can be hidden after the page rendered. */
  const [nextPage, setNextPage] = useState(Math.floor(shown / pageSize) + 1);
  const [liveTotal, setLiveTotal] = useState(total);
  const [isDone, setIsDone] = useState(false);
  const [isPending, startTransition] = useTransition();
  const hasMore = !isDone && shown + extra.length < liveTotal;

  const loadMore = () =>
    startTransition(async () => {
      const result = await handle(api.experiences[":slug"].reviews.$get)({
        param: { slug },
        query: { page: String(nextPage), pageSize: String(pageSize) },
      });

      setLiveTotal(result.total);
      setNextPage(nextPage + 1);
      /* An empty page is the end, whatever the old total said. */
      setIsDone(result.items.length === 0);
      setExtra((current) => [
        ...current,
        ...result.items.filter(
          (item) => !current.some((known) => known.id === item.id),
        ),
      ]);
    });

  return (
    <>
      {extra.map((review) => (
        <li key={review.id}>
          <ReviewItem review={review} ui={ui} labels={labels} />
        </li>
      ))}
      {hasMore && (
        <li className="sm:col-span-2">
          <button
            type="button"
            onClick={loadMore}
            disabled={isPending}
            aria-busy={isPending}
            className={buttonVariants({
              variant: "outline",
              className: "h-11 rounded-lg",
            })}
          >
            {isPending ? ui.loading : labels.more}
          </button>
        </li>
      )}
    </>
  );
};
