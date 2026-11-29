"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { formatNumber, useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";
import { toast } from "@workspace/ui-web/toast";

import { communityMutations } from "../lib/api";
import { useSignIn } from "../lib/use-sign-in";

interface LikeButtonProps {
  readonly postId: string;
  readonly liked: boolean;
  readonly count: number;
  readonly isMember: boolean;
  readonly locale: string;
}

/** Optimistic like: flips at once, settles on the number the server counted, rolls back on error. */
export const LikeButton = ({
  postId,
  liked,
  count,
  isMember,
  locale,
}: LikeButtonProps) => {
  const { t } = useTranslation("communities");
  const { requireSignIn } = useSignIn();
  const [state, setState] = useState({ liked, count });

  const toggle = useMutation({
    ...communityMutations.setLiked,
    onMutate: ({ liked: next }) => {
      const previous = state;
      setState((current) => ({
        liked: next,
        count: Math.max(0, current.count + (next ? 1 : -1)),
      }));

      return { previous };
    },
    onSuccess: (result) =>
      setState({ liked: result.liked, count: result.likeCount }),
    onError: (_error, _input, context) => {
      if (context) setState(context.previous);
    },
  });

  const handleClick = () => {
    if (!requireSignIn()) return;
    if (!isMember) {
      toast.add({ type: "error", title: t("error.notMember") });
      return;
    }

    toggle.mutate({ postId, liked: !state.liked });
  };

  const shown = formatNumber(state.count, { locale });

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={state.liked}
      aria-label={t(state.liked ? "posts.unlike" : "posts.like", {
        count: shown,
      })}
      className={cn(
        "type-small type-numeric hover:bg-accent inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 font-medium transition-colors duration-150",
        state.liked ? "text-primary" : "text-muted-foreground",
      )}
    >
      <Icons.Heart
        aria-hidden
        className={cn("size-5", state.liked && "fill-current")}
      />
      {shown}
    </button>
  );
};
