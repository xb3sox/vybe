/**
 * Completion. A booking completes only when it is CONFIRMED, its session has
 * ended, its slot is NOT cancelled and money is actually held (a settled,
 * provider-confirmed capture) — so a cancelled slot can never earn (#65).
 * Host balance accrual is the payouts slice's job: it should count COMPLETED
 * bookings whose `payment` has settled captures (see README).
 */
import { and, eq, lte, ne } from "@workspace/db";
import { availabilitySlot, booking } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  BookingStatus,
  NotificationType,
  SlotStatus,
  UserRole,
} from "@workspace/shared/constants";

import { bookingError } from "./errors";
import {
  lockBooking,
  lockPayment,
  lockSlot,
  notify,
  settledTotals,
} from "./ledger";

import type { Actor } from "./cancel";

export const completeBooking = async (input: {
  bookingId: string;
  actor: Actor;
  system?: boolean;
  now?: Date;
}) => {
  const now = input.now ?? new Date();
  const [snapshot] = await db
    .select({ slotId: booking.slotId })
    .from(booking)
    .where(eq(booking.id, input.bookingId));
  if (!snapshot) throw bookingError("notFound");

  return db.transaction(async (tx) => {
    const slot = await lockSlot(tx, snapshot.slotId);
    const row = await lockBooking(tx, input.bookingId);
    if (!slot || !row) throw bookingError("notFound");

    const allowed =
      input.system ||
      input.actor.role === UserRole.ADMIN ||
      row.hostId === input.actor.id;
    if (!allowed) throw bookingError("notFound");

    if (
      row.status !== BookingStatus.CONFIRMED ||
      slot.status === SlotStatus.CANCELLED ||
      /* Only a session that has ENDED: a slot can still be cancelled mid-session. */
      row.endsAt.getTime() > now.getTime()
    ) {
      throw bookingError("notComplete");
    }

    const paymentRow = await lockPayment(tx, row.id);
    const held = paymentRow ? (await settledTotals(tx, paymentRow.id)).held : 0;
    /* Free bookings (total 0) complete without money; paid ones need a settled capture. */
    if (held <= 0 && row.totalHalalas > 0) throw bookingError("notComplete");

    const [completed] = await tx
      .update(booking)
      .set({
        status: BookingStatus.COMPLETED,
        completedAt: now,
        version: row.version + 1,
      })
      .where(eq(booking.id, row.id))
      .returning();
    if (completed) {
      await notify(tx, {
        userId: completed.guestId,
        type: NotificationType.COMPLETION,
        booking: completed,
        link: `/trips/${completed.id}`,
      });
    }
    return completed;
  });
};

/** Cron: complete sessions that have ended. Skips cancelled slots. */
export const completeDueBookings = async (now = new Date(), limit = 200) => {
  const due = await db
    .select({ id: booking.id })
    .from(booking)
    .innerJoin(availabilitySlot, eq(availabilitySlot.id, booking.slotId))
    .where(
      and(
        eq(booking.status, BookingStatus.CONFIRMED),
        lte(booking.endsAt, now),
        ne(availabilitySlot.status, SlotStatus.CANCELLED),
      ),
    )
    .limit(limit);

  let completed = 0;
  for (const { id } of due) {
    try {
      await completeBooking({
        bookingId: id,
        actor: { id: "system", role: UserRole.ADMIN },
        system: true,
        now,
      });
      completed += 1;
    } catch {
      /* Not completable (no settled money, raced with a cancel): leave it. */
    }
  }
  return { completed, scanned: due.length };
};
