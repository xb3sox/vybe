import {
  getPathname,
  isLocaleSupported,
  LocaleDirection,
} from "@workspace/i18n";

import { appConfig } from "~/config/app";
import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";

import type { MetadataRoute } from "next";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { t } = await getTranslation({ locale: appConfig.locale });
  const startUrl = getPathname({
    path: pathsConfig.index,
    locale: appConfig.locale,
    defaultLocale: appConfig.locale,
  });

  return {
    id: startUrl,
    name: appConfig.name,
    short_name: appConfig.name,
    description: t("marketing:product.description"),
    lang: appConfig.locale,
    dir: isLocaleSupported(appConfig.locale)
      ? LocaleDirection[appConfig.locale]
      : "auto",
    start_url: startUrl,
    scope: "/",
    display: "standalone",
    orientation: "any",
    /* Majlis sand + henna terracotta (see DESIGN.md). */
    background_color: "#FAF6EF",
    theme_color: "#A8401F",
    categories: ["travel", "lifestyle"],
    icons: [
      {
        src: "/favicon.ico",
        sizes: "48x48",
        type: "image/x-icon",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
