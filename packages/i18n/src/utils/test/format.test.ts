import { describe, expect, it } from "vitest";

import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatTime,
} from "../format";

/* 2026-12-31T21:30:00Z = 00:30 on 1 Jan 2027 in Riyadh (UTC+3), 01:30 in Dubai (UTC+4). */
const INSTANT = new Date("2026-12-31T21:30:00Z");

describe("formatMoney", () => {
  it("formats whole halalas amounts without decimals", () => {
    expect(formatMoney(32_000, { locale: "en" })).toMatch(/SAR\s?320$/);
  });

  it("shows two decimals for fractional amounts", () => {
    expect(formatMoney(32_050, { locale: "en" })).toContain("320.50");
  });

  it("uses Latin digits and the riyal symbol in Arabic", () => {
    const value = formatMoney(32_000, { locale: "ar" });

    expect(value).toContain("320");
    expect(value).toMatch(/ر\.س|SAR/);
    expect(value).not.toMatch(/[٠-٩]/);
  });
});

describe("formatNumber", () => {
  it("keeps Latin digits in Arabic", () => {
    expect(formatNumber(1234, { locale: "ar" })).not.toMatch(/[٠-٩]/);
  });
});

describe("dates", () => {
  it("defaults to the Asia/Riyadh zone, not the server zone", () => {
    expect(formatDate(INSTANT, { locale: "en" })).toContain("2027");
    expect(formatTime(INSTANT, { locale: "en", hour12: false })).toContain(
      "00:30",
    );
  });

  it("renders in the listing time zone when one is given", () => {
    expect(
      formatTime(INSTANT, {
        locale: "en",
        timeZone: "Asia/Dubai",
        hour12: false,
      }),
    ).toContain("01:30");
  });

  it("uses the Gregorian calendar and Latin digits in Arabic", () => {
    const value = formatDateTime(INSTANT, { locale: "ar" });

    expect(value).toContain("2027");
    expect(value).not.toMatch(/[٠-٩]/);
  });
});
