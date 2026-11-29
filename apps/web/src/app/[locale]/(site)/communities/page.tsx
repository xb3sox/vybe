import { pathsConfig } from "~/config/paths";
import { getLocale, getTranslation } from "~/lib/i18n";
import { CommunitiesView } from "~/modules/communities/components/communities-view";
import { parseBrowseParams } from "~/modules/communities/lib/params";
import { getPageMetadata } from "~/modules/experiences/lib/seo";

import type { Metadata } from "next";
import type { RawSearchParams } from "~/modules/communities/lib/params";

interface CommunitiesPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<RawSearchParams>;
}

export const generateMetadata = async (
  props: CommunitiesPageProps,
): Promise<Metadata> => {
  const [{ locale }, raw] = await Promise.all([
    props.params,
    props.searchParams,
  ]);
  const { t } = await getTranslation({ ns: "communities", locale });
  const filters = parseBrowseParams(raw);

  return getPageMetadata({
    locale,
    path: pathsConfig.communities.index,
    title: t("index.seoTitle"),
    description: t("index.seoDescription"),
    /* Searches, filters and later pages stay crawlable but out of the index. */
    noindex: Boolean(
      filters.q ?? filters.city ?? filters.sort ?? filters.page > 1,
    ),
  });
};

export default async function CommunitiesPage(props: CommunitiesPageProps) {
  const [locale, raw] = await Promise.all([getLocale(), props.searchParams]);

  return <CommunitiesView locale={locale} filters={parseBrowseParams(raw)} />;
}
