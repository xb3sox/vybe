import "server-only"; // [B22] server-side moderation helpers never reach the client
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { centsToDollars } from "@/lib/api-helpers";

// [R5-A-9/R5-D-7] Shared report-moderation primitives: pending-report dedupe
// lookup + reporter outcome notifications. Live here (not in the routes) so the
// admin resolve/dismiss path and the new admin content-DELETE paths share the
// exact same wording, type and DISTINCT-reporter semantics.

/** db client or an interactive-transaction client — lets callers stay atomic */
type DbClient = Prisma.TransactionClient | typeof db;

/**
 * [R5-A-9] Service-level report dedupe: the caller's still-OPEN ("pending")
 * report on the exact same target, or null. Scope is strictly per
 * (reporter, targetType, targetId) among OPEN reports — a distinct target is
 * never blocked, and re-reporting the same target after it was RESOLVED or
 * DISMISSED is allowed (the outcome was already delivered).
 */
export async function findOpenReport(
  reporterId: string,
  targetType: string,
  targetId: string
): Promise<{ id: string } | null> {
  return db.report.findFirst({
    where: { reporterId, targetType, targetId, status: "OPEN" },
    select: { id: true },
  });
}

const REPORTER_OUTCOME_COPY = {
  RESOLVED: (kind: string) => ({
    title: "Report resolved",
    body: `Thanks for reporting this ${kind}; our team reviewed it and took action.`,
  }),
  DISMISSED: (kind: string) => ({
    title: "Report reviewed",
    body: `Thanks for reporting this ${kind}; our team reviewed it and nothing breaks the rules. It stays up.`,
  }),
  REMOVED: (kind: string) => ({
    title: "Reported content removed",
    body: `The ${kind} you reported was removed by our moderation team. Thanks for helping keep VYBE safe.`,
  }),
} as const;

export type ReporterOutcome = keyof typeof REPORTER_OUTCOME_COPY;

/**
 * [R5-A-9] Notify every DISTINCT user who has a pending (OPEN) report on the
 * target — plus any extra reporters the caller passes (e.g. the report that
 * was JUST actioned and is no longer OPEN at call time). One ADMIN-type
 * notification per reporter (never one per report), wording per outcome.
 * Pass `tx` to run inside the caller's transaction (the admin DELETE paths do;
 * the resolve/dismiss PATCH calls it best-effort after its state transition).
 * Returns the number of reporters notified.
 */
export async function notifyReportersOfOutcome(
  params: {
    targetType: string;
    targetId: string;
    outcome: ReporterOutcome;
    extraReporterIds?: string[];
  },
  tx?: DbClient
): Promise<number> {
  const client = tx ?? db;
  const pending = await client.report.findMany({
    where: {
      targetType: params.targetType,
      targetId: params.targetId,
      status: "OPEN",
    },
    select: { reporterId: true },
  });
  const reporterIds = [
    ...new Set([
      ...(params.extraReporterIds ?? []),
      ...pending.map((r) => r.reporterId),
    ]),
  ];
  if (reporterIds.length === 0) return 0;

  // "POST" → "post", "REVIEW" → "review", "EXPERIENCE" → "experience", …
  const kind = params.targetType.toLowerCase();
  const { title, body } = REPORTER_OUTCOME_COPY[params.outcome](kind);
  await client.notification.createMany({
    data: reporterIds.map((userId) => ({ userId, type: "ADMIN", title, body })),
  });
  return reporterIds.length;
}

// [B1][A1-1] Shared moderation primitive extracted from
// src/app/api/admin/experiences/[id]/route.ts so that USER-level moderation
// (suspend / demote_host) reuses the exact same auto-cancel semantics for the
// affected listings — per-booking isolated transaction + refund + notifications.

/**
 * Auto-cancel every future CONFIRMED booking on a listing with a full refund.
 *
 * Per-booking work runs sequentially in its own transaction inside a try/catch
 * so one failure never aborts the moderation action itself.
 */
