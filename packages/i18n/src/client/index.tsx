"use client";

import dayjs from "dayjs";
import * as i18next from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import resourcesToBackend from "i18next-resources-to-backend";
import { useEffect, useState } from "react";
import {
  I18nextProvider,
  initReactI18next,
  useTranslation as useTranslationBase,
} from "react-i18next";
import * as z from "zod";

import { logger } from "@workspace/shared/logger";

import { getInitOptions, config } from "../config";
import { getValidationLocale, loadTranslation } from "../utils";

import type {
  i18n,
  FlatNamespace,
  Namespace,
  KeyPrefix,
  Resource,
} from "i18next";
import type { FallbackNs, UseTranslationOptions } from "react-i18next";

let client: i18n | null = null;

let iteration = 0;
const MAX_ITERATIONS = 20;

const createBackend = () =>
  resourcesToBackend(
    async (
      language: (typeof config.locales)[number],
      namespace: (typeof config.namespaces)[number],
      callback,
    ) => {
      const data = await loadTranslation(language, namespace);
      return callback(null, data);
    },
  );

export const initializeI18nClient = async ({
  locale,
  defaultLocale,
  ns,
}: {
  locale?: string;
  defaultLocale?: string;
  ns?: Namespace;
} = {}) => {
  if (client) {
    return client;
  }

  const loadedLanguages = new Set<string>();
  const loadedNamespaces = new Set<string>();
  const i18n = i18next.createInstance();

  await i18n
    .use(initReactI18next)
    .use(
      resourcesToBackend(
        async (
          language: (typeof config.locales)[number],
          namespace: (typeof config.namespaces)[number],
          callback,
        ) => {
          const data = await loadTranslation(language, namespace);

          if (!loadedLanguages.has(language)) {
            loadedLanguages.add(language);
          }

          if (!loadedNamespaces.has(namespace)) {
            loadedNamespaces.add(namespace);
          }

          return callback(null, data);
        },
      ),
    )
    .use(LanguageDetector)
    .init(
      {
        ...getInitOptions({
          locale,
          defaultLocale,
          ns,
        }),
        detection: {
          order: ["htmlTag", "cookie", "navigator"],
          caches: ["cookie"],
          lookupCookie: config.cookie,
        },
      },
      (err) => {
        if (err) {
          logger.error("Error initializing i18n client", err);
        }
      },
    );

  if (iteration >= MAX_ITERATIONS) {
    logger.debug(`Max iterations reached: ${MAX_ITERATIONS}`);

    client = i18n;
    z.config(getValidationLocale(i18n.language)());
    return client;
  }

  if (loadedLanguages.size === 0 || loadedNamespaces.size === 0) {
    iteration++;

    logger.debug(
      `Keeping component from rendering if no languages or namespaces are loaded. Iteration: ${iteration}. Will stop after ${MAX_ITERATIONS} iterations.`,
    );

    throw new Error("No languages or namespaces loaded");
  }

  client = i18n;
  z.config(getValidationLocale(i18n.language)());
  return client;
};

const createI18nClientFromResources = ({
  locale,
  defaultLocale,
  ns,
  resources,
}: {
  locale?: string;
  defaultLocale?: string;
  ns?: Namespace;
  resources: Resource;
}) => {
  const instance = i18next.createInstance();

  void instance
    .use(initReactI18next)
    .use(createBackend())
    .init({
      ...getInitOptions({ locale, defaultLocale, ns }),
      resources,
      partialBundledLanguages: true,
      react: { useSuspense: false },
    });

  return instance;
};

export const useTranslation = <
  Ns extends FlatNamespace | FlatNamespace[] | undefined = undefined,
  KPrefix extends KeyPrefix<FallbackNs<Ns>> = undefined,
>(
  ns?: Ns,
  options?: UseTranslationOptions<KPrefix>,
) => useTranslationBase<Ns, KPrefix>(ns, options);

export const getI18n = async ({
  locale,
  defaultLocale,
  ns,
}: {
  locale?: string;
  defaultLocale?: string;
  ns?: Namespace;
}) => {
  if (!client) {
    return initializeI18nClient({ locale, defaultLocale, ns });
  }

  await client.changeLanguage(locale);
  dayjs.locale(locale);
  z.config(getValidationLocale(locale ?? client.language)());

  if (ns) {
    await client.loadNamespaces(ns);
  }
  return client;
};

export const I18nProvider = ({
  children,
  locale,
  defaultLocale,
  ns,
  resources,
}: {
  children: React.ReactNode;
  locale?: string;
  defaultLocale?: string;
  ns?: Namespace;
  resources?: Resource;
}) => {
  const [state, setState] = useState<{
    locale?: string;
    client: i18n | null;
  }>(() => ({
    locale,
    client: resources
      ? createI18nClientFromResources({
          locale,
          defaultLocale,
          ns,
          resources,
        })
      : client,
  }));

  const i18nClient = state.client;
  let activeClient = i18nClient;

  if (resources && (!activeClient || state.locale !== locale)) {
    activeClient = createI18nClientFromResources({
      locale,
      defaultLocale,
      ns,
      resources,
    });
    setState({ locale, client: activeClient });
  }

  useEffect(() => {
    if (resources || i18nClient) {
      return;
    }

    void (async () => {
      const instance = await getI18n({ locale, defaultLocale, ns });
      setState({ locale, client: instance });
    })();
  }, [resources, i18nClient, locale, defaultLocale, ns]);

  useEffect(() => {
    if (resources || !i18nClient) {
      return;
    }

    void i18nClient.changeLanguage(locale);
    z.config(getValidationLocale(locale)());
  }, [resources, locale, i18nClient]);

  if (!activeClient) {
    return null;
  }

  z.config(getValidationLocale(activeClient.language)());
  dayjs.locale(locale);

  return <I18nextProvider i18n={activeClient}>{children}</I18nextProvider>;
};

/**
 * Adds namespaces (loaded on the server, see `loadLocaleResources`) to the running
 * instance before the children render, so a route can ship the ones it alone needs.
 */
export const I18nBundles = ({
  resources,
  children,
}: {
  children: React.ReactNode;
  resources: Resource;
}) => {
  /* One namespace only: the default list would make the instance load every namespace. */
  const { i18n } = useTranslationBase("common");

  for (const [language, namespaces] of Object.entries(resources)) {
    for (const [namespace, data] of Object.entries(namespaces)) {
      if (!i18n.hasResourceBundle(language, namespace)) {
        i18n.addResourceBundle(language, namespace, data, true, false);
      }
    }
  }

  return children;
};

export type { ParseKeys as TranslationKey } from "i18next";
