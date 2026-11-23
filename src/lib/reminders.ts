// ---------- [B-3/R33] pre-event reminder windows (pure logic) ----------
//
// The jobs tick (src/lib/jobs.ts sendBookingReminders) needs three decisions
// that are pure functions of time and identity, so they live here — importable
// by the test suite WITHOUT the "server-only" guard jobs.ts carries (the same
// split autoCompleteBookings' pure end-boundary logic never got; its pass is
// only browser/dev-log verified). jobs.ts owns every db call; this module owns
// the math and the copy.
//
// Design: two reminder windows per CONFIRMED booking — a ~24h heads-up and a
// ~2h "starting soon". The 2h window takes precedence once the slot is inside
// it (a 90-minute lead fires only the 2h reminder, never a belated 24h one);
// a booking confirmed late (already inside the horizon) still gets its 24h
// reminder on the next tick unless the slot is inside the 2h window. Reminders
// outside the 24h horizon never fire, and once a slot has started the
// auto-complete pass owns the booking lifecycle — reminders stop.

import { formatSlotTimeUTC } from "./time-format";

export const REMINDER_TYPE = "REMINDER" as const;

// the widest window is also the tick pass's query horizon — ONE constant so
// retuning a window can never silently desync the scan bound from the logic
// (reviewer R33 F-1: a duplicated 24h literal would leave a widened window
// unqueried and thus unfireable)
export const REMINDER_HORIZON_MS = 24 * 60 * 60 * 1000;

// lead-time windows, tightest first — reminderWindowFor relies on this order
export const REMINDER_WINDOWS = [
  { key: "2h", leadMs: 2 * 60 * 60 * 1000, title: "Your experience starts soon" },
  { key: "24h", leadMs: REMINDER_HORIZON_MS, title: "Your experience is coming up" },
] as const;

export type ReminderWindowKey = (typeof REMINDER_WINDOWS)[number]["key"];

/**
 * Which reminder a CONFIRMED booking with this lead time still owes.
 * null once the slot started (auto-complete owns it) or beyond the 24h horizon.
 */
export function reminderWindowFor(leadMs: number): ReminderWindowKey | null {
  if (!(leadMs > 0)) return null; // started/ended (NaN/negative included)
  for (const w of REMINDER_WINDOWS) {
    if (leadMs <= w.leadMs) return w.key;
  }
  return null;
}

/** Bell rows route to Trips; the query pins WHICH booking the row is about. */
export function reminderLink(bookingId: string): string {
  return `/trips?reminder=${bookingId}`;
}

export function reminderWindowMeta(window: ReminderWindowKey) {
  return REMINDER_WINDOWS.find((w) => w.key === window)!;
}

/**
 * Dedupe predicate for the tick: a reminder is already sent iff a REMINDER
 * row matches (userId, type, link, title) — link pins the booking, title pins
 * the window, so the 24h and 2h rows coexist and each fires exactly once.
 * Check-then-create is race-free here: the tick is serialized in-process
 * (runJobs `running` flag) against SQLite's single writer.
 */
export function reminderDedupeWhere(args: {
  userId: string;
  bookingId: string;
  window: ReminderWindowKey;
}) {
  return {
    userId: args.userId,
    type: REMINDER_TYPE,
    link: reminderLink(args.bookingId),
    title: reminderWindowMeta(args.window).title,
  };
}

/** Full notification row for the owed reminder (jobs creates it verbatim). */
export function buildReminder(args: {
  userId: string;
  bookingId: string;
  window: ReminderWindowKey;
  experienceTitle: string;
  startAt: Date;
}) {
  const meta = reminderWindowMeta(args.window);
  return {
    userId: args.userId,
    type: REMINDER_TYPE,
    title: meta.title,
    // same UTC slot stamp the COMPLETION bodies use — locale-independent copy
    body: `"${args.experienceTitle}" (${formatSlotTimeUTC(args.startAt)}) — review your meeting point and what to bring.`,
    link: reminderLink(args.bookingId),
  };
}
