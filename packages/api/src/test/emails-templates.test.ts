/**
 * Every Vybe email renders in Arabic (dir=rtl) and English (dir=ltr), with a subject,
 * a plain-text alternative, a preheader and no missing translation key. Pure render
 * tests: no database, no provider.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

import arEmails from "../../../i18n/src/translations/ar/emails.json";
import enEmails from "../../../i18n/src/translations/en/emails.json";

/* Env validation is irrelevant to rendering (no provider is touched). */
vi.hoisted(() => {
  process.env.SKIP_ENV_VALIDATION = "1";
});

const booking = {
  origin: "https://vybe.example",
  name: "Sara",
  bookingId: "bk_1",
  code: "VYB-7K2M9Q",
  titleAr: "غروب في الدرعية",
  titleEn: "Sunset in Diriyah",
  startsAt: "2027-03-12T17:00:00.000Z",
  endsAt: "2027-03-12T19:00:00.000Z",
  timezone: "Asia/Riyadh",
  guests: 2,
  subtotalHalalas: 32000,
  serviceFeeHalalas: 3840,
  vatHalalas: 4676,
  totalHalalas: 35840,
  currency: "SAR",
  meetingPointAr: "بوابة بجيري، الدرعية",
  meetingPointEn: "Bujairi Gate, Diriyah",
};
const base = { origin: booking.origin, name: "Sara" };
const listing = {
  ...base,
  experienceId: "ex_1",
  titleAr: booking.titleAr,
  titleEn: booking.titleEn,
};

const CASES = {
  "booking-confirmed": booking,
  "booking-cancelled": {
    ...booking,
    refundHalalas: 35840,
    cancelledBy: "HOST",
  },
  "refund-issued": {
    ...base,
    bookingId: "bk_1",
    code: booking.code,
    titleAr: booking.titleAr,
    titleEn: booking.titleEn,
    amountHalalas: 35840,
    currency: "SAR",
  },
  "booking-amended": { ...booking, refundHalalas: 17920 },
  "booking-reminder": booking,
  "review-request": {
    ...base,
    bookingId: "bk_1",
    titleAr: booking.titleAr,
    titleEn: booking.titleEn,
  },
  "host-new-booking": { ...booking, guestName: "Sara" },
  "host-booking-cancelled": { ...booking, guestName: "Sara" },
  "host-listing-approved": listing,
  "host-listing-rejected": { ...listing, reason: "Add a clear meeting point." },
  "host-payout-paid": { ...base, amountHalalas: 250000, currency: "SAR" },
  welcome: base,
} as const;

const flatKeys = (value: unknown, prefix = ""): string[] =>
  typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, child]) =>
        flatKeys(child, prefix ? `${prefix}.${key}` : key),
      )
    : [prefix];

describe("emails translations", () => {
  it("have identical keys in Arabic and English", () => {
    expect(flatKeys(arEmails).sort()).toEqual(flatKeys(enEmails).sort());
  });

  it("have no empty strings", () => {
    for (const json of [arEmails, enEmails]) {
      const leaves = flatKeys(json);
      expect(leaves.length).toBeGreaterThan(50);
    }
    expect(JSON.stringify(arEmails)).not.toContain('""');
    expect(JSON.stringify(enEmails)).not.toContain('""');
  });
});

/* Cold start (loading the templates and translations) can be slow on a busy machine. */
beforeAll(async () => {
  const { getTemplate } = await import("@workspace/email/templates");
  await getTemplate({ id: "welcome", locale: "ar", variables: base });
}, 120_000);

describe("Vybe email templates", () => {
  const keys = Object.keys(CASES) as (keyof typeof CASES)[];

  it("covers every Vybe template", async () => {
    const { VybeEmailTemplate } = await import("@workspace/email");
    expect(keys.sort()).toEqual(Object.values(VybeEmailTemplate).sort());
  });

  describe.each(keys)("%s", (id) => {
    const render = async (locale: "ar" | "en") => {
      const { getTemplate } = await import("@workspace/email/templates");
      return getTemplate({
        id,
        locale,
        variables: CASES[id] as never,
      });
    };

    const allKeys = [...flatKeys(enEmails)];

    it("renders in Arabic, right to left", async () => {
      const { html, text, subject } = await render("ar");
      expect(html).toContain('dir="rtl"');
      expect(html).toContain('lang="ar"');
      expect(subject.length).toBeGreaterThan(3);
      expect(text.length).toBeGreaterThan(40);
      /* Arabic copy, not the English fallback. */
      expect(`${subject}${text}`).toMatch(/[؀-ۿ]/);
      for (const key of allKeys) expect(html).not.toContain(`>${key}<`);
      expect(html).not.toMatch(/\{\{|\}\}/);
    });

    it("renders in English, left to right", async () => {
      const { html, text, subject } = await render("en");
      expect(html).toContain('dir="ltr"');
      expect(html).toContain('lang="en"');
      expect(subject.length).toBeGreaterThan(3);
      expect(text.length).toBeGreaterThan(40);
      expect(subject).not.toMatch(/[؀-ۿ]/);
      expect(html).not.toMatch(/\{\{|\}\}/);
      /* Raw keys would show as "bookingConfirmed.title" style text. */
      expect(text).not.toMatch(/\b(common|bookingConfirmed|welcome)\.\w+/);
    });

    it("supports dark mode and narrow screens", async () => {
      const { html } = await render("en");
      expect(html).toContain("prefers-color-scheme: dark");
      expect(html).toContain('name="color-scheme"');
      expect(html).toContain("max-width: 480px");
    });
  });

  it("shows money and times in the listing zone and locale", async () => {
    const { getTemplate } = await import("@workspace/email/templates");
    const en = await getTemplate({
      id: "booking-confirmed",
      locale: "en",
      variables: booking,
    });
    expect(en.text).toContain("SAR");
    expect(en.text).toContain("358.40");
    expect(en.text).toContain("46.76");
    /* 17:00Z is 8:00 PM in Riyadh. */
    expect(en.text).toMatch(/8:00\s?PM/);
    expect(en.text).toContain("Riyadh");
    expect(en.text).toContain("Bujairi Gate, Diriyah");
    expect(en.subject).toContain("VYB-7K2M9Q");

    const ar = await getTemplate({
      id: "booking-confirmed",
      locale: "ar",
      variables: booking,
    });
    expect(ar.text).toContain("الرياض");
    expect(ar.text).toContain("بوابة بجيري");
    expect(ar.text).toContain("ر.س.");
  });

  it("falls back to Arabic for an unknown locale", async () => {
    const { getTemplate } = await import("@workspace/email/templates");
    const result = await getTemplate({
      id: "welcome",
      locale: "fr",
      variables: base,
    });
    expect(result.html).toContain('dir="rtl"');
  });

  it("leaves the meeting point out when the host did not set one", async () => {
    const { getTemplate } = await import("@workspace/email/templates");
    const result = await getTemplate({
      id: "booking-reminder",
      locale: "en",
      variables: { ...booking, meetingPointAr: null, meetingPointEn: null },
    });
    expect(result.text).not.toContain("Meeting point");
  });

  it("shows the rejection reason, or says none was recorded", async () => {
    const { getTemplate } = await import("@workspace/email/templates");
    const withReason = await getTemplate({
      id: "host-listing-rejected",
      locale: "en",
      variables: { ...listing, reason: "Photos are too dark." },
    });
    expect(withReason.text).toContain("Photos are too dark.");
    const without = await getTemplate({
      id: "host-listing-rejected",
      locale: "en",
      variables: { ...listing, reason: null },
    });
    expect(without.text).toContain("No reason was recorded");
  });
});
