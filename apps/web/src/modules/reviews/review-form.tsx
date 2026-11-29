"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  REVIEW_COMMENT_MAX,
  REVIEW_COMMENT_MIN,
} from "@workspace/api/lib/reviews";
import { formatNumber, useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Label } from "@workspace/ui-web/label";
import { Spinner } from "@workspace/ui-web/spinner";
import { Textarea } from "@workspace/ui-web/textarea";
import { toast } from "@workspace/ui-web/toast";

import { reviewMutations } from "./lib/api";
import { StarInput } from "./star-input";

type ReviewFormProps =
  | {
      readonly mode: "create";
      readonly bookingId: string;
      readonly title: string;
    }
  | {
      readonly mode: "edit";
      readonly reviewId: string;
      readonly rating: number;
      readonly comment: string;
      readonly onDone: () => void;
    };

/** Write a review (once per booking) or edit it inside the short edit window. */
export const ReviewForm = (props: ReviewFormProps) => {
  const { t, i18n } = useTranslation("reviews");
  const router = useRouter();
  const [rating, setRating] = useState(
    props.mode === "edit" ? props.rating : 0,
  );
  const [comment, setComment] = useState(
    props.mode === "edit" ? props.comment : "",
  );
  const [showRatingError, setShowRatingError] = useState(false);

  const create = useMutation({
    ...reviewMutations.create,
    onSuccess: () => {
      toast.add({ type: "success", title: t("form.posted") });
      router.refresh();
    },
  });
  const edit = useMutation({
    ...reviewMutations.edit,
    onSuccess: () => {
      toast.add({ type: "success", title: t("form.updated") });
      if (props.mode === "edit") props.onDone();
      router.refresh();
    },
  });

  const isPending = create.isPending || edit.isPending;
  const trimmed = comment.trim();
  const isLongEnough = Array.from(trimmed).length >= REVIEW_COMMENT_MIN;
  const number = (value: number) =>
    formatNumber(value, { locale: i18n.language });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (rating < 1) {
      setShowRatingError(true);
      return;
    }

    if (props.mode === "create") {
      create.mutate({ bookingId: props.bookingId, rating, comment: trimmed });
    } else {
      edit.mutate({ id: props.reviewId, rating, comment: trimmed });
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      {props.mode === "create" && (
        <div className="flex flex-col gap-1">
          <h3 className="type-title text-foreground">
            <bdi>{t("form.title", { title: props.title })}</bdi>
          </h3>
          <p className="type-small text-muted-foreground">
            {t("form.description")}
          </p>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <StarInput
          name={`rating-${props.mode}`}
          value={rating}
          onChange={(value) => {
            setRating(value);
            setShowRatingError(false);
          }}
        />
        {showRatingError && (
          <p role="alert" className="type-small text-destructive">
            {t("form.ratingRequired")}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={`review-comment-${props.mode}`}>
          {t("form.comment")}
        </Label>
        <Textarea
          id={`review-comment-${props.mode}`}
          value={comment}
          rows={5}
          maxLength={REVIEW_COMMENT_MAX}
          placeholder={t("form.placeholder")}
          onChange={(event) => setComment(event.target.value)}
          aria-describedby={`review-hint-${props.mode}`}
        />
        <p
          id={`review-hint-${props.mode}`}
          className="type-caption text-muted-foreground flex justify-between gap-3"
        >
          <span>
            {t("form.hint", {
              min: number(REVIEW_COMMENT_MIN),
              max: number(REVIEW_COMMENT_MAX),
            })}
          </span>
          <span className="type-numeric" dir="ltr">
            {t("form.counter", {
              count: number(Array.from(comment).length),
              max: number(REVIEW_COMMENT_MAX),
            })}
          </span>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          className="min-h-11 rounded-full px-6"
          disabled={isPending || !isLongEnough}
        >
          {isPending ? (
            <Spinner className="size-4" />
          ) : props.mode === "create" ? (
            t("form.submit")
          ) : (
            t("form.save")
          )}
        </Button>
        {props.mode === "edit" && (
          <Button
            type="button"
            variant="ghost"
            className="min-h-11"
            onClick={props.onDone}
          >
            {t("form.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
};
