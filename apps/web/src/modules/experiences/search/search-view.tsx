import { ExperienceSort } from "@workspace/api/lib/experiences";
import { formatNumber } from "@workspace/i18n";
import { buttonVariants } from "@workspace/ui-web/button";

import { pathsConfig } from "~/config/paths";
import { TrackEvent } from "~/lib/analytics/track-event";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { ExperienceGrid } from "~/modules/common/components/experience-card";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { getUi } from "~/modules/common/components/ui.server";
import { TurboLink } from "~/modules/common/turbo-link";

import { ExperienceItem } from "../components/experience-item";
import { getSearchFacets, searchExperiences } from "../lib/data";
import { localePath } from "../lib/links";
import {
  countActiveFilters,
  toApiInput,
  toQueryString,
} from "../lib/search-params";
import { ActiveFilters, getCityName } from "./active-filters";
import { FilterForm } from "./filter-form";
import { FiltersSheet } from "./filters-sheet";
import { Pagination } from "./pagination";
import { SortSelect } from "./sort-select";

import type { SearchFilters } from "../lib/search-params";
import type { FacetsDto } from "@workspace/api/lib/experiences";
import type { TFunction } from "@workspace/i18n";

/** The page title follows the search: "Things to do in Riyadh", "Desert experiences"… */
export const getSearchTitle = (
  t: TFunction<"experiences">,
  filters: SearchFilters,
  facets: FacetsDto,
) => {
  const city = filters.city ? getCityName(facets, filters.city) : undefined;
  const category = filters.category
    ? t(`categories.${filters.category}`)
    : undefined;

  if (filters.q) return t("index.titleQuery", { query: filters.q });
  if (city && category) return t("index.titleCategoryIn", { city, category });
  if (city) return t("index.titleIn", { city });
  if (category) return t("index.titleCategory", { category });

  return t("index.title");
};

interface SearchViewProps {
  readonly locale: string;
  readonly filters: SearchFilters;
}

/** `/experiences`: filters live in the URL, results are rendered on the server. */
export const SearchView = async ({ locale, filters }: SearchViewProps) => {
  const [{ t }, ui, facets, results] = await Promise.all([
    getTranslation({ ns: "experiences", locale }),
    getUi(locale),
    getSearchFacets(locale),
    searchExperiences(toApiInput(filters), locale),
  ]);

  const action = localePath(locale, pathsConfig.experiences.index);
  const hrefFor = (next: Partial<SearchFilters>) =>
    `${action}${toQueryString(next)}`;
  const activeCount = countActiveFilters(filters);
  const defaultSort = filters.q
    ? ExperienceSort.RELEVANCE
    : ExperienceSort.RECOMMENDED;
  const sortOptions = Object.values(ExperienceSort)
    .filter((value) => value !== ExperienceSort.RELEVANCE || !!filters.q)
    .map((value) => ({ value, label: t(`sort.${value}`) }));
  /* Everything but sort and page, as hidden fields for the sort form. */
  const carried = [
    ...new URLSearchParams(
      toQueryString({ ...filters, sort: undefined, page: 1 }),
    ).entries(),
  ];

  const form = (idPrefix: string, hasStickyActions = false) => (
    <FilterForm
      t={t}
      locale={locale}
      filters={filters}
      facets={facets}
      idPrefix={idPrefix}
      hasStickyActions={hasStickyActions}
    />
  );

  return (
    <PageContainer className="gap-8 md:gap-10">
      {/* No query text leaves the browser: only whether there was one. */}
      <TrackEvent
        name="search"
        props={{
          hasQuery: Boolean(filters.q),
          hasDate: Boolean(filters.date),
          city: filters.city ?? "",
          category: filters.category ?? "",
          results: results.total,
        }}
      />
      <PageHeader
        title={<bdi>{getSearchTitle(t, filters, facets)}</bdi>}
        description={t("index.description")}
      />

      <div className="grid grid-cols-1 gap-x-10 gap-y-6 lg:grid-cols-[17.5rem_minmax(0,1fr)]">
        <aside className="hidden lg:block">{form("filters")}</aside>

        <section
          aria-labelledby="results-heading"
          className="flex min-w-0 flex-col gap-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2
              id="results-heading"
              aria-live="polite"
              className="type-body type-numeric text-muted-foreground font-normal"
            >
              {t("index.results", {
                count: formatNumber(results.total, { locale }),
              })}
            </h2>
            <div className="flex items-center gap-2">
              <div className="lg:hidden">
                <FiltersSheet
                  label={t("filters.open")}
                  title={t("filters.title")}
                  count={activeCount}
                >
                  {form("sheet", true)}
                </FiltersSheet>
              </div>
              <SortSelect
                action={action}
                label={t("filters.sort")}
                applyLabel={t("filters.apply")}
                value={filters.sort ?? defaultSort}
                options={sortOptions}
                params={carried}
              />
            </div>
          </div>

          <ActiveFilters
            t={t}
            locale={locale}
            filters={filters}
            facets={facets}
            hrefFor={hrefFor}
          />

          {results.items.length === 0 ? (
            <EmptyState
              size="lg"
              headingLevel="h3"
              title={t("empty.title")}
              description={t("empty.description")}
              action={
                <TurboLink
                  href={action}
                  className={buttonVariants({ size: "lg" })}
                >
                  {t("empty.action")}
                </TurboLink>
              }
            />
          ) : (
            <ExperienceGrid className="xl:grid-cols-3">
              {results.items.map((experience, index) => (
                <ExperienceItem
                  key={experience.id}
                  experience={experience}
                  ui={ui}
                  t={t}
                  priority={index < 3}
                  sizes="(min-width: 1280px) 300px, (min-width: 1024px) 34vw, (min-width: 640px) 46vw, 92vw"
                />
              ))}
            </ExperienceGrid>
          )}

          <Pagination
            t={t}
            locale={locale}
            page={results.page}
            totalPages={results.totalPages}
            hrefFor={(page) => hrefFor({ ...filters, page })}
          />
        </section>
      </div>
    </PageContainer>
  );
};
