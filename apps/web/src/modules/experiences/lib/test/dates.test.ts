import { describe, expect, it, vi } from "vitest";

import { getGulfWeekend, toLocalDay } from "../dates";

/* The i18n barrel pulls in React components; dates.ts needs only these. */
vi.mock("@workspace/i18n", () => ({
  formatNumber: String,
  getDateTimeFormat: (locale: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, options),
}));

/* 2026-12-02 is a Wednesday. */
describe("getGulfWeekend (#74)", () => {
  it.each([
    ["Wednesday", "2026-12-02T09:00:00Z", "2026-12-04", "2026-12-05"],
    ["Thursday", "2026-12-03T09:00:00Z", "2026-12-04", "2026-12-05"],
    ["Friday", "2026-12-04T09:00:00Z", "2026-12-04", "2026-12-05"],
    ["Saturday", "2026-12-05T09:00:00Z", "2026-12-05", "2026-12-05"],
    ["Sunday", "2026-12-06T09:00:00Z", "2026-12-11", "2026-12-12"],
  ])("on a %s is the coming Friday and Saturday only", (_, now, from, to) => {
    expect(getGulfWeekend(new Date(now))).toEqual({ from, to });
  });

  it("counts days in Riyadh time, not UTC", () => {
    /* Thursday 22:00 UTC is already Friday 01:00 in Riyadh. */
    expect(getGulfWeekend(new Date("2026-12-03T22:00:00Z"))).toEqual({
      from: "2026-12-04",
      to: "2026-12-05",
    });
    /* Saturday 21:30 UTC is Sunday in Riyadh: the next weekend. */
    expect(getGulfWeekend(new Date("2026-12-05T21:30:00Z"))).toEqual({
      from: "2026-12-11",
      to: "2026-12-12",
    });
  });

  it("reads the calendar day in the venue's zone", () => {
    const instant = "2026-12-03T20:30:00Z";
    expect(toLocalDay(instant, "Asia/Riyadh")).toBe("2026-12-03");
    expect(toLocalDay(instant, "Asia/Dubai")).toBe("2026-12-04");
  });
});
