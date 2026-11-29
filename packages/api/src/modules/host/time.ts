/**
 * Calendar maths in the LISTING's time zone (default Asia/Riyadh). Pure and
 * client-safe: hosts type a local day + time, the server stores the instant.
 */
import { DEFAULT_TIMEZONE } from "@workspace/shared/constants";

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

export const FRIDAY = 5;
export const SATURDAY = 6;

/** A real calendar day (rejects 2026-02-30). */
export const isDay = (value: string) => {
  if (!ISO_DAY.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};

export const isClock = (value: string) => CLOCK.test(value);

/** Offset of `timeZone` from UTC at `instant`, in milliseconds. */
const offsetAt = (instant: number, timeZone: string) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instant));
  const part = (type: string) =>
    Number(parts.find((entry) => entry.type === type)?.value ?? 0);
  const wall = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );

  return wall - Math.floor(instant / 1000) * 1000;
};

/** The instant at which the wall clock in `timeZone` reads `day` `time`. */
export const zonedTimeToUtc = (
  day: string,
  time: string,
  timeZone: string = DEFAULT_TIMEZONE,
) => {
  const wall = new Date(`${day}T${time}:00.000Z`).getTime();
  const first = wall - offsetAt(wall, timeZone);
  /* Second pass settles days on which the offset changes (no-op for Riyadh). */
  return new Date(wall - offsetAt(first, timeZone));
};

/** Calendar day (YYYY-MM-DD) of an instant in an IANA zone. */
export const localDayOf = (
  value: Date | string,
  timeZone: string = DEFAULT_TIMEZONE,
) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));

/** Wall-clock HH:mm of an instant in an IANA zone. */
export const localClockOf = (
  value: Date | string,
  timeZone: string = DEFAULT_TIMEZONE,
) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));

export const addDays = (day: string, days: number) =>
  new Date(new Date(`${day}T00:00:00.000Z`).getTime() + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

/** 0 = Sunday … 6 = Saturday, for a calendar day. */
export const weekdayOf = (day: string) =>
  new Date(`${day}T00:00:00.000Z`).getUTCDay();

export const daysBetween = (from: string, to: string) =>
  Math.round(
    (new Date(`${to}T00:00:00.000Z`).getTime() -
      new Date(`${from}T00:00:00.000Z`).getTime()) /
      DAY_MS,
  );

/** The Gulf weekend is Friday and Saturday. */
export const isGulfWeekend = (day: string) => {
  const weekday = weekdayOf(day);
  return weekday === FRIDAY || weekday === SATURDAY;
};

export interface SlotRepeat {
  /** 0 = Sunday … 6 = Saturday. */
  weekdays: number[];
  /** Last day (inclusive). */
  until: string;
}

/** The calendar days one "add sessions" request covers, in order. */
export const expandSlotDays = (date: string, repeat?: SlotRepeat) => {
  if (!repeat) return [date];

  const total = daysBetween(date, repeat.until);
  const days: string[] = [];
  for (let offset = 0; offset <= total; offset += 1) {
    const day = addDays(date, offset);
    if (repeat.weekdays.includes(weekdayOf(day))) days.push(day);
  }

  return days;
};
