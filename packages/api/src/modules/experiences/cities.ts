/**
 * Names of the cities Vybe works in. Listings store the English key
 * ("Riyadh"); this map gives the Arabic name and the spellings people search
 * with. A city that is not listed here is shown as stored.
 */
interface CityName {
  readonly ar: string;
  readonly en: string;
  /** Extra spellings matched by text search. */
  readonly aliases?: readonly string[];
}

export const CITY_NAMES: Record<string, CityName> = {
  Riyadh: { ar: "الرياض", en: "Riyadh" },
  Jeddah: { ar: "جدة", en: "Jeddah", aliases: ["jidda", "jiddah"] },
  AlUla: { ar: "العلا", en: "AlUla", aliases: ["al ula", "al-ula", "ula"] },
  Abha: { ar: "أبها", en: "Abha" },
  Dammam: { ar: "الدمام", en: "Dammam" },
  Khobar: { ar: "الخبر", en: "Khobar", aliases: ["al khobar", "alkhobar"] },
  Makkah: { ar: "مكة المكرمة", en: "Makkah", aliases: ["mecca", "مكة"] },
  Madinah: { ar: "المدينة المنورة", en: "Madinah", aliases: ["medina"] },
  Taif: { ar: "الطائف", en: "Taif" },
  Tabuk: { ar: "تبوك", en: "Tabuk" },
  Dubai: { ar: "دبي", en: "Dubai" },
  "Abu Dhabi": { ar: "أبوظبي", en: "Abu Dhabi", aliases: ["ابو ظبي"] },
  Doha: { ar: "الدوحة", en: "Doha" },
  Manama: { ar: "المنامة", en: "Manama" },
  Kuwait: { ar: "الكويت", en: "Kuwait", aliases: ["kuwait city"] },
  Muscat: { ar: "مسقط", en: "Muscat" },
};

export const getCityLabel = (city: string, locale: string) => {
  const names = CITY_NAMES[city];
  if (!names) return city;

  return locale === "ar" ? names.ar : names.en;
};

/** Same folding as `vybe_search_normalize` in Postgres (see migration 0018). */
export const normalizeSearchText = (value: string) =>
  value
    .toLowerCase()
    .replaceAll(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replaceAll(/[أإآٱ]/g, "ا")
    .replaceAll("ة", "ه")
    .replaceAll(/[ىئی]/g, "ي")
    .replaceAll("ؤ", "و")
    .replaceAll("ک", "ك")
    .replaceAll(/\s+/g, " ")
    .trim();
