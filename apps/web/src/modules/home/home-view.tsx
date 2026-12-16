import { ExperienceSort } from "@workspace/api/lib/experiences";
import { buttonVariants } from "@workspace/ui-web/button";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { PageContainer } from "~/modules/common/components/headings";
import { MIN_REVIEWS_FOR_RATING } from "~/modules/common/components/rating-stars";
import { getUi } from "~/modules/common/components/ui.server";
import { TurboLink } from "~/modules/common/turbo-link";
import { CommunitiesRail } from "~/modules/communities/components/communities-rail";
import {
  getSearchFacets,
  searchExperiences,
} from "~/modules/experiences/lib/data";
import { getGulfWeekend, toLocalDay } from "~/modules/experiences/lib/dates";
import { localePath } from "~/modules/experiences/lib/links";

import { InviteBand, StepsStrip, TrustBand } from "./bands";
import { Hero } from "./hero";
import {
  CategoryRail,
  CityRail,
  HostBand,
  RailSection,
  searchHref,
} from "./sections";

const RAIL_SIZE = 4;
const UPCOMING_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The home page. Every list is read on the server: no client data fetching. */
export const HomeView = async ({ locale }: { readonly locale: string }) => {
  const now = new Date();
  const weekend = getGulfWeekend(now);
  const upcoming = {
    date: toLocalDay(now),
    to: toLocalDay(new Date(now.getTime() + UPCOMING_DAYS * DAY_MS)),
  };

  const [
    { t },
    { t: tx },
    { t: tp },
    ui,
    facets,
    popular,
    thisWeekend,
    soon,
    rated,
  ] = await Promise.all([
    getTranslation({ ns: "home", locale }),
    getTranslation({ ns: "experiences", locale }),
    getTranslation({ ns: "pages", locale }),
    getUi(locale),
    getSearchFacets(locale),
    searchExperiences({ pageSize: RAIL_SIZE * 3 }, locale),
    searchExperiences(
      { date: weekend.from, dateTo: weekend.to, pageSize: RAIL_SIZE },
      locale,
    ),
    searchExperiences(
      { date: upcoming.date, dateTo: upcoming.to, pageSize: RAIL_SIZE },
      locale,
    ),
    searchExperiences(
      { sort: ExperienceSort.RATING, pageSize: RAIL_SIZE },
      locale,
    ),
  ]);

  /* A rating means something from three reviews up; below that the rail hides. */
  const topRated = rated.items.filter(
    (item) => item.reviewCount >= MIN_REVIEWS_FOR_RATING,
  );
  const hasWeekend = thisWeekend.items.length > 0;
  /* One listing, one place on the page: later rails skip what is already shown. */
  const dated = hasWeekend ? thisWeekend.items : soon.items;
  const shown = new Set(dated.map((item) => item.id));
  const fresh = popular.items.filter((item) => !shown.has(item.id));
  const popularRail = (fresh.length >= 2 ? fresh : popular.items).slice(
    0,
    RAIL_SIZE,
  );
  const seeAll = t("seeAll");

  return (
    <>
      <Hero
        t={t}
        tx={tx}
        ui={ui}
        cities={facets.cities}
        featured={popular.items.slice(0, 2)}
        payments={tp("home.payments")}
      />
      <PageContainer>
        {facets.total === 0 ? (
          <EmptyState
            size="lg"
            title={t("empty.title")}
            description={t("empty.description")}
            action={
              <TurboLink
                href={localePath(locale, pathsConfig.marketing.becomeAHost)}
                className={buttonVariants({ size: "lg" })}
              >
                {t("empty.action")}
              </TurboLink>
            }
          />
        ) : (
          <>
            <CategoryRail
              title={t("categories.title")}
              categories={facets.categories}
              locale={locale}
              t={tx}
            />
            {hasWeekend ? (
              <RailSection
                id="home-weekend"
                title={t("weekend.title")}
                description={t("weekend.description")}
                href={searchHref(locale, {
                  date: weekend.from,
                  to: weekend.to,
                })}
                seeAll={seeAll}
                experiences={thisWeekend.items}
                ui={ui}
                t={tx}
                priority
              />
            ) : (
              <RailSection
                id="home-upcoming"
                title={t("weekend.upcomingTitle")}
                description={t("weekend.upcomingDescription")}
                href={searchHref(locale, upcoming)}
                seeAll={seeAll}
                experiences={soon.items}
                ui={ui}
                t={tx}
                priority
              />
            )}
            <CityRail t={t} cities={facets.cities} locale={locale} />
            <RailSection
              id="home-popular"
              title={t("popular.title")}
              description={t("popular.description")}
              href={searchHref(locale, {})}
              seeAll={seeAll}
              experiences={popularRail}
              ui={ui}
              t={tx}
            />
            <RailSection
              id="home-top-rated"
              title={t("topRated.title")}
              description={t("topRated.description")}
              href={searchHref(locale, { sort: ExperienceSort.RATING })}
              seeAll={seeAll}
              experiences={topRated}
              ui={ui}
              t={tx}
            />
          </>
        )}
        <StepsStrip t={tp} locale={locale} />
        <CommunitiesRail locale={locale} />
        <TrustBand t={t} locale={locale} payments={tp("home.payments")} />
        <HostBand t={t} locale={locale} />
        <InviteBand t={tp} locale={locale} />
      </PageContainer>
    </>
  );
};
