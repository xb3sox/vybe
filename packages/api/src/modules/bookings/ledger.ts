/**
 * Low-level, transaction-scoped helpers shared by checkout, settlement,
 * cancellation, amendment and expiry.
 *
 * CANONICAL LOCK ORDER (every money path; a later lock only after the earlier ones):
 *   user → slot → listing → booking → charge / refund attempt → payment
 *        → host_balance → payout / host_earning_adjustment
 * - user: account rows (checkout `lockActiveAccounts`, suspension, role change).
 * - listing: checkout takes it FOR SHARE after the slot; listing writers lock the
 *   listing alone (never a slot); moderation locks listings in ascending id.
 * - booking is the serialisation point: completion, cancel, amend, settle and expiry
 *   lock it FOR UPDATE; refund-ledger transactions FOR NO KEY UPDATE
 *   (`lockBookingForRefund`) BEFORE the payment, because a REFUND row touches the
 *   booking. Under the booking lock, charge and payment may come in either order.
 * - host_balance (`lockHostBalance`) comes after the payment (refund → host debit);
 *   payout and adjustment rows only under it. A host credit takes host_balance and
 *   then only the booking's KEY SHARE (FK check), which no refund-path lock blocks.
 * - Known, safe exception: `ensureProviderPayment` locks one charge, nothing else.
 */
import { and, eq, sql } from "@workspace/db";
import {
  availabilitySlot,
  booking,
  moneyMovement,
  notification,
  payment,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { PaymentStatus, SlotStatus } from "@workspace/shared/constants";

import { enqueueBookingEmail } from "../jobs/enqueue";

import type { BookingEmailExtra } from "../jobs/enqueue";
import type { Booking, Payment } from "@workspace/db/schema";
import type { NotificationType } from "@workspace/shared/constants";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Provider name written on seeded (simulated) payments. */
export const SANDBOX_PROVIDER = "sandbox";

export const lockSlot = async (tx: Tx, slotId: string) => {
  const [row] = await tx
    .select()
    .from(availabilitySlot)
    .where(eq(availabilitySlot.id, slotId))
    .for("update");
  return row ?? null;
};

export const lockBooking = async (tx: Tx, bookingId: string) => {
  const [row] = await tx
    .select()
    .from(booking)
    .where(eq(booking.id, bookingId))
    .for("update");
  return row ?? null;
};

export const lockPayment = async (tx: Tx, bookingId: string) => {
  const [row] = await tx
    .select()
    .from(payment)
    .where(eq(payment.bookingId, bookingId))
    .for("update");
  return row ?? null;
};

/**
 * Atomic seat delta. The `seats_left >= n` guard plus the table CHECK make an
 * oversell impossible even under concurrency. Returns false when sold out.
 */
export const reserveSeats = async (tx: Tx, slotId: string, seats: number) => {
  const rows = await tx
    .update(availabilitySlot)
    .set({
      seatsLeft: sql`${availabilitySlot.seatsLeft} - ${seats}`,
      status: sql`CASE WHEN ${availabilitySlot.seatsLeft} - ${seats} = 0 THEN 'FULL'::slot_status ELSE ${availabilitySlot.status} END`,
    })
    .where(
      and(
        eq(availabilitySlot.id, slotId),
        eq(availabilitySlot.status, SlotStatus.OPEN),
        sql`${availabilitySlot.seatsLeft} >= ${seats}`,
      ),
    )
    .returning({ id: availabilitySlot.id });
  return rows.length === 1;
};

/** Gives seats back (capped at capacity); reopens FULL slots, never CANCELLED ones. */
export const releaseSeats = async (tx: Tx, slotId: string, seats: number) => {
  if (seats <= 0) return;
  await tx
    .update(availabilitySlot)
    .set({
      seatsLeft: sql`LEAST(${availabilitySlot.capacity}, ${availabilitySlot.seatsLeft} + ${seats})`,
      status: sql`CASE WHEN ${availabilitySlot.status} = 'FULL' THEN 'OPEN'::slot_status ELSE ${availabilitySlot.status} END`,
    })
    .where(eq(availabilitySlot.id, slotId));
};

/** Settled money for a payment, from the append-only ledger. */
export const settledTotals = async (tx: Tx, paymentId: string) => {
  const [row] = await tx
    .select({
      captured: sql<number>`coalesce(sum(${moneyMovement.amountHalalas}) filter (where ${moneyMovement.type} = 'CAPTURE'), 0)::int`,
      refunded: sql<number>`coalesce(sum(${moneyMovement.amountHalalas}) filter (where ${moneyMovement.type} = 'REFUND'), 0)::int`,
    })
    .from(moneyMovement)
    .where(eq(moneyMovement.paymentId, paymentId));
  const captured = row?.captured ?? 0;
  const refunded = row?.refunded ?? 0;
  return { captured, refunded, held: captured - refunded };
};

/** Payment status derived from settled captures vs settled refunds (never from booking totals). */
export const derivePaymentStatus = (captured: number, refunded: number) => {
  if (captured === 0) return PaymentStatus.PENDING;
  if (refunded >= captured) return PaymentStatus.REFUNDED;
  if (refunded > 0) return PaymentStatus.PARTIALLY_REFUNDED;
  return PaymentStatus.PAID;
};

/** Re-derives the aggregate `payment` row from the ledger. */
export const syncPaymentTotals = async (tx: Tx, paymentRow: Payment) => {
  const totals = await settledTotals(tx, paymentRow.id);
  await tx
    .update(payment)
    .set({
      amountHalalas: Math.max(totals.captured, paymentRow.amountHalalas),
      refundedHalalas: totals.refunded,
      status: derivePaymentStatus(totals.captured, totals.refunded),
    })
    .where(eq(payment.id, paymentRow.id));
  return totals;
};

export const notify = async (
  tx: Tx,
  input: {
    userId: string;
    type: NotificationType;
    booking: Booking;
    link: string;
    /** Facts the matching email needs (refund owed, who cancelled). */
    email?: BookingEmailExtra;
  },
) => {
  await tx.insert(notification).values({
    userId: input.userId,
    type: input.type,
    data: {
      bookingId: input.booking.id,
      code: input.booking.code,
      titleAr: input.booking.titleAr,
      titleEn: input.booking.titleEn,
    },
    link: input.link,
  });
  /* Emails slice (jobs): the matching email goes to the outbox in this same transaction. */
  await enqueueBookingEmail(tx, {
    userId: input.userId,
    type: input.type,
    booking: input.booking,
    extra: input.email,
  });
};
