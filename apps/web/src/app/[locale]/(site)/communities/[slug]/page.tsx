import { notFound } from "next/navigation";

import { formatNumber } from "@workspace/i18n";

import { pathsConfig } from "~/config/paths";
import { getLocale, getTranslation } from "~/lib/i18n";
import { CommunityView } from "~/modules/communities/components/community-view";
import { getCommunity } from "~/modules/communities/lib/data";
import {
  CommunityTab,
  parseCursor,
  parsePage,
  parseTab,
} from "~/modules/communities/lib/params";
import { getPageMetadata, toDescription } from "~/modules/experiences/lib/seo";

import type { Metadata } from "next";
import type { RawSearchParams } from "~/modules/communities/lib/params";

interface CommunityPageProps {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<RawSearchParams>;
}

export const generateMetadata = async (
  props: CommunityPageProps,
): Promise<Metadata> => {
  const [{ locale, slug }, raw] = await Promise.all([
    props.params,
    props.searchParams,
  ]);
  const { t } = await getTranslation({ ns: "communities", locale });
  const detail = await getCommunity(slug, locale, parseCursor(raw.cursor));

  if (!detail) {
    return {
      title: t("detail.notFound.title"),
      robots: { index: false, follow: false },
    };
  }

  const { community } = detail;

  return getPageMetadata({
    locale,
    path: pathsConfig.communities.community(community.slug),
    title: community.cityLabel
      ? `${community.name} · ${community.cityLabel}`
      : community.name,
    description: toDescription(
      t("detail.seoDescription", {
        description: community.description,
        count: formatNumber(community.memberCount, { locale }),
      }),
    ),
    /* Other tabs and older pages of the feed stay crawlable but out of the index. */
    noindex: parseTab(raw.tab) !== CommunityTab.POSTS || Boolean(raw.cursor),
  });
};

export default async function CommunityPage(props: CommunityPageProps) {
  const [locale, { slug }, raw] = await Promise.all([
    getLocale(),
    props.params,
    props.searchParams,
  ]);
  const cursor = parseCursor(raw.cursor);
  const detail = await getCommunity(slug, locale, cursor);

  if (!detail) notFound();

  return (
    <CommunityView
      detail={detail}
      locale={locale}
      tab={parseTab(raw.tab)}
      cursor={cursor}
      membersPage={parsePage(raw.members)}
    />
  );
}
