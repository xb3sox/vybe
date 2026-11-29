import Image from "next/image";

import { MAX_SEARCH_GUESTS } from "@workspace/api/lib/experiences";
import { formatNumber } from "@workspace/i18n";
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
import { toLocalDay } from "~/modules/experiences/lib/dates";
import {
  getExperienceImageUrl,
  localePath,
} from "~/modules/experiences/lib/links";

import type {
  ExperienceCardDto,
  FacetsDto,
} from "@workspace/api/lib/experiences";
import type { TFunction } from "@workspace/i18n";
import type { UiLabels } from "~/modules/common/components/ui-labels";

interface HeroProps {
  readonly t: TFunction<"home">;
  readonly ui: UiLabels;
  readonly cities: FacetsDto["cities"];
  /** Two real listings shown beside the headline on wide screens. */
  readonly featured: ExperienceCardDto[];
}

const GUEST_OPTIONS = Array.from(
  { length: Math.min(8, MAX_SEARCH_GUESTS) },
  (_, index) => index + 1,
);

/** Headline and the where / when / guests search. Rendered on the server. */
export const Hero = ({ t, ui, cities, featured }: HeroProps) => (
  <section className="border-border/70 border-b">
    <div className="mx-auto grid w-full max-w-[1280px] grid-cols-1 items-center gap-x-12 gap-y-10 px-4 py-10 sm:px-6 md:py-16 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:px-8 lg:py-20">
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-col gap-4">
          <h1 className="type-display text-foreground text-balance">
            {t("hero.title")}
          </h1>
          <p className="type-lead text-muted-foreground measure text-pretty">
            {t("hero.subtitle")}
          </p>
        </div>

        <HeroSearch t={t} ui={ui} cities={cities} />

        <p className="type-small text-muted-foreground">{t("hero.helper")}</p>
      </div>

      {featured.length > 0 && (
        <div className="hidden lg:block">
          <ul
            aria-label={t("hero.featured")}
            className="grid grid-cols-2 gap-5"
          >
            {featured.slice(0, 2).map((experience, index) => (
              <li key={experience.id} className={index === 1 ? "mt-12" : ""}>
                <FeaturedTile
                  experience={experience}
                  ui={ui}
                  priority={index === 0}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  </section>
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
    className="bg-card grid grid-cols-1 gap-3 rounded-xl border p-3 sm:grid-cols-3 sm:p-4"
  >
    <div className="flex flex-col gap-1.5">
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
        className: "h-12 rounded-lg text-base sm:col-span-3",
      })}
    >
      <Icons.Search aria-hidden className="size-4" />
      {t("search.submit")}
    </button>
  </GetForm>
);

const FeaturedTile = ({
  experience,
  ui,
  priority,
}: {
  readonly experience: ExperienceCardDto;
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
      <PriceTag
        ui={ui}
        halalas={experience.priceHalalas}
        currency={experience.currency}
      />
    </div>
  </TurboLink>
);
