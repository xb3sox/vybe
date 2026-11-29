import { formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import { ImagePlaceholder } from "~/modules/common/components/image-placeholder";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { relativeTime } from "../lib/format";

import type { CommunityCardDto } from "@workspace/api/lib/communities";
import type { TFunction } from "@workspace/i18n";
import type { PlaceholderTone } from "~/modules/common/components/image-placeholder";

interface CommunityCoverProps {
  readonly seed: string;
  readonly icon: string;
  readonly label?: string;
  readonly className?: string;
  readonly tone?: PlaceholderTone;
}

/** Communities have no photo yet: the designed placeholder carries the community's own icon. */
export const CommunityCover = ({
  seed,
  icon,
  label,
  className,
  tone,
}: CommunityCoverProps) => (
  <ImagePlaceholder seed={seed} tone={tone} label={label} className={className}>
    <span
      aria-hidden
      className="text-5xl leading-none drop-shadow-sm sm:text-6xl"
    >
      {icon}
    </span>
  </ImagePlaceholder>
);

interface CommunityCardProps {
  readonly community: CommunityCardDto;
  readonly locale: string;
  readonly t: TFunction<"communities">;
  readonly className?: string;
  /** `h2` where the card is a direct child of the page (no section heading above it). */
  readonly headingLevel?: "h2" | "h3";
}

/** One community: cover, name, one line about it, and the numbers that show it is alive. */
export const CommunityCard = ({
  community,
  locale,
  t,
  className,
  headingLevel: Heading = "h3",
}: CommunityCardProps) => (
  <article className={cn("group relative min-w-0", className)}>
    <TurboLink
      href={localePath(locale, `/communities/${community.slug}`)}
      className="flex flex-col gap-3 rounded-xl outline-offset-4"
    >
      <div className="relative overflow-hidden rounded-xl">
        <CommunityCover
          seed={community.slug}
          icon={community.icon}
          className="ease-out-soft aspect-16/9 w-full transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        />
        {community.cityLabel && (
          <span className="bg-card text-card-foreground type-caption absolute start-3 top-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium shadow-sm">
            <Icons.MapPin aria-hidden className="size-3" />
            {community.cityLabel}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Heading className="type-title text-foreground line-clamp-1">
          {community.name}
        </Heading>
        <p className="type-small text-muted-foreground line-clamp-2 text-pretty">
          {community.description}
        </p>
        <p className="type-caption text-muted-foreground mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span
            className="type-numeric inline-flex items-center gap-1.5"
            aria-label={t("card.members", {
              count: formatNumber(community.memberCount, { locale }),
            })}
          >
            <Icons.UsersRound aria-hidden className="size-4" />
            {formatNumber(community.memberCount, { locale })}
          </span>
          <span>
            {community.lastActivityAt
              ? t("card.active", {
                  when: relativeTime(community.lastActivityAt, locale),
                })
              : t("card.quiet")}
          </span>
        </p>
      </div>
    </TurboLink>
  </article>
);
