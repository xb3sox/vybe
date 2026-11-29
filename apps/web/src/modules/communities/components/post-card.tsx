import { formatMoney } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui-web/avatar";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { ImagePlaceholder } from "~/modules/common/components/image-placeholder";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { relativeTime } from "../lib/format";
import { PostFooter } from "./post-footer";

import type { PostDto, ViewerDto } from "@workspace/api/lib/communities";
import type { TFunction } from "@workspace/i18n";

interface PostCardProps {
  readonly post: PostDto;
  readonly viewer: ViewerDto;
  readonly locale: string;
  readonly t: TFunction<"communities">;
}

const SharedExperience = ({
  post,
  locale,
  t,
}: Pick<PostCardProps, "post" | "locale" | "t">) => {
  const experience = post.experience;
  if (!experience) return null;

  return (
    <TurboLink
      href={localePath(
        locale,
        pathsConfig.experiences.experience(experience.slug),
      )}
      aria-label={`${t("posts.sharedExperience")}: ${experience.title}`}
      className="hover:bg-accent/50 flex items-center gap-3 rounded-xl border p-2 transition-colors duration-150"
    >
      <ImagePlaceholder
        seed={experience.id}
        className="size-16 shrink-0 rounded-lg"
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="type-caption text-muted-foreground">
          {t("posts.sharedExperience")}
        </span>
        <span className="type-small text-foreground line-clamp-1 font-medium">
          {experience.title}
        </span>
        <span className="type-caption text-muted-foreground type-numeric line-clamp-1">
          {experience.cityLabel} ·{" "}
          {formatMoney(experience.priceHalalas, {
            locale,
            currency: experience.currency,
          })}
        </span>
      </span>
    </TurboLink>
  );
};

/** One post. The words are server-rendered (crawlable); only the buttons are interactive. */
export const PostCard = ({ post, viewer, locale, t }: PostCardProps) => {
  const name = post.author.name || t("about.guest");

  return (
    <article
      id={`post-${post.id}`}
      className={cn(
        "bg-card flex scroll-mt-24 flex-col gap-3 rounded-xl border p-4",
        post.pinned && "border-primary/40",
      )}
    >
      <header className="flex items-center gap-3">
        <Avatar className="size-10 shrink-0">
          <AvatarImage src={post.author.image ?? undefined} alt="" />
          <AvatarFallback className="bg-accent text-accent-foreground font-heading">
            {Array.from(name)[0]?.toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-col">
          <TurboLink
            href={localePath(locale, pathsConfig.profile(post.author.id))}
            className="type-small text-foreground truncate font-medium hover:underline"
          >
            {name}
          </TurboLink>
          <p className="type-caption text-muted-foreground flex flex-wrap items-center gap-x-2">
            <time dateTime={post.createdAt}>
              {relativeTime(post.createdAt, locale)}
            </time>
            {post.editedAt && <span>· {t("posts.edited")}</span>}
          </p>
        </div>
        {post.pinned && (
          <span className="bg-accent text-accent-foreground type-caption ms-auto inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 font-medium">
            <Icons.Star aria-hidden className="size-3 fill-current" />
            {t("posts.pinned")}
          </span>
        )}
      </header>

      <p
        dir="auto"
        className="type-body text-foreground text-start break-words whitespace-pre-line"
      >
        {post.body}
      </p>

      <SharedExperience post={post} locale={locale} t={t} />

      <PostFooter
        postId={post.id}
        body={post.body}
        likeCount={post.likeCount}
        likedByMe={post.likedByMe}
        commentCount={post.commentCount}
        pinned={post.pinned}
        isMine={post.isMine}
        isMember={viewer.isMember}
        isOwner={viewer.isOwner}
        locale={locale}
      />
    </article>
  );
};
