import "server-only"; // [B22] background jobs run only inside the Next.js server process
import { db } from "@/lib/db";
import { HOST_SHARE_RATE } from "./constants";
import { formatSlotTimeUTC } from "./time-format";
import { autoCancelFutureBookingsForExperience } from "./moderation";
import {
  reminderWindowFor,
  reminderDedupeWhere,
  buildReminder,
  REMINDER_HORIZON_MS,
} from "./reminders";

// ---------- background jobs ----------
// 1. Auto-complete bookings whose slot has ended (triggers review window + earnings)
// 2. Restore slots that were marked FULL but have space again
// 3. Keep "FULL" slots accurate after cancellations / over-decrements
// 4. [A3-15a] retry moderation auto-cancels whose per-booking transaction failed
// 5. [B-3/R33] pre-event reminders — 24h heads-up + 2h "starting soon" for
//    upcoming CONFIRMED bookings (see sendBookingReminders)

let lastRun = 0;
let running = false;

export async function runJobs(): Promise<void> {
  const now = Date.now();
  if (now - lastRun < 30_000) return; // debounce
  if (running) return;
  running = true;
  try {
    // [A1-11] isolate failures: one broken job must never skip the other
    try {
      await autoCompleteBookings();
    } catch (e) {
      console.error("[jobs] autoCompleteBookings failed:", e);
    }
    try {
      await restoreFullSlots();
    } catch (e) {
      console.error("[jobs] restoreFullSlots failed:", e);
    }
    try {
      await retryModerationCancels();
    } catch (e) {
      console.error("[jobs] retryModerationCancels failed:", e);
    }
    try {
      await sendBookingReminders();
    } catch (e) {
      console.error("[jobs] sendBookingReminders failed:", e);
    }
    lastRun = Date.now();
  } finally {
    running = false;
  }
}

/**
 * [A3-15a] Moderation auto-cancel retry pass.
 *
 * autoCancelFutureBookingsForExperience (moderation.ts) cancels per booking in
 * an isolated transaction so one failure never aborts the moderation action —
 * which also means a failed booking was silently swallowed until now. Each
 * 60s tick re-scans CONFIRMED bookings on admin-locked listings with a future
 * slot and re-attempts the cancel through the SAME idempotent path
 * (conditional updateMany on status CONFIRMED: an already-cancelled booking is
 * a no-op, so re-running is safe).
 *
 * Scope note: suspendedByAdmin is set ONLY by admin actions (reject/pause/
 * suspend/demote, see admin routes) — a host editing their listing requeues it
 * to PENDING without touching the flag, so legitimate host-side pauses never
 * cancel guest bookings here. Failure-isolated like every other tick job.
 */
async function retryModerationCancels(): Promise<void> {
  const stale = await db.booking.findMany({
    where: {
      status: "CONFIRMED",
      slot: { startAt: { gt: new Date() } },
      experience: { suspendedByAdmin: true },
    },
    select: { experienceId: true },
    distinct: ["experienceId"],
    take: 20, // bound the per-tick work; the next tick picks up the rest
  });
  for (const { experienceId } of stale) {
    try {
      await autoCancelFutureBookingsForExperience(experienceId);
    } catch (e) {
      console.error("[jobs] moderation-cancel retry failed:", experienceId, e);
    }
  }
}

/**
 * [B-3/R33] Pre-event reminders.
 *
 * Guests only learn a booking is real by memory today (backlog B-3). Every
 * tick this pass scans CONFIRMED bookings whose slot starts within the next
 * 24h (nearest-first, take-bounded like every other pass) and, per booking,
 * sends at most two reminders over its lifetime:
 *   - a 24h heads-up when the lead first drops to ≤ 24h (and still > 2h), and
 *   - a 2h "starting soon" when the lead drops to ≤ 2h.
 * Window math, dedupe predicate and notification copy live in the pure
 * src/lib/reminders.ts module (unit-tested there — the pass itself, like
 * autoCompleteBookings, is not an HTTP surface and is verified in browser).
 *
 * Idempotency: check-then-create on (userId, REMINDER, link, title) — link
 * pins the booking, title pins the window. Race-free because this pass is
 * serialized in-process (runJobs `running` flag) against SQLite's single
 * writer. A missed 24h window (server down) never retro-fires — the 2h row
 * still lands when the lead enters 2h. The link routes the bell row into
 * Trips (upcoming tab default); the reminder= query pin is exactly the
 * dedupe key, so each row is per-booking distinct.
 *
 * Guests only by design: host awareness of an upcoming session comes from
 * NEW_BOOKING + the host dashboard (scope disclosed in TASKS R33-1).
 */
