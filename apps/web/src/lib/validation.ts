import { standardSchemaResolver as baseResolver } from "@hookform/resolvers/standard-schema";

import { applyValidationLocale } from "@workspace/i18n/validation";

/**
 * `standardSchemaResolver` with zod's messages in the page language. The i18n provider no
 * longer sets them (it would put zod in every page's first load), so forms set them here,
 * on each render, from `<html lang>`. On the server the request's i18n setup already did.
 */
export const standardSchemaResolver = ((
  ...args: Parameters<typeof baseResolver>
) => {
  if (typeof document !== "undefined") {
    applyValidationLocale(document.documentElement.lang);
  }

  return baseResolver(...args);
}) as typeof baseResolver;
