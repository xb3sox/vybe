import { formatNumber, getDateTimeFormat } from "@workspace/i18n";
import { DEFAULT_TIMEZONE } from "@workspace/shared/constants";

const DAY_MS = 24 * 60 * 60 * 1000;
const FRIDAY = 5;
const SATURDAY = 6;

/** Calendar day (YYYY-MM-DD) of an instant in an IANA zone. */
export const toLocalDay = (
  value: Date | string,
  timeZone: string = DEFAULT_TIMEZONE,
) =>
  getDateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));

const addDays = (day: string, days: number) =>
  new Date(new Date(`${day}T00:00:00Z`).getTime() + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

/**
 * The Gulf weekend (Friday and Saturday) that is running or comes next,
 * as calendar days in Riyadh time. On a Saturday only Saturday is left.
 */
export const getGulfWeekend = (now: Date = new Date()) => {
  const today = toLocalDay(now);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();

  if (weekday === SATURDAY) return { from: today, to: today };

  const from = addDays(today, (FRIDAY - weekday + 7) % 7);

  return { from, to: addDays(from, 1) };
};

/** "3 hours" / "3 ساعات", "2.5 hours", "45 minutes": plural rules come from Intl. */
export const formatDuration = (minutes: number, locale: string) =>
  minutes < 60
    ? formatNumber(minutes, {
        locale,
        style: "unit",
        unit: "minute",
        unitDisplay: "long",
      })
    : formatNumber(Math.round((minutes / 60) * 10) / 10, {
        locale,
        style: "unit",
        unit: "hour",
        unitDisplay: "long",
        maximumFractionDigits: 1,
      });
