import { ar } from "./ar";
import { en } from "./en";

/**
 * `en` is the typing source of truth. `ar` must mirror its keys
 * (enforced by `pnpm lint:i18n`).
 */
export const translations = {
  ar,
  en,
} as const;
