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
  const [isPending, startTransition] = useTransition();
  const hasMore = shown + extra.length < total;

  const loadMore = () =>
    startTransition(async () => {
      const page = Math.floor((shown + extra.length) / pageSize) + 1;
      const result = await handle(api.experiences[":slug"].reviews.$get)({
        param: { slug },
        query: { page: String(page), pageSize: String(pageSize) },
      });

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
