import Image from "next/image";

import { AudienceTag } from "@workspace/shared/constants";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { ExperienceCard } from "~/modules/common/components/experience-card";
import { TurboLink } from "~/modules/common/turbo-link";

import { getExperienceImageUrl, localePath } from "../lib/links";

import type { ExperienceCardDto } from "@workspace/api/lib/experiences";
import type { TFunction } from "@workspace/i18n";
import type { UiLabels } from "~/modules/common/components/ui-labels";

/** The one audience label worth a badge on a card: it changes who can book. */
const BADGE_AUDIENCES = [
  AudienceTag.WOMEN_ONLY,
  AudienceTag.MEN_ONLY,
  AudienceTag.FAMILIES,
] as const;

export const getAudienceBadge = (audience: string[]) =>
  BADGE_AUDIENCES.find((tag) => audience.includes(tag));

interface ExperienceItemProps {
  readonly experience: ExperienceCardDto;
  readonly ui: UiLabels;
  readonly t: TFunction<"experiences">;
  readonly headingLevel?: "h2" | "h3" | "h4";
  /** Load the photo eagerly (first row of a page). */
  readonly priority?: boolean;
  /** `sizes` for the photo; defaults to the 1/2/3/4-column grid. */
  readonly sizes?: string;
  readonly className?: string;
}

/** A listing from the API, drawn with the shared `ExperienceCard`. */
export const ExperienceItem = ({
  experience,
  ui,
  t,
  headingLevel,
  priority,
  sizes = "(min-width: 1280px) 296px, (min-width: 1024px) 30vw, (min-width: 640px) 46vw, 92vw",
  className,
}: ExperienceItemProps) => {
  const badge = getAudienceBadge(experience.audience);

  return (
    <ExperienceCard
      ui={ui}
      className={className}
      href={localePath(
        ui.locale,
        pathsConfig.experiences.experience(experience.slug),
      )}
      title={experience.title}
      city={experience.cityLabel}
      priceHalalas={experience.priceHalalas}
      currency={experience.currency}
      rating={experience.ratingAverage}
      reviewCount={experience.reviewCount}
      seed={experience.slug}
      headingLevel={headingLevel}
      badge={badge ? t(`audience.${badge}`) : undefined}
      image={
        experience.image ? (
          <Image
            src={getExperienceImageUrl(experience.image)}
            alt=""
            fill
            sizes={sizes}
            priority={priority}
            className="object-cover"
          />
        ) : undefined
      }
      action={
        <SaveLink
          locale={ui.locale}
          label={t("card.save", { title: experience.title })}
        />
      }
    />
  );
};

/**
 * Wishlist heart. Saving is the Wishlist feature's job; until it lands this
 * takes the guest to their wishlist (which asks them to sign in first).
 */
export const SaveLink = ({
  locale,
  label,
  className,
}: {
  readonly locale: string;
  readonly label: string;
  readonly className?: string;
}) => (
  <TurboLink
    href={localePath(locale, pathsConfig.wishlist)}
    aria-label={label}
    rel="nofollow"
    className={cn(
      "bg-card/90 text-foreground hover:text-primary grid size-11 place-items-center rounded-full shadow-sm backdrop-blur-sm transition-colors duration-150",
      className,
    )}
  >
    <Icons.Heart aria-hidden className="size-5" />
  </TurboLink>
);