export async function autoCancelFutureBookingsForExperience(
  experienceId: string,
  reason = "Listing removed by platform moderation"
): Promise<void> {
  const now = new Date();
  const futureBookings = await db.booking.findMany({
    // [R35-F4] bounded like the jobs-tick scans (take caps): a prolific host's
    // suspension must not load an unbounded row set into memory.
    take: 500,
    where: {
      experienceId,
      status: "CONFIRMED",
      slot: { startAt: { gt: now } },
    },
    include: { slot: true, payment: true, experience: true },
  });

  for (const booking of futureBookings) {
    try {
      await db.$transaction(async (tx) => {
        // ---------- concurrency guard: only one cancellation can win ----------
        const cancelled = await tx.booking.updateMany({
          where: { id: booking.id, status: "CONFIRMED" },
          data: {
            status: "CANCELLED",
            cancelledAt: now,
            cancelReason: reason,
          },
        });
        if (cancelled.count === 1) {
          // release the spots back, clamped to capacity (skip slots that were
          // cancelled themselves — their counters are frozen)
          const slot = await tx.availability.findUnique({ where: { id: booking.slot.id } });
          if (slot && slot.status !== "CANCELLED") {
            await tx.availability.update({
              where: { id: slot.id },
              data: {
                spotsLeft: Math.min(slot.spotsTotal, slot.spotsLeft + booking.guests),
                ...(slot.status === "FULL" ? { status: "OPEN" } : {}),
              },
            });
          }

          await tx.experience.updateMany({
            where: { id: experienceId, bookingCount: { gt: 0 } },
            data: { bookingCount: { decrement: 1 } },
          });

          if (booking.payment) {
            await tx.payment.update({
              where: { bookingId: booking.id },
              data: { refundCents: booking.totalCents, status: "REFUNDED" },
            });
          }
          await tx.booking.update({
            where: { id: booking.id },
            data: { refundCents: booking.totalCents },
          });

          // notify both parties (amount in wire dollars)
          await tx.notification.createMany({
            data: [
              {
                userId: booking.guestId,
                type: "BOOKING_CANCELED",
                title: "Booking cancelled",
                body: `Your booking for "${booking.experience.title}" was cancelled because the listing was removed by platform moderation. A full refund of $${centsToDollars(booking.totalCents).toFixed(2)} has been issued.`,
                link: "/trips",
              },
              {
                userId: booking.hostId,
                type: "BOOKING_CANCELED",
                title: "Booking cancelled",
                body: `Booking ${booking.code} for "${booking.experience.title}" was cancelled due to platform moderation of the listing. The guest received a full refund.`,
                link: "/host", // [R5-A-3] host leg deep-links to the host dashboard
              },
            ],
          });
        }
      });
    } catch (err) {
      // one booking failing must not abort the moderation action
      console.error("[moderation] auto-cancel failed for booking", booking.id, err);
    }
  }
}

/**
 * Round-4 audit [A-F7]: the Availability model declares a CANCELLED state and
 * several guards already read it, but no code path ever wrote it — the state
 * was unreachable and hosts had no way to cancel an entire future slot at
 * once (they had to cancel each booking individually).
 *
 * Guarded transition OPEN|FULL → CANCELLED for a FUTURE slot, then auto-cancel
 * every CONFIRMED booking on it with a full refund (same per-booking isolated
 * transaction + notification semantics as autoCancelFutureBookingsForExperience).
 * Returns the number of bookings cancelled, or null when the slot was not in a
 * cancellable state.
 */
export async function cancelAvailabilitySlot(
  slotId: string,
  reason = "The host cancelled this time slot"
): Promise<number | null> {
  const now = new Date();
  // winner-takes-all: only a future OPEN|FULL slot can transition
  const flipped = await db.availability.updateMany({
    where: { id: slotId, status: { in: ["OPEN", "FULL"] }, startAt: { gt: now } },
    data: { status: "CANCELLED" },
  });
  if (flipped.count === 0) return null;

  const bookings = await db.booking.findMany({
    where: { availabilityId: slotId, status: "CONFIRMED" },
    include: { experience: true, payment: true, slot: { select: { startAt: true } } },
  });

  let cancelledCount = 0;
  for (const booking of bookings) {
    try {
      await db.$transaction(async (tx) => {
        const cancelled = await tx.booking.updateMany({
          where: { id: booking.id, status: "CONFIRMED" },
          data: {
            status: "CANCELLED",
            cancelledAt: now,
            cancelReason: reason,
          },
        });
        if (cancelled.count !== 1) return;
        cancelledCount += 1;

        // full refund (host-initiated cancellation of the whole slot)
        if (booking.payment) {
          await tx.payment.update({
            where: { bookingId: booking.id },
            data: { refundCents: booking.totalCents, status: "REFUNDED" },
          });
        }
        await tx.booking.update({
          where: { id: booking.id },
          data: { refundCents: booking.totalCents },
        });

        // bookingCount mirrors every other cancel path
        await tx.experience.updateMany({
          where: { id: booking.experienceId, bookingCount: { gt: 0 } },
          data: { bookingCount: { decrement: 1 } },
        });

        await tx.notification.create({
          data: {
            userId: booking.guestId,
            type: "BOOKING_CANCELED",
            title: "Booking cancelled",
            body: `Your booking for "${booking.experience.title}" was cancelled because the host cancelled this time slot. A full refund of $${centsToDollars(booking.totalCents).toFixed(2)} has been issued.`,
            link: "/trips",
          },
        });
      });
    } catch (err) {
      console.error("[moderation] slot-cancel failed for booking", booking.id, err);
    }
  }

  // Round-4 quality gate: one host summary notification (not one per booking),
  // worded with the ACTUAL number cancelled — per-booking failures can never
  // make the message overstate.
  if (bookings.length > 0) {
    try {
      const first = bookings[0];
      await db.notification.create({
        data: {
          userId: first.hostId,
          type: "BOOKING_CANCELED",
          title: "Slot cancelled",
          body: `You cancelled the ${formatSlotLabel(first.slot.startAt)} slot for "${first.experience.title}". ${cancelledCount} booking(s) were cancelled and fully refunded.`,
          link: "/host",
        },
      });
    } catch (err) {
      console.error("[moderation] slot-cancel host notification failed", err);
    }
  }
  return cancelledCount;
}

function formatSlotLabel(startAt: Date): string {
  return startAt.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}
