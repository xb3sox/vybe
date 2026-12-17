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
  BookingRefundKind,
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
  releaseSeats,
  settledTotals,
  syncPaymentTotals,
} from "./ledger";
import {
  openRefundTotal,
  planRefund,
  processRefunds,
  reconcileExternalRefunds,
  resolvePendingRefunds,
} from "./refunds";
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
  /** Refunds confirmed by the provider during this call. */
  refundedHalalas: number;
  /** Owed but not confirmed yet (timeout / provider error): retried by the cron. */
  pendingRefundHalalas: number;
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
 * Cancels one booking. Refunds never run inside the locks:
 * 1. resolve open refund attempts + reconcile refunds made outside Vybe,
 * 2. short locked transaction: status, seats, refund attempts recorded,
 * 3. refunds sent after commit (unresolved ones are retried by the cron).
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
    .select({ slotId: booking.slotId, status: booking.status })
    .from(booking)
    .where(eq(booking.id, input.bookingId));
  if (!snapshot) throw bookingError("notFound");

  if (snapshot.status === BookingStatus.CONFIRMED) {
    await resolvePendingRefunds({ bookingId: input.bookingId });
    await reconcileExternalRefunds(input.bookingId);
  }

  const planned = await db.transaction(async (tx) => {
    const slot = await lockSlot(tx, snapshot.slotId);
    const row = await lockBooking(tx, input.bookingId);
    if (!row || !slot) throw bookingError("notFound");

    const kind = actorKind(input.actor, row, input.system ?? false);
    /* Not yours → 404, so booking ids cannot be probed. */
    if (!kind) throw bookingError("notFound");

    const none = { attemptIds: [] as string[], recordedHalalas: 0, owed: 0 };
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
      return { ...none, status: BookingStatus.EXPIRED };
    }

    if (row.status !== BookingStatus.CONFIRMED) {
      if (input.system) return { ...none, status: row.status };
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

    /* Money still held = settled captures − settled refunds − refunds already owed. */
    const held =
      (await settledTotals(tx, paymentRow.id)).held -
      (await openRefundTotal(tx, row.id));
    /* A slot cancelled by the host/admin owes everyone a full refund, even a guest who cancels in between (#65). */
    const isGuestTier =
      kind === CancelActor.GUEST && slot.status !== SlotStatus.CANCELLED;
    const owed = isGuestTier
      ? guestRefundFor({
          totalHalalas: row.totalHalalas,
          serviceFeeHalalas: row.serviceFeeHalalas,
          startsAt: row.startsAt,
          now,
          /* The policy snapshotted at checkout, never the listing's current one. */
          policy: row.cancellationPolicy,
        })
      : held;
    const refund = Math.max(0, Math.min(owed, held));

    const plan = await planRefund(tx, {
      booking: row,
      payment: paymentRow,
      amountHalalas: refund,
      kind: BookingRefundKind.CANCEL,
    });

    const [cancelled] = await tx
      .update(booking)
      .set({
        status: BookingStatus.CANCELLED,
        cancelledAt: now,
        cancelledById: input.actor.id,
        cancelReason: input.reason ?? null,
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
        email: { refundHalalas: refund, cancelledBy: kind },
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

    return { ...plan, owed: refund, status: BookingStatus.CANCELLED };
  });

  const confirmed = await processRefunds(planned.attemptIds, now);
  const refundedHalalas = planned.recordedHalalas + confirmed;
  return {
    bookingId: input.bookingId,
    status: planned.status,
    refundedHalalas,
    pendingRefundHalalas: Math.max(0, planned.owed - refundedHalalas),
  };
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
  /** Sweep budget: stop after this many bookings or past this epoch ms (the rest stays owed). */
  budget: { maxBookings?: number; deadline?: number } = {},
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
    .orderBy(asc(booking.createdAt))
    .limit(budget.maxBookings ?? 10_000);

  const result: SlotCancelResult = { slotId, cancelled: [], failed: [] };
  for (const { id } of live) {
    if (budget.deadline !== undefined && Date.now() >= budget.deadline) break;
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
export const retryCancelledSlots = async (
  limit = 50,
  budget: { maxBookings?: number; deadline?: number } = {},
) => {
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
  /* Total bookings per invocation, not per slot: a big backlog is finished over several runs. */
  let remaining = budget.maxBookings ?? Number.POSITIVE_INFINITY;
  for (const { slotId } of slots) {
    if (remaining <= 0) break;
    if (budget.deadline !== undefined && Date.now() >= budget.deadline) break;
    const result = await settleCancelledSlot(
      slotId,
      { id: "system", role: UserRole.ADMIN },
      {
        maxBookings: Number.isFinite(remaining) ? remaining : undefined,
        deadline: budget.deadline,
      },
    );
    remaining -= result.cancelled.length + result.failed.length;
    results.push(result);
  }
  return results;
};
