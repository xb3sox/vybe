/**
 * Day grouping for the conversation. A "day" is a calendar day in the listing's time zone
 * (default Asia/Riyadh), not the reader's device, so both sides see the same separators.
 */

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** `2026-11-29`-style key of the day an instant falls on in `timeZone`. */
export const dayKey = (value: string | Date, timeZone: string) => {
  let format = dayFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dayFormats.set(timeZone, format);
  }

  return format.format(new Date(value));
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** `today`, `yesterday`, or `date` for anything older. */
export const dayKind = (
  value: string | Date,
  timeZone: string,
  now = new Date(),
) => {
  const key = dayKey(value, timeZone);
  if (key === dayKey(now, timeZone)) return "today" as const;
  if (key === dayKey(new Date(now.getTime() - DAY_MS), timeZone)) {
    return "yesterday" as const;
  }

  return "date" as const;
};
