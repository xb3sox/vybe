import { formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { SectionHeading } from "~/modules/common/components/headings";
import { ImagePlaceholder } from "~/modules/common/components/image-placeholder";
import { TurboLink } from "~/modules/common/turbo-link";
import { ExperienceRail } from "~/modules/experiences/components/experience-rail";
import { localePath } from "~/modules/experiences/lib/links";
import { toQueryString } from "~/modules/experiences/lib/search-params";

import type {
  ExperienceCardDto,
  FacetsDto,
} from "@workspace/api/lib/experiences";
import type { TFunction } from "@workspace/i18n";
import type { UiLabels } from "~/modules/common/components/ui-labels";
import type { SearchFilters } from "~/modules/experiences/lib/search-params";

export const searchHref = (locale: string, filters: Partial<SearchFilters>) =>
  `${localePath(locale, pathsConfig.experiences.index)}${toQueryString(filters)}`;

const SeeAll = ({ href, label }: { href: string; label: string }) => (
  <TurboLink
    href={href}
    className={buttonVariants({
      variant: "ghost",
      size: "sm",
      className: "rounded-full",
    })}
  >
    {label}
    <Icons.ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
  </TurboLink>
);

interface RailSectionProps {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly href: string;
  readonly seeAll: string;
  readonly experiences: ExperienceCardDto[];
  readonly ui: UiLabels;
  readonly t: TFunction<"experiences">;
  readonly priority?: boolean;
}

/** A titled row of listings. Renders nothing when there is nothing to show. */
export const RailSection = ({
  id,
  title,
  description,
  href,
  seeAll,
  experiences,
  ui,
  t,
  priority,
}: RailSectionProps) => {
  if (experiences.length === 0) return null;

  return (
    <section aria-labelledby={id} className="flex flex-col gap-6">
      <SectionHeading
        headingId={id}
        title={title}
        description={description}
        action={<SeeAll href={href} label={seeAll} />}
      />
      <ExperienceRail
        experiences={experiences}
        ui={ui}
        t={t}
        labelledBy={id}
        priority={priority}
      />
    </section>
  );
};

/** Category pills. Only categories that have listings are shown. */
export const CategoryRail = ({
  title,
  categories,
  locale,
  t,
}: {
  readonly title: string;
  readonly categories: FacetsDto["categories"];
  readonly locale: string;
  readonly t: TFunction<"experiences">;
}) => {
  if (categories.length === 0) return null;

  return (
    <section aria-labelledby="home-categories" className="flex flex-col gap-5">
      <SectionHeading headingId="home-categories" title={title} />
      <ul
        aria-labelledby="home-categories"
        className="-mx-4 flex [scrollbar-width:none] gap-2.5 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {categories.map(({ category }) => (
          <li key={category} className="shrink-0">
            <TurboLink
              href={searchHref(locale, { category })}
              className="bg-card text-foreground hover:bg-accent hover:text-accent-foreground type-body flex h-11 items-center rounded-full border px-5 font-medium whitespace-nowrap transition-colors duration-150"
            >
              {t(`categories.${category}`)}
            </TurboLink>
          </li>
        ))}
      </ul>
    </section>
  );
};

const MAX_CITIES = 6;

/** City tiles with an honest listing count. */
export const CityRail = ({
  t,
  cities,
  locale,
}: {
  readonly t: TFunction<"home">;
  readonly cities: FacetsDto["cities"];
  readonly locale: string;
}) => {
  if (cities.length === 0) return null;

  return (
    <section aria-labelledby="home-cities" className="flex flex-col gap-6">
      <SectionHeading
        headingId="home-cities"
        title={t("cities.title")}
        description={t("cities.description")}
      />
      <ul
        aria-labelledby="home-cities"
        className="-mx-4 flex snap-x snap-mandatory scroll-px-4 [scrollbar-width:none] gap-4 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-6 lg:gap-5 lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {cities.slice(0, MAX_CITIES).map((city) => (
          <li
            key={city.city}
            className="w-40 shrink-0 snap-start lg:w-auto lg:shrink"
          >
            <TurboLink
              href={searchHref(locale, { city: city.city })}
              className="group flex flex-col gap-3 rounded-xl outline-offset-4"
            >
              <div className="bg-secondary relative aspect-4/5 overflow-hidden rounded-xl">
                <ImagePlaceholder
                  seed={city.city}
                  className="ease-out-soft size-full transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                />
              </div>
              <div className="flex flex-col gap-0.5">
                <h3 className="type-title text-foreground">{city.label}</h3>
                <p className="type-small type-numeric text-muted-foreground">
                  {t("cities.count", {
                    count: formatNumber(city.count, { locale }),
                  })}
                </p>
              </div>
            </TurboLink>
          </li>
        ))}
      </ul>
    </section>
  );
};

/** Invitation to host, on the one tinted surface of the page. */
export const HostBand = ({
  t,
  locale,
}: {
  readonly t: TFunction<"home">;
  readonly locale: string;
}) => (
  <section
    aria-labelledby="home-host"
    className="bg-accent text-accent-foreground relative isolate overflow-hidden rounded-xl"
  >
    <div aria-hidden className="pattern-majlis absolute inset-0 -z-10" />
    <div className="flex flex-col items-start gap-6 p-6 sm:p-10 lg:flex-row lg:items-center lg:justify-between lg:p-14">
      <div className="flex flex-col gap-3">
        <h2 id="home-host" className="type-h2 max-w-[22ch] text-balance">
          {t("host.title")}
        </h2>
        <p className="type-lead measure text-pretty">{t("host.body")}</p>
      </div>
      <TurboLink
        href={localePath(locale, pathsConfig.marketing.becomeAHost)}
        className={buttonVariants({
          size: "lg",
          className: "h-12 shrink-0 rounded-lg px-7",
        })}
      >
        {t("host.cta")}
        <Icons.ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
      </TurboLink>
    </div>
  </section>
);

const TRUST_ITEMS = [
  { key: "reviews", icon: Icons.Star },
  { key: "checked", icon: Icons.BadgeCheck },
  { key: "price", icon: Icons.Wallet },
  { key: "groups", icon: Icons.UsersRound },
] as const;

/** Four claims the product keeps today. Nothing here is a number we cannot back. */
export const TrustBand = ({
  t,
  locale,
  className,
}: {
  readonly t: TFunction<"home">;
  readonly locale: string;
  readonly className?: string;
}) => (
  <section
    aria-labelledby="home-trust"
    className={cn("flex flex-col gap-8", className)}
  >
    <SectionHeading
      headingId="home-trust"
      title={t("trust.title")}
      action={
        <SeeAll
          href={localePath(locale, pathsConfig.marketing.trust)}
          label={t("trust.link")}
        />
      }
    />
    <ul className="grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
      {TRUST_ITEMS.map(({ key, icon: Icon }) => (
        <li key={key} className="flex flex-col gap-3">
          <span className="bg-secondary text-foreground grid size-11 place-items-center rounded-full">
            <Icon aria-hidden className="size-5" />
          </span>
          <div className="flex flex-col gap-1">
            <h3 className="type-title text-foreground">
              {t(`trust.${key}.title`)}
            </h3>
            <p className="type-body text-muted-foreground text-pretty">
              {t(`trust.${key}.body`)}
            </p>
          </div>
        </li>
      ))}
    </ul>
  </section>
);
