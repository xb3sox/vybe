import ar from "zod/v4/locales/ar.js";
import en from "zod/v4/locales/en.js";

import { logger } from "@workspace/shared/logger";

import { config } from "../config";
import { translations } from "../translations";

import type { TranslationKey } from "../client";
import type {
  DefaultNamespace,
  Namespace,
  Resource,
  TOptions,
  i18n,
} from "i18next";

export const loadTranslation = async (
  locale: (typeof config.locales)[number],
  namespace: (typeof config.namespaces)[number],
) => {
  try {
    const data = await translations[locale][namespace]();

    return data.default;
  } catch {
    logger.error(`Error while loading i18n file: ${locale}/${namespace}.json`);

    return {};
  }
};

export const isKey = <T extends Namespace = DefaultNamespace>(
  key: string,
  i18n?: i18n,
  ns?: T,
  options?: TOptions,
): key is TranslationKey<T> => {
  return i18n?.exists(key, { ns, ...options }) ?? false;
};

export const isLocaleSupported = (
  locale: string,
): locale is (typeof config.locales)[number] => config.locales.includes(locale);

/** Every namespace not in `config.deferredNamespaces`: what each page ships by default. */
export const coreNamespaces = config.namespaces.filter(
  (namespace) =>
    !(config.deferredNamespaces as readonly string[]).includes(namespace),
);

export const loadLocaleResources = async (
  locale: string,
  only: readonly (typeof config.namespaces)[number][] = coreNamespaces,
): Promise<Resource> => {
  const language = isLocaleSupported(locale) ? locale : config.defaultLocale;

  const namespaces = await Promise.all(
    only.map(async (namespace) => {
      const data = await loadTranslation(language, namespace);
      return [namespace, data] as const;
    }),
  );

  return {
    [language]: Object.fromEntries(namespaces),
  };
};

/*
 * Only the validation messages we ship. `z.locales[...]` would pull every zod
 * locale (about 100 KB gzipped) into the browser bundle.
 */
const VALIDATION_LOCALES = { ar, en } satisfies Record<
  (typeof config.locales)[number],
  typeof en
>;

export const getValidationLocale = (locale?: string) =>
  locale && isLocaleSupported(locale) ? VALIDATION_LOCALES[locale] : en;

export const getPathname = ({
  locale,
  path,
  defaultLocale,
}: {
  locale: string;
  path: string;
  defaultLocale?: string;
}) => {
  const pathname = path.replace(
    new RegExp(`^/(${config.locales.join("|")})`),
    "",
  );

  if (locale === (defaultLocale ?? config.defaultLocale)) {
    return pathname.startsWith("/") ? pathname : `/${pathname}`;
  }

  return `/${locale}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
};

export * from "./format";
