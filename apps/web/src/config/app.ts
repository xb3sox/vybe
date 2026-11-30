import { ThemeColor, ThemeFont, ThemeMode, ThemeRadius } from "@workspace/ui";

/*
 * Public values only, read straight from the build-time `NEXT_PUBLIC_*` inlining.
 * `env.config.ts` validates them (with the same defaults) when `next.config.ts` loads
 * it at build and when the server boots; reading them raw here keeps the env schema
 * and zod out of every page's browser bundle. (The app version is not here: importing
 * package.json would ship the whole file to the browser, and nothing read it.)
 */
/* eslint-disable no-restricted-properties, turbo/no-undeclared-env-vars */
const productName = process.env.NEXT_PUBLIC_PRODUCT_NAME ?? "";
const url = process.env.NEXT_PUBLIC_URL ?? "";
const defaultLocale = process.env.NEXT_PUBLIC_DEFAULT_LOCALE ?? "ar";
const themeMode = (process.env.NEXT_PUBLIC_THEME_MODE ??
  ThemeMode.SYSTEM) as ThemeMode;
const themeColor = (process.env.NEXT_PUBLIC_THEME_COLOR ??
  ThemeColor.MAJLIS) as ThemeColor;
/* eslint-enable no-restricted-properties, turbo/no-undeclared-env-vars */

export const appConfig = {
  name: productName,
  url,
  locale: defaultLocale,
  theme: {
    mode: themeMode,
    color: themeColor,
    radius: ThemeRadius.MEDIUM,
    font: ThemeFont.SANS,
  },
} as const;
