import { logger } from "@workspace/shared/logger";

import { Locale } from "./types";

import type { InitOptions, Namespace } from "i18next";

/*
 * Read raw so the browser bundle skips the env schema (and zod). `./env` validates the
 * same variable, with the same default, wherever the server and the app env load it.
 */
// eslint-disable-next-line no-restricted-properties, turbo/no-undeclared-env-vars
const publicDefaultLocale = process.env.NEXT_PUBLIC_DEFAULT_LOCALE;
const defaultLocale: Locale =
  publicDefaultLocale === Locale.EN ? Locale.EN : Locale.AR;

export const config = {
  locales: ["ar", "en"],
  defaultLocale,
  namespaces: [
    "common",
    "admin",
    "organization",
    "dashboard",
    "auth",
    "billing",
    "marketing",
    "shell",
    "home",
    "experiences",
    "bookings",
    "wishlist",
    "communities",
    "messages",
    "profile",
    "host",
    "moderation",
    "pages",
    "help",
    "reviews",
    "notifications",
    "emails",
  ],
  /**
   * Namespaces only a few routes read in the browser (admin, host, help, auth + account
   * settings, communities; home is server-only, the rest are kit leftovers). They are not
   * shipped with every page: the routes that need them add them with `<NamespaceBundles>`.
   * Everything else is in the root providers.
   */
  deferredNamespaces: [
    "admin",
    "auth",
    "billing",
    "communities",
    "dashboard",
    "emails",
    "help",
    "home",
    "host",
    "moderation",
    "organization",
  ],
  cookie: "locale",
} as const;

export const getInitOptions = ({
  locale,
  defaultLocale,
  ns,
}: {
  locale?: string;
  defaultLocale?: string;
  ns?: Namespace;
}): InitOptions => ({
  supportedLngs: config.locales,
  fallbackLng: defaultLocale ?? config.defaultLocale,
  lng: locale,
  defaultNS: config.namespaces,
  fallbackNS: config.namespaces,
  ns: ns ?? config.namespaces,
  preload: false,
  interpolation: {
    escapeValue: false,
  },
  missingInterpolationHandler: (text, value, options) => {
    logger.debug(
      `Missing interpolation value for key: ${text}`,
      value,
      options,
    );
  },
});
