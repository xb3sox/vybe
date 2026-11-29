import {
  formatDateTime,
  formatMoney,
  formatTime,
  isLocaleSupported,
} from "@workspace/i18n";
import { getTranslation } from "@workspace/i18n/server";

import type { VybeBookingFacts } from "../../types";

export type EmailLocale = "ar" | "en";

/** Anything but an explicit English falls back to Arabic (the default locale). */
export const toEmailLocale = (locale?: string): EmailLocale =>
  locale && isLocaleSupported(locale) && locale === "en" ? "en" : "ar";

export const pick = <T>(locale: EmailLocale, ar: T, en: T) =>
  locale === "ar" ? ar : en;

/** Translator for the `emails` namespace plus the locale-aware formatters. */
export const getEmailKit = async (rawLocale?: string) => {
  const locale = toEmailLocale(rawLocale);
  const { t } = await getTranslation({ locale, ns: "emails" });

  const city = (timeZone: string) => {
    const key = `cities.${timeZone}`;
    const known = t(key as never, { defaultValue: "" });
    return known || (timeZone.split("/").pop() ?? timeZone).replace(/_/g, " ");
  };

  return {
    locale,
    t,
    money: (halalas: number, currency: string) =>
      formatMoney(halalas, { locale, currency }),
    /** "Fri, 12 Mar 2027, 8:00 PM (Riyadh)" in the listing zone. */
    when: (instant: string, timeZone: string) =>
      t("common.location", {
        time: formatDateTime(instant, {
          locale,
          timeZone,
          dateStyle: "full",
          timeStyle: "short",
        }),
        city: city(timeZone),
      }),
    time: (instant: string, timeZone: string) =>
      formatTime(instant, { locale, timeZone }),
    title: (facts: { titleAr: string; titleEn: string }) =>
      pick(locale, facts.titleAr, facts.titleEn),
    meetingPoint: (facts: VybeBookingFacts) =>
      pick(locale, facts.meetingPointAr, facts.meetingPointEn) ||
      facts.meetingPointEn ||
      facts.meetingPointAr ||
      null,
    link: (origin: string, path: string) =>
      `${origin}${locale === "en" ? "/en" : ""}${path}`,
  };
};

export type EmailKit = Awaited<ReturnType<typeof getEmailKit>>;

/** Receipt lines: subtotal, service fee, VAT (inside the total), total. */
export const receiptRows = (kit: EmailKit, b: VybeBookingFacts) => [
  {
    label: kit.t("common.subtotal"),
    value: kit.money(b.subtotalHalalas, b.currency),
  },
  {
    label: kit.t("common.serviceFee"),
    value: kit.money(b.serviceFeeHalalas, b.currency),
  },
  {
    label: kit.t("common.vat"),
    value: kit.money(b.vatHalalas, b.currency),
  },
  {
    label: kit.t("common.total"),
    value: kit.money(b.totalHalalas, b.currency),
    strong: true,
  },
];

const stamp = (iso: string) =>
  new Date(iso)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

/** Google Calendar "add event" link (no attachment needed). */
export const calendarUrl = (
  kit: EmailKit,
  b: VybeBookingFacts,
  tripUrl: string,
) => {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: kit.title(b),
    dates: `${stamp(b.startsAt)}/${stamp(b.endsAt)}`,
    details: tripUrl,
  });
  const place = kit.meetingPoint(b);
  if (place) params.set("location", place);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
};
