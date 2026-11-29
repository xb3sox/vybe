/** Picks the Arabic or English text for the current locale (Arabic is the design language). */
export const pick = (
  locale: string,
  ar: string | null | undefined,
  en: string | null | undefined,
) => (locale === "ar" ? ar || en : en || ar) ?? "";

/** Short, readable id for places that must not show a full database id. */
export const shortId = (id: string) => id.slice(0, 8);
