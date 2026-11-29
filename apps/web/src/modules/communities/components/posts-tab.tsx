import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { EmptyState } from "~/modules/common/components/empty-state";
import { TurboLink } from "~/modules/common/turbo-link";

import { Composer } from "./composer";
import { PostCard } from "./post-card";

import type { CommunityDetailDto } from "@workspace/api/lib/communities";
import type { TFunction } from "@workspace/i18n";

interface PostsTabProps {
  readonly detail: CommunityDetailDto;
  readonly locale: string;
  readonly t: TFunction<"communities">;
  /** `/communities/slug` in the reader's language. */
  readonly basePath: string;
  readonly cursor?: string;
}

/** Composer, pinned posts, then the feed with plain "older posts" links (no client paging). */
export const PostsTab = ({
  detail,
  locale,
  t,
  basePath,
  cursor,
}: PostsTabProps) => {
  const { viewer, pinned, posts, community } = detail;
  const isEmpty = pinned.length === 0 && posts.items.length === 0;
  const linkClass = buttonVariants({
    variant: "outline",
    className: "h-11 rounded-full px-5",
  });

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <Composer
        slug={community.slug}
        isMember={viewer.isMember}
        locale={locale}
      />

      {isEmpty ? (
        <EmptyState
          headingLevel="h2"
          icon={<Icons.MessageCircle aria-hidden className="size-8" />}
          title={t("posts.empty.title")}
          description={
            viewer.isMember ? t("posts.empty.body") : t("posts.empty.bodyGuest")
          }
          action={
            cursor ? (
              <TurboLink href={basePath} className={linkClass}>
                {t("posts.newest")}
              </TurboLink>
            ) : undefined
          }
        />
      ) : (
        <ul className="flex flex-col gap-4">
          {[...pinned, ...posts.items].map((post) => (
            <li key={post.id}>
              <PostCard post={post} viewer={viewer} locale={locale} t={t} />
            </li>
          ))}
        </ul>
      )}

      {(cursor || posts.nextCursor) && (
        <nav className="flex flex-wrap items-center justify-between gap-3">
          {cursor ? (
            <TurboLink href={basePath} className={linkClass}>
              {t("posts.newest")}
            </TurboLink>
          ) : (
            <span />
          )}
          {posts.nextCursor && (
            <TurboLink
              href={`${basePath}?cursor=${encodeURIComponent(posts.nextCursor)}`}
              rel="next"
              className={linkClass}
            >
              {t("posts.older")}
              <Icons.ChevronRight
                aria-hidden
                className="size-4 rtl:rotate-180"
              />
            </TurboLink>
          )}
        </nav>
      )}
    </div>
  );
};
