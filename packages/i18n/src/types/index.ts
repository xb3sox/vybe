export const Locale = {
  AR: "ar",
  EN: "en",
} as const;

export type Locale = (typeof Locale)[keyof typeof Locale];

export const LocaleLabel: Record<Locale, string> = {
  [Locale.AR]: "العربية",
  [Locale.EN]: "English",
} as const;

export const LocaleDirection: Record<Locale, "rtl" | "ltr"> = {
  [Locale.AR]: "rtl",
  [Locale.EN]: "ltr",
} as const;

export type { TFunction } from "i18next";
