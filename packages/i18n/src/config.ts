import { logger } from "@workspace/shared/logger";

import { env } from "./env";

import type { InitOptions, Namespace } from "i18next";

export const config = {
  locales: ["ar", "en"],
  defaultLocale: env.NEXT_PUBLIC_DEFAULT_LOCALE,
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
   * Namespaces only a few routes read in the browser (admin, host, help; the rest are
   * server-only or kit leftovers). They are not shipped with every page: those routes
   * add them with `<NamespaceBundles>`. Everything else is in the root providers.
   */
  deferredNamespaces: [
    "admin",
    "billing",
    "dashboard",
    "emails",
    "help",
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
