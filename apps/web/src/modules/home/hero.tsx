import Image from "next/image";

import { MAX_SEARCH_GUESTS } from "@workspace/api/lib/experiences";
import { formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { ImagePlaceholder } from "~/modules/common/components/image-placeholder";
import { PriceTag } from "~/modules/common/components/price-tag";
import { TurboLink } from "~/modules/common/turbo-link";
import {
  controlClass,
  FieldLabel,
  NativeSelect,
} from "~/modules/experiences/components/fields";
import { GetForm } from "~/modules/experiences/components/get-form";
import { VerifiedHostBadge } from "~/modules/experiences/components/verified-host-badge";
import { toLocalDay } from "~/modules/experiences/lib/dates";
import {
  getExperienceImageUrl,
  localePath,
} from "~/modules/experiences/lib/links";
import { StepGlyph } from "~/modules/pages/components/step-glyph";

import type {
  ExperienceCardDto,
  FacetsDto,
} from "@workspace/api/lib/experiences";
import type { TFunction } from "@workspace/i18n";
import type { UiLabels } from "~/modules/common/components/ui-labels";
import type { GlyphName } from "~/modules/pages/components/step-glyph";

interface HeroProps {
  readonly t: TFunction<"home">;
  /** Experiences copy for the listing tiles (verified-host badge). */
  readonly tx: TFunction<"experiences">;
  readonly ui: UiLabels;
  readonly cities: FacetsDto["cities"];
  /** Two real listings shown beside the headline on wide screens. */
  readonly featured: ExperienceCardDto[];
  /** One line under the search: how you pay. */
  readonly payments: string;
}

const FALLBACK_ART: readonly { glyph: GlyphName; tone: string }[] = [
  { glyph: "go", tone: "tone-henna" },
  { glyph: "discover", tone: "tone-sand" },
];

const GUEST_OPTIONS = Array.from(
  { length: Math.min(8, MAX_SEARCH_GUESTS) },
  (_, index) => index + 1,
);

/**
 * Headline and the where / when / guests search. Rendered on the server.
 * The art is the brand mark's bowl, so the hero holds up with zero photos; real
 * listing photos take over the tiles as soon as they exist.
 */
export const Hero = ({ t, tx, ui, cities, featured, payments }: HeroProps) => (
  <section className="border-border/70 relative isolate overflow-hidden border-b">
    <HeroBackdrop />
    <div className="mx-auto grid w-full max-w-[1280px] grid-cols-1 items-center gap-x-14 gap-y-10 px-4 pt-10 pb-12 sm:px-6 md:py-16 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:px-8 lg:py-24">
      <div className="flex min-w-0 flex-col gap-7">
        <div className="flex flex-col gap-4">
          <h1 className="type-display text-foreground text-balance">
            {t("hero.title")}
          </h1>
          <p className="type-lead text-muted-foreground measure text-pretty">
            {t("hero.subtitle")}
          </p>
        </div>

        <HeroSearch t={t} ui={ui} cities={cities} />

        <p className="type-small text-muted-foreground text-pretty">
          {t("hero.helper")} {payments}
        </p>
      </div>

      <div className="hidden lg:block">
        {featured.length > 0 ? (
          <ul
            aria-label={t("hero.featured")}
            className="grid grid-cols-2 gap-5"
          >
            {featured.slice(0, 2).map((experience, index) => (
              <li key={experience.id} className={index === 1 ? "mt-14" : ""}>
                <FeaturedTile
                  experience={experience}
                  tx={tx}
                  ui={ui}
                  priority={index === 0}
                />
              </li>
            ))}
          </ul>
        ) : (
          <div aria-hidden className="grid grid-cols-2 gap-5">
            {FALLBACK_ART.map(({ glyph, tone }, index) => (
              <div
                key={glyph}
                className={cn(
                  "text-accent-foreground relative isolate grid aspect-4/5 place-items-center overflow-hidden rounded-xl",
                  tone,
                  index === 1 && "mt-14",
                )}
              >
                <div className="pattern-majlis absolute inset-0 -z-10" />
                <StepGlyph name={glyph} className="size-28" />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  </section>
);

/** The bowl and the dot of the mark, very large and very quiet, behind the headline. */
const HeroBackdrop = () => (
  <div aria-hidden className="absolute inset-0 -z-10">
    <div className="from-secondary/70 to-background absolute inset-0 bg-linear-to-b" />
    <svg
      viewBox="0 0 400 400"
      fill="none"
      focusable="false"
      className="text-primary absolute -end-24 -top-28 size-72 opacity-[0.07] md:-end-24 md:-top-32 md:size-[30rem] lg:hidden dark:opacity-[0.1]"
    >
      <path
        d="M60 170c18 100 70 170 140 170s122-70 140-170"
        stroke="currentColor"
        strokeWidth="26"
        strokeLinecap="round"
      />
      <circle cx="200" cy="120" r="34" fill="currentColor" />
    </svg>
  </div>
);

const HeroSearch = ({
  t,
  ui,
  cities,
}: Pick<HeroProps, "t" | "ui" | "cities">) => (
  <GetForm
    role="search"
    aria-label={t("search.label")}
    action={localePath(ui.locale, pathsConfig.experiences.index)}
    className="bg-card grid grid-cols-2 gap-3 rounded-xl border p-3 sm:grid-cols-3 sm:p-4"
  >
    <div className="col-span-2 flex flex-col gap-1.5 sm:col-span-1">
      <FieldLabel htmlFor="hero-city">{t("search.where")}</FieldLabel>
      <NativeSelect id="hero-city" name="city" defaultValue="">
        <option value="">{t("search.anywhere")}</option>
        {cities.map((city) => (
          <option key={city.city} value={city.city}>
            {city.label}
          </option>
        ))}
      </NativeSelect>
    </div>
    <div className="flex flex-col gap-1.5">
      <FieldLabel htmlFor="hero-date">{t("search.when")}</FieldLabel>
      <input
        id="hero-date"
        name="date"
        type="date"
        min={toLocalDay(new Date())}
        className={controlClass}
      />
    </div>
    <div className="flex flex-col gap-1.5">
      <FieldLabel htmlFor="hero-guests">{t("search.guests")}</FieldLabel>
      <NativeSelect id="hero-guests" name="guests" defaultValue="">
        <option value="">{t("search.anyGuests")}</option>
        {GUEST_OPTIONS.map((count) => (
          <option key={count} value={count}>
            {formatNumber(count, { locale: ui.locale })}
          </option>
        ))}
      </NativeSelect>
    </div>
    <button
      type="submit"
      className={buttonVariants({
        size: "lg",
        className: "col-span-2 h-12 rounded-lg text-base sm:col-span-3",
      })}
    >
      <Icons.Search aria-hidden className="size-4" />
      {t("search.submit")}
    </button>
  </GetForm>
);

const FeaturedTile = ({
  experience,
  tx,
  ui,
  priority,
}: {
  readonly experience: ExperienceCardDto;
  readonly tx: TFunction<"experiences">;
  readonly ui: UiLabels;
  readonly priority: boolean;
}) => (
  <TurboLink
    href={localePath(
      ui.locale,
      pathsConfig.experiences.experience(experience.slug),
    )}
    className="group bg-card flex flex-col overflow-hidden rounded-xl border outline-offset-4"
  >
    <div className="bg-secondary relative aspect-4/5 overflow-hidden">
      <div className="ease-out-soft absolute inset-0 transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100">
        {experience.image ? (
          <Image
            src={getExperienceImageUrl(experience.image)}
            alt=""
            fill
            priority={priority}
            sizes="(min-width: 1280px) 250px, 20vw"
            className="object-cover"
          />
        ) : (
          <ImagePlaceholder seed={experience.slug} className="size-full" />
        )}
      </div>
    </div>
    <div className="flex flex-col gap-1 p-4">
      <p className="type-title text-foreground line-clamp-2 text-pretty">
        {experience.title}
      </p>
      <p className="type-small text-muted-foreground">{experience.cityLabel}</p>
      {experience.host.isVerified && <VerifiedHostBadge t={tx} />}
      <PriceTag
        ui={ui}
        halalas={experience.priceHalalas}
        currency={experience.currency}
      />
    </div>
  </TurboLink>
);
