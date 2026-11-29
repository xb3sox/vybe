import { CommunitySort } from "@workspace/api/lib/communities";
import { formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { Pager } from "~/modules/common/components/pager";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { getCommunities, getFacets } from "../lib/data";
import { toBrowseQuery } from "../lib/params";
import { CommunityCard } from "./community-card";

import type { BrowseFilters } from "../lib/params";

interface CommunitiesViewProps {
  readonly locale: string;
  readonly filters: BrowseFilters;
}

const chipClass = (active: boolean) =>
  cn(
    "type-small inline-flex h-11 shrink-0 items-center rounded-full border px-4 font-medium whitespace-nowrap transition-colors duration-150",
    active
      ? "border-foreground bg-foreground text-background"
      : "hover:bg-accent text-foreground",
  );

/** `/communities`: search, city chips, sort, and a grid of cards. All plain links and a GET form. */
export const CommunitiesView = async ({
  locale,
  filters,
}: CommunitiesViewProps) => {
  const [{ t }, list, facets] = await Promise.all([
    getTranslation({ ns: "communities", locale }),
    getCommunities(filters, locale),
    getFacets(locale),
  ]);
  const base = localePath(locale, pathsConfig.communities.index);
  const hrefFor = (next: Partial<BrowseFilters>) =>
    `${base}${toBrowseQuery({ ...filters, page: 1, ...next })}`;
  const isFiltered = Boolean(filters.q ?? filters.city);
  const sort = filters.sort ?? CommunitySort.MEMBERS;

  return (
    <PageContainer className="gap-8 md:gap-10">
      <PageHeader
        title={t("index.title")}
        description={t("index.description")}
        after={
          <div className="flex flex-col gap-4">
            <form
              action={base}
              method="get"
              role="search"
              aria-label={t("index.search.label")}
              className="flex max-w-xl gap-2"
            >
              {filters.city && (
                <input type="hidden" name="city" value={filters.city} />
              )}
              {filters.sort && (
                <input type="hidden" name="sort" value={filters.sort} />
              )}
              <input
                type="search"
                name="q"
                defaultValue={filters.q}
                maxLength={80}
                aria-label={t("index.search.label")}
                placeholder={t("index.search.placeholder")}
                className="bg-background type-body focus-visible:ring-ring/50 focus-visible:border-ring h-11 min-w-0 flex-1 rounded-full border px-5 outline-none focus-visible:ring-[3px]"
              />
              <button
                type="submit"
                className={buttonVariants({
                  className: "h-11 rounded-full px-6",
                })}
              >
                <Icons.Search aria-hidden className="size-4" />
                {t("index.search.submit")}
              </button>
            </form>

            {facets.cities.length > 0 && (
              <nav
                aria-label={t("index.filters.label")}
                className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
              >
                <TurboLink
                  href={hrefFor({ city: undefined })}
                  aria-current={filters.city ? undefined : "true"}
                  className={chipClass(!filters.city)}
                >
                  {t("index.filters.all")}
                </TurboLink>
                {facets.cities.map((item) => (
                  <TurboLink
                    key={item.city}
                    href={hrefFor({ city: item.city })}
                    aria-current={
                      filters.city === item.city ? "true" : undefined
                    }
                    className={chipClass(filters.city === item.city)}
                  >
                    {item.label}
                  </TurboLink>
                ))}
              </nav>
            )}
          </div>
        }
      />

      {list.items.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="type-small text-muted-foreground" aria-live="polite">
            {t("index.results", {
              count: formatNumber(list.total, { locale }),
            })}
          </p>
          <nav
            aria-label={t("index.sort.label")}
            className="type-small flex items-center gap-1"
          >
            {[CommunitySort.MEMBERS, CommunitySort.ACTIVITY].map((value) => (
              <TurboLink
                key={value}
                href={hrefFor({ sort: value })}
                aria-current={sort === value ? "true" : undefined}
                className={cn(
                  "inline-flex h-11 items-center rounded-full px-3 font-medium",
                  sort === value
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(`index.sort.${value}`)}
              </TurboLink>
            ))}
          </nav>
        </div>
      )}

      {list.items.length === 0 ? (
        <EmptyState
          size="lg"
          icon={<Icons.UsersRound aria-hidden className="size-8" />}
          title={isFiltered ? t("index.empty.title") : t("index.none.title")}
          description={
            isFiltered ? t("index.empty.body") : t("index.none.body")
          }
          action={
            isFiltered ? (
              <TurboLink
                href={base}
                className={buttonVariants({
                  className: "h-11 rounded-full px-6",
                })}
              >
                {t("index.empty.action")}
              </TurboLink>
            ) : undefined
          }
        />
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
            {list.items.map((community) => (
              <li key={community.id} className="min-w-0">
                <CommunityCard
                  community={community}
                  locale={locale}
                  t={t}
                  headingLevel="h2"
                />
              </li>
            ))}
          </ul>
          <Pager
            page={list.page}
            totalPages={list.totalPages}
            hrefFor={(page) => hrefFor({ page })}
            labels={{
              nav: t("index.page.label"),
              previous: t("index.page.previous"),
              next: t("index.page.next"),
              current: t("index.page.current", {
                page: formatNumber(list.page, { locale }),
                total: formatNumber(list.totalPages, { locale }),
              }),
            }}
          />
        </>
      )}
    </PageContainer>
  );
};
