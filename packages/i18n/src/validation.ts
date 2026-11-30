import * as z from "zod";
import ar from "zod/v4/locales/ar.js";
import en from "zod/v4/locales/en.js";

import { config } from "./config";
import { isLocaleSupported } from "./utils";

/*
 * Zod validation messages in the page language. A separate entry point
 * (`@workspace/i18n/validation`) so pages without a form never ship zod:
 * the server i18n, the API and the form resolver import it, the client provider does not.
 *
 * Only the validation messages we ship. `z.locales[...]` would pull every zod
 * locale (about 100 KB gzipped) into the browser bundle.
 */
const VALIDATION_LOCALES = { ar, en } satisfies Record<
  (typeof config.locales)[number],
  typeof en
>;

export const getValidationLocale = (locale?: string) =>
  locale && isLocaleSupported(locale) ? VALIDATION_LOCALES[locale] : en;

/** Sets zod's global error messages to this language (`ar` / `en`, English otherwise). */
export const applyValidationLocale = (locale?: string) => {
  z.config(getValidationLocale(locale)());
};
