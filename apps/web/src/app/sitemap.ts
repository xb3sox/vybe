import {
  getFacets,
  listPublicSlugs,
} from "@workspace/api/lib/experiences-server";
import { CollectionType, getContentItems } from "@workspace/cms";
import { getPathname, config } from "@workspace/i18n";
import { logger } from "@workspace/shared/logger";

import { appConfig } from "~/config/app";
import { pathsConfig } from "~/config/paths";

import type { MetadataRoute } from "next";

type Entry = MetadataRoute.Sitemap[number];

/** Listings change through the day: build the sitemap per request, not at build time. */
export const dynamic = "force-dynamic";

const url = (path: string, locale: string) =>
  `${appConfig.url}${getPathname({ path, locale, defaultLocale: appConfig.locale })}`;

/** One entry per language, each pointing at its translations (hreflang). */
const getEntries = (path: string, rest: Omit<Entry, "url" | "alternates">) => {
  const languages = Object.fromEntries(
    config.locales.map((locale) => [locale, url(path, locale)]),
  );

  return config.locales.map<Entry>((locale) => ({
    url: url(path, locale),
    alternates: { languages },
    ...rest,
  }));
};

const STATIC_PATHS = [
  pathsConfig.experiences.index,
  pathsConfig.communities.index,
  pathsConfig.marketing.becomeAHost,
  pathsConfig.marketing.howItWorks,
  pathsConfig.marketing.trust,
  pathsConfig.marketing.help,
  pathsConfig.marketing.contact,
];

const query = (params: Record<string, string>) =>
  `${pathsConfig.experiences.index}?${new URLSearchParams(params)}`;

/** Every public listing, plus the city and category views that have listings. */
const getExperienceEntries = async (): Promise<Entry[]> => {
  try {
    const [listings, facets] = await Promise.all([
      listPublicSlugs(),
      getFacets(appConfig.locale),
    ]);

    return [
      ...listings.flatMap((listing) =>
        getEntries(pathsConfig.experiences.experience(listing.slug), {
          lastModified: listing.updatedAt,
          changeFrequency: "daily",
          priority: 0.9,
        }),
      ),
      ...facets.cities.flatMap(({ city }) =>
        getEntries(query({ city }), {
          changeFrequency: "daily",
          priority: 0.7,
        }),
      ),
      ...facets.categories.flatMap(({ category }) =>
        getEntries(query({ category }), {
          changeFrequency: "daily",
          priority: 0.6,
        }),
      ),
    ];
  } catch (error) {
    /* A database hiccup must not take the static part of the sitemap down. */
    logger.error(error);

    return [];
  }
};

/** Feature agents: append dynamic entries (communities, …) here. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  return [
    ...getEntries(pathsConfig.index, {
      lastModified: now,
      changeFrequency: "daily",
      priority: 1,
    }),
    ...STATIC_PATHS.flatMap((path) =>
      getEntries(path, {
        lastModified: now,
        changeFrequency: "weekly",
        priority: 0.8,
      }),
    ),
    ...(await getExperienceEntries()),
    ...getContentItems({
      collection: CollectionType.LEGAL,
      locale: appConfig.locale,
    }).items.flatMap((post) =>
      getEntries(pathsConfig.marketing.legal(post.slug), {
        lastModified: new Date(post.lastModifiedAt),
        changeFrequency: "yearly",
        priority: 0.5,
      }),
    ),
  ];
}
