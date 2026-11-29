import { I18nBundles, loadLocaleResources } from "@workspace/i18n";

import { getLocale } from "~/lib/i18n";

import type { config } from "@workspace/i18n";

/**
 * Ships namespaces only this route reads in the browser (see `deferredNamespaces`),
 * so every other page leaves them out of its HTML.
 */
export const NamespaceBundles = async ({
  namespaces,
  children,
}: {
  readonly namespaces: readonly (typeof config.namespaces)[number][];
  readonly children: React.ReactNode;
}) => {
  const resources = await loadLocaleResources(await getLocale(), namespaces);

  return <I18nBundles resources={resources}>{children}</I18nBundles>;
};
