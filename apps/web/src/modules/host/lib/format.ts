import { formatDate } from "@workspace/i18n";

/** "Fri, 5 Dec" / "Friday, 5 December" in the listing's time zone. */
export const formatDay = (
  value: Date | string,
  options: { locale: string; timeZone?: string; long?: boolean },
) =>
  formatDate(value, {
    locale: options.locale,
    timeZone: options.timeZone,
    /* The shared default is a date style; a weekday needs explicit parts. */
    dateStyle: undefined,
    weekday: options.long ? "long" : "short",
    day: "numeric",
    month: options.long ? "long" : "short",
  });

/** The listing title in the page language, falling back to the other one. */
export const titleOf = (
  item: { titleAr: string; titleEn: string },
  locale: string,
) =>
  (locale === "ar" ? item.titleAr : item.titleEn) ||
  item.titleAr ||
  item.titleEn;
