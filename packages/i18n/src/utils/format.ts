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

/*
 * Building an Intl formatter is far slower than formatting (a time zone one takes about a
 * millisecond on a phone), and a page formats dozens of prices and dates while it hydrates.
 * Formatters are immutable, so one per locale + options is shared. The keys come from the
 * app's own option objects (a small, fixed set); the cap only guards against a leak.
 */
const MAX_CACHED_FORMATTERS = 500;
const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

const cachedFormatter = <T extends Intl.NumberFormat | Intl.DateTimeFormat>(
  key: string,
  create: () => T,
): T => {
  const hit = formatters.get(key);
  if (hit) return hit as T;

  if (formatters.size >= MAX_CACHED_FORMATTERS) formatters.clear();
  const formatter = create();
  formatters.set(key, formatter);

  return formatter;
};

/** A shared `Intl.NumberFormat` for this Intl locale and options. */
export const getNumberFormat = (
  intlLocale: string,
  options: Intl.NumberFormatOptions = {},
) =>
  cachedFormatter(
    `n|${intlLocale}|${JSON.stringify(options)}`,
    () => new Intl.NumberFormat(intlLocale, options),
  );

/** A shared `Intl.DateTimeFormat` for this Intl locale and options. */
export const getDateTimeFormat = (
  intlLocale: string,
  options: Intl.DateTimeFormatOptions = {},
) =>
  cachedFormatter(
    `d|${intlLocale}|${JSON.stringify(options)}`,
    () => new Intl.DateTimeFormat(intlLocale, options),
  );

interface LocaleOption {
  readonly locale: string;
}

export const formatNumber = (
  value: number,
  { locale, ...options }: LocaleOption & Intl.NumberFormatOptions,
) => getNumberFormat(toIntlLocale(locale), options).format(value);

/**
 * Formats integer minor units (halalas) as money, e.g. 32000 → "SAR 320" / "320 ر.س.".
 * Whole amounts drop the decimals; anything else shows exactly two.
 */
export const formatMoney = (
  halalas: number,
  { locale, currency = DEFAULT_CURRENCY }: LocaleOption & { currency?: string },
) => {
  const isWhole = halalas % HALALAS_PER_UNIT === 0;

  return getNumberFormat(toIntlLocale(locale), {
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
  getDateTimeFormat(toIntlLocale(locale), {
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
  getDateTimeFormat(toIntlLocale(locale), {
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
  getDateTimeFormat(toIntlLocale(locale), {
    dateStyle: "medium",
    timeStyle: "short",
    ...options,
    timeZone,
  }).format(toDate(value));
