import { DEFAULT_TIMEZONE } from "@workspace/shared/constants";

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
  /** IANA zone of the venue when it is not Saudi time (Asia/Riyadh). */
  readonly timeZone?: string;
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
  Dubai: { ar: "دبي", en: "Dubai", timeZone: "Asia/Dubai" },
  "Abu Dhabi": {
    ar: "أبوظبي",
    en: "Abu Dhabi",
    aliases: ["ابو ظبي"],
    timeZone: "Asia/Dubai",
  },
  Doha: { ar: "الدوحة", en: "Doha", timeZone: "Asia/Qatar" },
  Manama: { ar: "المنامة", en: "Manama", timeZone: "Asia/Bahrain" },
  Kuwait: {
    ar: "الكويت",
    en: "Kuwait",
    aliases: ["kuwait city"],
    timeZone: "Asia/Kuwait",
  },
  Muscat: { ar: "مسقط", en: "Muscat", timeZone: "Asia/Muscat" },
};

export const getCityLabel = (city: string, locale: string) => {
  const names = CITY_NAMES[city];
  if (!names) return city;

  return locale === "ar" ? names.ar : names.en;
};

/** The venue's time zone: sessions are scheduled and shown in it. */
export const getCityTimeZone = (city: string) =>
  CITY_NAMES[city]?.timeZone ?? DEFAULT_TIMEZONE;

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
