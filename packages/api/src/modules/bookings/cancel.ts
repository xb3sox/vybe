/**
 * ONE cancellation path for every caller (guest, host, admin, slot
 * cancellation, moderation). Refunds go through the provider and are written
 * to the ledger as immutable REFUND rows; the payment status is derived from
 * settled captures vs settled refunds on locked current state (#64).
 */
import { and, asc, eq, inArray } from "@workspace/db";
import {
  availabilitySlot,
  booking,
  bookingCharge,
  experience,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { guestRefundFor } from "@workspace/payments/pricing";
import {
  BookingChargeKind,
  BookingChargeStatus,
  BookingStatus,
  NotificationType,
  SlotStatus,
  UserRole,
} from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { bookingError } from "./errors";
import {
  lockBooking,
  lockPayment,
  lockSlot,
  notify,
  refundThroughProvider,
  releaseSeats,
  settledTotals,
  syncPaymentTotals,
} from "./ledger";
import { getPaymentProvider } from "./provider";
import { releaseCharge } from "./settle";

import type { Tx } from "./ledger";

export const CancelActor = {
  GUEST: "GUEST",
  HOST: "HOST",
  ADMIN: "ADMIN",
  /** Slot or listing cancelled by host/admin/moderation: full refund, any time before completion. */
  SYSTEM: "SYSTEM",
} as const;
export type CancelActor = (typeof CancelActor)[keyof typeof CancelActor];

export interface Actor {
  id: string;
  role: string;
}

/** What the actor is allowed to do to this booking, or null. */
const actorKind = (
  actor: Actor,
  row: { guestId: string; hostId: string },
  system: boolean,
): CancelActor | null => {
  if (system) return CancelActor.SYSTEM;
  if (row.guestId === actor.id) return CancelActor.GUEST;
  if (actor.role === UserRole.ADMIN) return CancelActor.ADMIN;
  if (row.hostId === actor.id) return CancelActor.HOST;
  return null;
};

export interface CancelResult {
  bookingId: string;
  status: string;
  refundedHalalas: number;
}

const expirePendingAmendments = async (tx: Tx, bookingId: string) => {
  const pending = await tx
    .select()
    .from(bookingCharge)
    .where(
      and(
        eq(bookingCharge.bookingId, bookingId),
        eq(bookingCharge.kind, BookingChargeKind.AMEND),
        eq(bookingCharge.status, BookingChargeStatus.PENDING),
      ),
    )
    .for("update");
  for (const charge of pending) {
    await releaseCharge(tx, charge, BookingChargeStatus.EXPIRED);
  }
};

/**
 * Cancels one booking inside a transaction with the slot + booking locked.
 * `system` = slot/listing cancellation (full refund, no ownership check).
 */
export const cancelBooking = async (input: {
  bookingId: string;
  actor: Actor;
  reason?: string;
  system?: boolean;
  now?: Date;
}): Promise<CancelResult> => {
  const now = input.now ?? new Date();
  const [snapshot] = await db
    .select({ slotId: booking.slotId })
    .from(booking)
    .where(eq(booking.id, input.bookingId));
  if (!snapshot) throw bookingError("notFound");

  return db.transaction(async (tx) => {
    await lockSlot(tx, snapshot.slotId);
    const row = await lockBooking(tx, input.bookingId);
    if (!row) throw bookingError("notFound");

    const kind = actorKind(input.actor, row, input.system ?? false);
    /* Not yours → 404, so booking ids cannot be probed. */
    if (!kind) throw bookingError("notFound");

    if (row.status === BookingStatus.PENDING_PAYMENT) {
      const charges = await tx
        .select()
        .from(bookingCharge)
        .where(
          and(
            eq(bookingCharge.bookingId, row.id),
            eq(bookingCharge.status, BookingChargeStatus.PENDING),
          ),
        )
        .for("update");
      for (const charge of charges) {
        await releaseCharge(tx, charge, BookingChargeStatus.EXPIRED);
      }
      return {
        bookingId: row.id,
        status: BookingStatus.EXPIRED,
        refundedHalalas: 0,
      };
    }

    if (row.status !== BookingStatus.CONFIRMED) {
      if (input.system) {
        return { bookingId: row.id, status: row.status, refundedHalalas: 0 };
      }
      throw bookingError("notCancellable");
    }

    const hasStarted = row.startsAt.getTime() <= now.getTime();
    if (
      hasStarted &&
      (kind === CancelActor.GUEST || kind === CancelActor.HOST)
    ) {
      throw bookingError("tooLate");
    }

    const paymentRow = await lockPayment(tx, row.id);
    if (!paymentRow) throw bookingError("notFound");

    await expirePendingAmendments(tx, row.id);

    const { held } = await settledTotals(tx, paymentRow.id);
    const owed =
      kind === CancelActor.GUEST
        ? guestRefundFor({
            totalHalalas: row.totalHalalas,
            serviceFeeHalalas: row.serviceFeeHalalas,
            startsAt: row.startsAt,
            now,
          })
        : held;
    const refund = Math.min(owed, held);

    const refunded =
      refund > 0
        ? await refundThroughProvider(tx, {
            booking: row,
            payment: paymentRow,
            amountHalalas: refund,
            provider: getPaymentProvider(),
          })
        : 0;

    const [cancelled] = await tx
      .update(booking)
      .set({
        status: BookingStatus.CANCELLED,
        cancelledAt: now,
        cancelledById: input.actor.id,
        cancelReason: input.reason ?? null,
        refundedHalalas: Math.min(
          row.totalHalalas,
          row.refundedHalalas + refunded,
        ),
        version: row.version + 1,
      })
      .where(eq(booking.id, row.id))
      .returning();

    await releaseSeats(tx, row.slotId, row.guests);
    await syncPaymentTotals(tx, paymentRow);

    if (cancelled) {
      await notify(tx, {
        userId: cancelled.guestId,
        type: NotificationType.BOOKING_CANCELLED,
        booking: cancelled,
        link: `/trips/${cancelled.id}`,
      });
      if (kind === CancelActor.GUEST) {
        await notify(tx, {
          userId: cancelled.hostId,
          type: NotificationType.BOOKING_CANCELLED,
          booking: cancelled,
          link: "/host/bookings",
        });
      }
    }

    return {
      bookingId: row.id,
      status: BookingStatus.CANCELLED,
      refundedHalalas: refunded,
    };
  });
};

export interface SlotCancelResult {
  slotId: string;
  cancelled: CancelResult[];
  failed: { bookingId: string; error: string }[];
}

/**
 * Refunds every live booking on a CANCELLED slot, one transaction each, so
 * one failing refund never blocks the others. Re-running it retries only what
 * is still open (the cron does this — see `retryCancelledSlots`).
 */
export const settleCancelledSlot = async (
  slotId: string,
  actor: Actor,
): Promise<SlotCancelResult> => {
  const live = await db
    .select({ id: booking.id })
    .from(booking)
    .where(
      and(
        eq(booking.slotId, slotId),
        inArray(booking.status, [
          BookingStatus.CONFIRMED,
          BookingStatus.PENDING_PAYMENT,
        ]),
      ),
    )
    .orderBy(asc(booking.createdAt));

  const result: SlotCancelResult = { slotId, cancelled: [], failed: [] };
  for (const { id } of live) {
    try {
      result.cancelled.push(
        await cancelBooking({
          bookingId: id,
          actor,
          system: true,
          reason: "SLOT_CANCELLED",
        }),
      );
    } catch (error) {
      logger.error("slot cancellation refund failed", {
        slotId,
        bookingId: id,
      });
      result.failed.push({
        bookingId: id,
        error: error instanceof Error ? error.message || "error" : "error",
      });
    }
  }
  return result;
};

/**
 * Host (own listing) or admin cancels a slot: closes it to sales first
 * (durable), then refunds every booking in full. Failures stay owed and are
 * retried by the cron.
 */
export const cancelSlot = async (input: { slotId: string; actor: Actor }) => {
  await db.transaction(async (tx) => {
    const slot = await lockSlot(tx, input.slotId);
    if (!slot) throw bookingError("notFound");
    const [listing] = await tx
      .select({ hostId: experience.hostId })
      .from(experience)
      .where(eq(experience.id, slot.experienceId));
    const allowed =
      input.actor.role === UserRole.ADMIN || listing?.hostId === input.actor.id;
    if (!allowed) throw bookingError("notFound");

    await tx
      .update(availabilitySlot)
      .set({ status: SlotStatus.CANCELLED })
      .where(eq(availabilitySlot.id, slot.id));
  });

  return settleCancelledSlot(input.slotId, input.actor);
};

/** Cron: finish refunds still owed on cancelled slots. */
export const retryCancelledSlots = async (limit = 50) => {
  const slots = await db
    .selectDistinct({ slotId: booking.slotId })
    .from(booking)
    .innerJoin(availabilitySlot, eq(availabilitySlot.id, booking.slotId))
    .where(
      and(
        eq(availabilitySlot.status, SlotStatus.CANCELLED),
        inArray(booking.status, [
          BookingStatus.CONFIRMED,
          BookingStatus.PENDING_PAYMENT,
        ]),
      ),
    )
    .limit(limit);

  const results: SlotCancelResult[] = [];
  for (const { slotId } of slots) {
    results.push(
      await settleCancelledSlot(slotId, { id: "system", role: UserRole.ADMIN }),
    );
  }
  return results;
};
