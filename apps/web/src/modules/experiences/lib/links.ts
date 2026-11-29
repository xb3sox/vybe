import { config, getPathname } from "@workspace/i18n";

import { appConfig } from "~/config/app";
import { API_PREFIX } from "~/config/paths";

/** A path in the given language: `/experiences` (Arabic) or `/en/experiences`. */
export const localePath = (locale: string, path: string) =>
  getPathname({ locale, path, defaultLocale: appConfig.locale });

export const absoluteUrl = (path: string) => `${appConfig.url}${path}`;

/** Canonical + hreflang for a public page that exists in every language. */
export const getAlternates = (locale: string, path: string) => ({
  canonical: absoluteUrl(localePath(locale, path)),
  languages: {
    ...Object.fromEntries(
      config.locales.map((item) => [item, absoluteUrl(localePath(item, path))]),
    ),
    "x-default": absoluteUrl(localePath(appConfig.locale, path)),
  },
});

/**
 * URL of a first-party listing photo, from its upload key. Listings have no
 * photos yet; the uploads feature owns serving, so this is the one place to
 * change when its public route lands.
 */
export const getExperienceImageUrl = (key: string) =>
  `${API_PREFIX}/uploads/${key.split("/").map(encodeURIComponent).join("/")}`;
