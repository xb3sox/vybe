/**
 * Low-level, transaction-scoped helpers shared by checkout, settlement,
 * cancellation, amendment and expiry. Lock order everywhere:
 * slot → booking → charge (listing rows are only read).
 */
import { and, desc, eq, sql } from "@workspace/db";
import {
  availabilitySlot,
  booking,
  bookingCharge,
  moneyMovement,
  notification,
  payment,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  BookingChargeStatus,
  MoneyMovementType,
  PaymentStatus,
  SlotStatus,
} from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { bookingError } from "./errors";

import type { Booking, Payment } from "@workspace/db/schema";
import type { PaymentProvider } from "@workspace/payments";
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

/**
 * Refunds `amount` through the provider, newest charge first, writing one
 * immutable REFUND row per provider operation. Each provider call carries
 * what our ledger already refunded on that charge, so a retry after a crash
 * is detected as a replay instead of refunding twice. Returns the amount the
 * provider actually holds as refunded by this call.
 */
export const refundThroughProvider = async (
  tx: Tx,
  input: {
    booking: Booking;
    payment: Payment;
    amountHalalas: number;
    provider: PaymentProvider;
  },
) => {
  let remaining = input.amountHalalas;
  let refunded = 0;

  const charges = await tx
    .select()
    .from(bookingCharge)
    .where(
      and(
        eq(bookingCharge.bookingId, input.booking.id),
        eq(bookingCharge.status, BookingChargeStatus.PAID),
      ),
    )
    .orderBy(desc(bookingCharge.settledAt))
    .for("update");

  for (const charge of charges) {
    if (remaining <= 0) break;
    if (!charge.providerChargeRef) continue;

    const [row] = await tx
      .select({
        refunded: sql<number>`coalesce(sum(${moneyMovement.amountHalalas}), 0)::int`,
      })
      .from(moneyMovement)
      .where(
        and(
          eq(moneyMovement.type, MoneyMovementType.REFUND),
          eq(moneyMovement.provider, charge.provider),
          eq(moneyMovement.providerRef, charge.providerChargeRef),
        ),
      );
    const already = row?.refunded ?? 0;
    const part = Math.min(remaining, charge.amountHalalas - already);
    if (part <= 0) continue;

    let result;
    try {
      result = await input.provider.refund({
        chargeRef: charge.providerChargeRef,
        amountHalalas: part,
        alreadyRefundedHalalas: already,
      });
    } catch (error) {
      logger.error("booking refund failed", {
        bookingId: input.booking.id,
        chargeId: charge.id,
        error: error instanceof Error ? error.message : "unknown",
      });
      throw bookingError("refundFailed");
    }

    const actual = Math.min(
      result.refundedTotalHalalas - already,
      charge.amountHalalas - already,
    );
    if (actual <= 0) continue;

    await tx.insert(moneyMovement).values({
      type: MoneyMovementType.REFUND,
      paymentId: input.payment.id,
      bookingId: input.booking.id,
      provider: charge.provider,
      providerRef: charge.providerChargeRef,
      currency: charge.currency,
      amountHalalas: actual,
      operationKey: `refund:${charge.id}:${already}`,
    });
    remaining -= actual;
    refunded += actual;
  }

  /* Seeded demo payments have no provider charge: settle them locally, fake provider only. */
  if (
    remaining > 0 &&
    input.payment.provider === SANDBOX_PROVIDER &&
    input.provider.isFake
  ) {
    const totals = await settledTotals(tx, input.payment.id);
    const part = Math.min(remaining, totals.held);
    if (part > 0) {
      await tx.insert(moneyMovement).values({
        type: MoneyMovementType.REFUND,
        paymentId: input.payment.id,
        bookingId: input.booking.id,
        provider: SANDBOX_PROVIDER,
        providerRef: `sandbox_refund_${input.booking.code}`,
        currency: input.payment.currency,
        amountHalalas: part,
        operationKey: `refund:${input.payment.id}:sandbox:${totals.refunded}`,
      });
      remaining -= part;
      refunded += part;
    }
  }

  if (remaining > 0) {
    logger.error("booking refund could not be fully allocated", {
      bookingId: input.booking.id,
      remaining,
    });
    throw bookingError("refundFailed");
  }

  return refunded;
};

export const notify = async (
  tx: Tx,
  input: {
    userId: string;
    type: NotificationType;
    booking: Pick<Booking, "id" | "code" | "titleAr" | "titleEn">;
    link: string;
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
};
