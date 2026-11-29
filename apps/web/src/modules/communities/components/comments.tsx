"use client";

import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { COMMENT_MAX } from "@workspace/api/lib/communities";
import { useTranslation } from "@workspace/i18n";
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui-web/avatar";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import { Label } from "@workspace/ui-web/label";
import { Spinner } from "@workspace/ui-web/spinner";
import { Textarea } from "@workspace/ui-web/textarea";

import { communityMutations, commentsQuery } from "../lib/api";
import { relativeTime } from "../lib/format";
import { useSignIn } from "../lib/use-sign-in";

import type { CommentDto } from "@workspace/api/lib/communities";

interface CommentsProps {
  readonly postId: string;
  readonly isMember: boolean;
  readonly locale: string;
}

const CommentItem = ({
  comment,
  locale,
  onRemove,
  removing,
}: {
  readonly comment: CommentDto;
  readonly locale: string;
  readonly onRemove: () => void;
  readonly removing: boolean;
}) => {
  const { t } = useTranslation("communities");
  const name = comment.author.name || t("about.guest");

  return (
    <li className="flex gap-3">
      <Avatar className="size-8 shrink-0">
        <AvatarImage src={comment.author.image ?? undefined} alt="" />
        <AvatarFallback className="bg-accent text-accent-foreground type-caption">
          {Array.from(name)[0]?.toUpperCase()}
        </AvatarFallback>
      </Avatar>
      <div className="bg-muted/60 min-w-0 flex-1 rounded-xl px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <p className="type-small text-foreground truncate font-medium">
            {name}
            <span className="text-muted-foreground type-caption ms-2 font-normal">
              {relativeTime(comment.createdAt, locale)}
            </span>
          </p>
          {comment.canRemove && (
            <button
              type="button"
              onClick={onRemove}
              disabled={removing}
              aria-label={t(
                comment.isMine ? "comments.delete" : "comments.remove",
              )}
              className="text-muted-foreground hover:text-destructive -me-2 grid size-9 shrink-0 place-items-center rounded-full"
            >
              <Icons.Trash aria-hidden className="size-4" />
            </button>
          )}
        </div>
        <p
          dir="auto"
          className="type-body text-foreground text-start break-words whitespace-pre-line"
        >
          {comment.body}
        </p>
      </div>
    </li>
  );
};

/** One level of replies, loaded when the section opens. Members can write; everyone can read. */
export const Comments = ({ postId, isMember, locale }: CommentsProps) => {
  const { t } = useTranslation("communities");
  const router = useRouter();
  const { requireSignIn, isSignedIn } = useSignIn();
  const [body, setBody] = useState("");

  const query = useInfiniteQuery(commentsQuery(postId));
  const comments = query.data?.pages.flatMap((page) => page.items) ?? [];

  const refresh = async () => {
    await query.refetch();
    router.refresh();
  };

  const add = useMutation({
    ...communityMutations.addComment,
    onSuccess: async () => {
      setBody("");
      await refresh();
    },
  });
  const remove = useMutation({
    ...communityMutations.deleteComment,
    onSuccess: refresh,
  });

  return (
    <section
      aria-label={t("comments.title")}
      className="flex flex-col gap-4 border-t pt-4"
    >
      {query.isPending && (
        <p
          role="status"
          className="type-small text-muted-foreground flex items-center gap-2"
        >
          <Spinner className="size-4" />
          {t("comments.loading")}
        </p>
      )}
      {query.isError && (
        <div className="type-small flex items-center gap-3">
          <p className="text-destructive">{t("comments.failed")}</p>
          <Button variant="outline" size="sm" onClick={() => query.refetch()}>
            {t("comments.retry")}
          </Button>
        </div>
      )}
      {query.isSuccess && comments.length === 0 && (
        <p className="type-small text-muted-foreground">
          {t("comments.empty")}
        </p>
      )}
      {comments.length > 0 && (
        <ul className="flex flex-col gap-3">
          {comments.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              locale={locale}
              removing={remove.isPending}
              onRemove={() => remove.mutate(comment.id)}
            />
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <Button
          variant="ghost"
          className="h-11 self-start rounded-full"
          disabled={query.isFetchingNextPage}
          onClick={() => query.fetchNextPage()}
        >
          {t("comments.more")}
        </Button>
      )}

      {isMember ? (
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (body.trim()) add.mutate({ postId, body });
          }}
        >
          <Label htmlFor={`comment-${postId}`} className="sr-only">
            {t("comments.label")}
          </Label>
          <Textarea
            id={`comment-${postId}`}
            dir="auto"
            rows={1}
            value={body}
            maxLength={COMMENT_MAX}
            placeholder={t("comments.placeholder")}
            onChange={(event) => setBody(event.target.value)}
            className="min-h-11 flex-1 text-base"
          />
          <Button
            type="submit"
            className="h-11 rounded-full px-5"
            disabled={add.isPending || !body.trim()}
          >
            {add.isPending && <Spinner className="size-4" />}
            {t("comments.submit")}
          </Button>
        </form>
      ) : (
        <p className="type-small text-muted-foreground">
          {isSignedIn ? (
            t("comments.joinFirst")
          ) : (
            <button
              type="button"
              className="text-primary font-medium underline-offset-4 hover:underline"
              onClick={() => requireSignIn()}
            >
              {t("comments.signIn")}
            </button>
          )}
        </p>
      )}
    </section>
  );
};
