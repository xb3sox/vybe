"use client";

import { useState } from "react";

import { formatNumber, useTranslation } from "@workspace/i18n";
import { ReportTargetType } from "@workspace/shared/constants";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import { ReportButton } from "~/modules/profile/report/report-button";

import { Comments } from "./comments";
import { LikeButton } from "./like-button";
import { PostMenu } from "./post-menu";

interface PostFooterProps {
  readonly postId: string;
  readonly body: string;
  readonly likeCount: number;
  readonly likedByMe: boolean;
  readonly commentCount: number;
  readonly pinned: boolean;
  readonly isMine: boolean;
  readonly isMember: boolean;
  readonly isOwner: boolean;
  readonly locale: string;
}

/**
 * The interactive part of a post: like, comments (opens a section), report, and the
 * author / owner menu. The post text itself stays server-rendered above it.
 */
export const PostFooter = ({
  postId,
  body,
  likeCount,
  likedByMe,
  commentCount,
  pinned,
  isMine,
  isMember,
  isOwner,
  locale,
}: PostFooterProps) => {
  const { t } = useTranslation("communities");
  const [open, setOpen] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <div className="-mx-2 flex flex-wrap items-center gap-1">
        <LikeButton
          postId={postId}
          liked={likedByMe}
          count={likeCount}
          isMember={isMember}
          locale={locale}
        />
        <button
          type="button"
          aria-expanded={open}
          aria-label={t(open ? "posts.hideComments" : "posts.comments", {
            count: formatNumber(commentCount, { locale }),
          })}
          onClick={() => setOpen((current) => !current)}
          className={cn(
            "type-small type-numeric hover:bg-accent inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 font-medium transition-colors duration-150",
            open ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <Icons.MessageCircle aria-hidden className="size-5" />
          {formatNumber(commentCount, { locale })}
        </button>
        <span className="ms-auto flex items-center">
          {!isMine && (
            <ReportButton
              targetType={ReportTargetType.POST}
              targetId={postId}
              iconOnly
              className="size-11 border-0"
            />
          )}
          <PostMenu
            postId={postId}
            body={body}
            isMine={isMine}
            isOwner={isOwner}
            pinned={pinned}
          />
        </span>
      </div>
      {open && <Comments postId={postId} isMember={isMember} locale={locale} />}
    </div>
  );
};
