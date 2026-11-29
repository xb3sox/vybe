import { config, getPathname } from "@workspace/i18n";

import { appConfig } from "~/config/app";
import {
  ACCOUNT_PREFIX,
  ADMIN_PREFIX,
  API_PREFIX,
  AUTH_PREFIX,
  HOST_PREFIX,
  pathsConfig,
} from "~/config/paths";

import type { MetadataRoute } from "next";

/** Signed-in and transactional areas: nothing here belongs in a search index. */
const PRIVATE_PATHS = [
  AUTH_PREFIX,
  ADMIN_PREFIX,
  ACCOUNT_PREFIX,
  HOST_PREFIX,
  pathsConfig.trips,
  pathsConfig.messages,
  pathsConfig.wishlist,
  "/checkout",
  "/design",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        API_PREFIX,
        ...config.locales.flatMap((locale) =>
          PRIVATE_PATHS.map((path) =>
            getPathname({ path, locale, defaultLocale: appConfig.locale }),
          ),
        ),
      ],
    },
    sitemap: `${appConfig.url}/sitemap.xml`,
    host: appConfig.url,
  };
}
