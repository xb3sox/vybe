import { pathsConfig } from "~/config/paths";
import { getLocale, getTranslation } from "~/lib/i18n";
import { getSearchFacets } from "~/modules/experiences/lib/data";
import {
  parseSearchParams,
  toQueryString,
} from "~/modules/experiences/lib/search-params";
import { getPageMetadata } from "~/modules/experiences/lib/seo";
import {
  getSearchTitle,
  SearchView,
} from "~/modules/experiences/search/search-view";

import type { Metadata } from "next";
import type { RawSearchParams } from "~/modules/experiences/lib/search-params";

interface ExperiencesPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<RawSearchParams>;
}

export const generateMetadata = async (
  props: ExperiencesPageProps,
): Promise<Metadata> => {
  const [{ locale }, raw] = await Promise.all([
    props.params,
    props.searchParams,
  ]);
  const filters = parseSearchParams(raw);
  const [{ t }, facets] = await Promise.all([
    getTranslation({ ns: "experiences", locale }),
    getSearchFacets(locale),
  ]);

  /* City and category pages are worth indexing; narrower searches are not. */
  const { city, category, page } = filters;
  const isIndexable =
    toQueryString(filters) === toQueryString({ city, category, page });

  return getPageMetadata({
    locale,
    path: `${pathsConfig.experiences.index}${toQueryString({ city, category, page })}`,
    title: getSearchTitle(t, filters, facets),
    description: t("index.seoDescription"),
    noindex: !isIndexable,
  });
};

export default async function ExperiencesPage(props: ExperiencesPageProps) {
  const [locale, raw] = await Promise.all([getLocale(), props.searchParams]);

  return <SearchView locale={locale} filters={parseSearchParams(raw)} />;
}