async function sendBookingReminders(): Promise<void> {
  const now = Date.now();
  const horizon = new Date(now + REMINDER_HORIZON_MS);
  const candidates = await db.booking.findMany({
    where: {
      status: "CONFIRMED",
      slot: { startAt: { gt: new Date(now), lte: horizon } },
    },
    select: {
      id: true,
      guestId: true,
      experience: { select: { title: true } },
      slot: { select: { startAt: true } },
    },
    orderBy: { slot: { startAt: "asc" } }, // nearest first — bounded work
    take: 200,
  });
  for (const b of candidates) {
    const window = reminderWindowFor(b.slot.startAt.getTime() - now);
    if (!window) continue; // outside horizon safety net — query already bounds it
    const sent = await db.notification.findFirst({
      where: reminderDedupeWhere({
        userId: b.guestId,
        bookingId: b.id,
        window,
      }),
      select: { id: true },
    });
    if (sent) continue;
    await db.notification.create({
      data: buildReminder({
        userId: b.guestId,
        bookingId: b.id,
        window,
        experienceTitle: b.experience.title,
        startAt: b.slot.startAt,
      }),
    });
  }
}

async function autoCompleteBookings(): Promise<void> {
  const now = new Date();
  // only bookings whose slot has already started — oldest first so no booking starves
  // [A3-15b] pre-filtering "slot has ENDED" inside the query is not possible:
  // a slot ends at startAt + experience.durationMins (cross-relation arithmetic
  // on the joined Experience row), which Prisma cannot express, and the
  // Availability model has no endsAt column to filter on. The in-memory
  // continue guard below therefore stays the exact end boundary; the query
  // still bounds work with take:200 and oldest-first ordering.
  const candidates = await db.booking.findMany({
    where: { status: "CONFIRMED", slot: { startAt: { lt: now } } },
    include: { experience: true, slot: true, payment: true },
    orderBy: { slot: { startAt: "asc" } },
    take: 200,
  });

  for (const b of candidates) {
    const endsAt = b.slot.startAt.getTime() + b.experience.durationMins * 60_000;
    if (endsAt > now.getTime()) continue;

    await db.$transaction(async (tx) => {
      // conditional transition — a concurrent run/request may have completed it already
      const done = await tx.booking.updateMany({
        where: { id: b.id, status: "CONFIRMED" },
        data: { status: "COMPLETED" },
      });
      if (done.count === 0) return;

      // host earnings become payable.
      // Round-4 audit [A-F6]: the notification announces the PER-BOOKING
      // rounded share while the payout balance aggregates Σ(totalCents) ×
      // rate and rounds once — Σ(per-booking rounded) ≠ round(Σ).
      // [T2] in integer cents this divergence is DELIBERATE and preserved:
      // this job rounds the 88% share per booking, while the aggregate
      // balance math (hostShareCents over ΣtotalCents) rounds once at the
      // balance boundary — the "≈" wording keeps the message honest without
      // changing the balance math.
      const hostShare = Math.round(b.totalCents * HOST_SHARE_RATE);
      await tx.notification.createMany({
        data: [
          {
            userId: b.guestId,
            type: "COMPLETION",
            title: "How was it?",
            body: `"${b.experience.title}" (${formatSlotTimeUTC(b.slot.startAt)}) is complete. Leave a review for the host and other explorers.`,
            link: `/trips?review=${b.id}`,
          },
          {
            userId: b.hostId,
            type: "COMPLETION",
            title: "Experience completed",
            body: `"${b.experience.title}" completed (${formatSlotTimeUTC(b.slot.startAt)}). ≈$${(hostShare / 100).toFixed(2)} added to your balance.`,
            // [R30-4] every other host notification deep-links into /host;
            // without this the bell row dead-ended into the misleading
            // "no longer available" toast
            link: "/host",
          },
        ],
      });
    });
  }
}

async function restoreFullSlots(): Promise<void> {
  // symmetric slot-status repair, both directions in two conditional updates:
  // FULL slots that somehow have space left are reopened…
  await db.availability.updateMany({
    where: { status: "FULL", spotsLeft: { gt: 0 } },
    data: { status: "OPEN" },
  });
  // …and OPEN slots with nothing left are marked FULL
  await db.availability.updateMany({
    where: { status: "OPEN", spotsLeft: { lte: 0 } },
    data: { status: "FULL" },
  });
}
