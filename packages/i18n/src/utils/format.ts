import {
  DEFAULT_CURRENCY,
  DEFAULT_TIMEZONE,
  HALALAS_PER_UNIT,
} from "@workspace/shared/constants";

/**
 * The ONE place numbers, money and dates are formatted (client + server safe).
 *
 * - Digits are Latin (0-9) in both locales, so prices and times stay scannable.
 * - The calendar is Gregorian in both locales (`ar-SA` would default to Hijri).
 * - Times are shown in the LISTING's IANA time zone, never the viewer's.
 */
const INTL_LOCALE: Record<string, string> = {
  ar: "ar-SA-u-nu-latn-ca-gregory",
  en: "en-SA-u-nu-latn-ca-gregory",
};

export const toIntlLocale = (locale: string) =>
  INTL_LOCALE[locale] ?? INTL_LOCALE.en ?? "en";

interface LocaleOption {
  readonly locale: string;
}

export const formatNumber = (
  value: number,
  { locale, ...options }: LocaleOption & Intl.NumberFormatOptions,
) => new Intl.NumberFormat(toIntlLocale(locale), options).format(value);

/**
 * Formats integer minor units (halalas) as money, e.g. 32000 → "SAR 320" / "320 ر.س.".
 * Whole amounts drop the decimals; anything else shows exactly two.
 */
export const formatMoney = (
  halalas: number,
  { locale, currency = DEFAULT_CURRENCY }: LocaleOption & { currency?: string },
) => {
  const isWhole = halalas % HALALAS_PER_UNIT === 0;

  return new Intl.NumberFormat(toIntlLocale(locale), {
    style: "currency",
    currency,
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(halalas / HALALAS_PER_UNIT);
};

interface DateOption extends LocaleOption {
  /** IANA zone of the listing. Defaults to Asia/Riyadh. */
  readonly timeZone?: string;
}

const toDate = (value: Date | string | number) =>
  value instanceof Date ? value : new Date(value);

export const formatDate = (
  value: Date | string | number,
  {
    locale,
    timeZone = DEFAULT_TIMEZONE,
    ...options
  }: DateOption & Intl.DateTimeFormatOptions,
) =>
  new Intl.DateTimeFormat(toIntlLocale(locale), {
    dateStyle: "medium",
    ...options,
    timeZone,
  }).format(toDate(value));

export const formatTime = (
  value: Date | string | number,
  {
    locale,
    timeZone = DEFAULT_TIMEZONE,
    ...options
  }: DateOption & Intl.DateTimeFormatOptions,
) =>
  new Intl.DateTimeFormat(toIntlLocale(locale), {
    timeStyle: "short",
    ...options,
    timeZone,
  }).format(toDate(value));

export const formatDateTime = (
  value: Date | string | number,
  {
    locale,
    timeZone = DEFAULT_TIMEZONE,
    ...options
  }: DateOption & Intl.DateTimeFormatOptions,
) =>
  new Intl.DateTimeFormat(toIntlLocale(locale), {
    dateStyle: "medium",
    timeStyle: "short",
    ...options,
    timeZone,
  }).format(toDate(value));
