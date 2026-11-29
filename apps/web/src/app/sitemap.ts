import { CollectionType, getContentItems } from "@workspace/cms";
import { getPathname, config } from "@workspace/i18n";

import { appConfig } from "~/config/app";
import { pathsConfig } from "~/config/paths";

import type { MetadataRoute } from "next";

const url = (path: string) => `${appConfig.url}${path}`;

const getEntry = (path: string) => ({
  url: url(
    getPathname({
      path,
      locale: appConfig.locale,
      defaultLocale: appConfig.locale,
    }),
  ),
  alternates: {
    languages: Object.fromEntries(
      config.locales.map((locale) => [
        locale,
        url(
          getPathname({
            path,
            locale,
            defaultLocale: appConfig.locale,
          }),
        ),
      ]),
    ),
  },
});

const STATIC_PATHS = [
  pathsConfig.experiences.index,
  pathsConfig.communities.index,
  pathsConfig.marketing.becomeAHost,
  pathsConfig.marketing.howItWorks,
  pathsConfig.marketing.trust,
  pathsConfig.marketing.help,
  pathsConfig.marketing.contact,
];

/** Feature agents: append dynamic entries (experiences, communities) here. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      ...getEntry(pathsConfig.index),
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 1,
    },
    ...STATIC_PATHS.map<MetadataRoute.Sitemap[number]>((path) => ({
      ...getEntry(path),
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 0.8,
    })),
    ...getContentItems({
      collection: CollectionType.LEGAL,
      locale: appConfig.locale,
    }).items.map<MetadataRoute.Sitemap[number]>((post) =>
      Object.assign({}, getEntry(pathsConfig.marketing.legal(post.slug)), {
        lastModified: new Date(post.lastModifiedAt),
        changeFrequency: "yearly" as const,
        priority: 0.5,
      }),
    ),
  ];
}
