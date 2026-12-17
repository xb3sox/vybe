/**
 * Party-size change on a confirmed booking (guest or admin), re-priced at the
 * original unit price. Requires the booking version the caller read.
 * - bigger party: extra seats held now + an AMEND charge the guest pays at the
 *   provider; applied only by `settleCharge` once the provider confirms it.
 *   Money still held above the current total (kept by MODERATE / STRICT on an
 *   earlier drop) is credited first; fully covered → applied now, no charge.
 * - smaller party: seats released + the difference owed back; the refund is
 *   recorded under the lock and sent to the provider after commit.
 */
import { and, eq } from "@workspace/db";
import { booking, bookingCharge, experience } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  amendChargeFor,
  amendQuoteFor,
  amendRefundFor,
} from "@workspace/payments/pricing";
import {
  BookingChargeKind,
  BookingChargeStatus,
  BookingRefundKind,
  BookingStatus,
  NotificationType,
  SlotStatus,
  UserRole,
} from "@workspace/shared/constants";

import { assertPayable, holdUntil } from "./checkout";
import { bookingError, isUniqueViolation } from "./errors";
import {
  lockBooking,
  lockPayment,
  lockSlot,
  notify,
  releaseSeats,
  reserveSeats,
  settledTotals,
  syncPaymentTotals,
} from "./ledger";
import { getPaymentProvider } from "./provider";
import {
  openRefundTotal,
  planRefund,
  processRefunds,
  reconcileExternalRefunds,
  resolvePendingRefunds,
} from "./refunds";

import type { Actor } from "./cancel";

export const AmendOutcome = {
  UNCHANGED: "UNCHANGED",
  REFUNDED: "REFUNDED",
  PAYMENT_REQUIRED: "PAYMENT_REQUIRED",
  APPLIED: "APPLIED",
} as const;
export type AmendOutcome = (typeof AmendOutcome)[keyof typeof AmendOutcome];

export interface AmendResult {
  outcome: AmendOutcome;
  bookingId: string;
  deltaHalalas: number;
  /** Refund confirmed by the provider during this call. */
  refundedHalalas: number;
  /** Refund owed but not confirmed yet (retried by the cron). */
  pendingRefundHalalas: number;
  /** Set when the guest must pay the difference at the provider. */
  chargeId: string | null;
}

export const amendBooking = async (input: {
  bookingId: string;
  actor: Actor;
  guests: number;
  version: number;
  now?: Date;
}): Promise<AmendResult> => {
  const now = input.now ?? new Date();
  const [snapshot] = await db
    .select({ slotId: booking.slotId })
    .from(booking)
    .where(eq(booking.id, input.bookingId));
  if (!snapshot) throw bookingError("notFound");

  /* Reconcile with the provider BEFORE computing what is still held. */
  await resolvePendingRefunds({ bookingId: input.bookingId });
  await reconcileExternalRefunds(input.bookingId);

  let planned;
  try {
    planned = await db.transaction(async (tx) => {
      const slot = await lockSlot(tx, snapshot.slotId);
      const row = await lockBooking(tx, input.bookingId);
      if (!row || !slot) throw bookingError("notFound");

      const isGuest = row.guestId === input.actor.id;
      if (!isGuest && input.actor.role !== UserRole.ADMIN) {
        throw bookingError("notFound");
      }
      if (
        row.status !== BookingStatus.CONFIRMED ||
        row.startsAt.getTime() <= now.getTime() ||
        slot.status === SlotStatus.CANCELLED
      ) {
        throw bookingError("notAmendable");
      }
      if (row.version !== input.version) throw bookingError("staleVersion");

      const [pendingAmend] = await tx
        .select({ id: bookingCharge.id })
        .from(bookingCharge)
        .where(
          and(
            eq(bookingCharge.bookingId, row.id),
            eq(bookingCharge.kind, BookingChargeKind.AMEND),
            eq(bookingCharge.status, BookingChargeStatus.PENDING),
          ),
        );
      if (pendingAmend) throw bookingError("amendPending");

      const [listing] = await tx
        .select({
          minGuests: experience.minGuests,
          maxGuests: experience.maxGuests,
        })
        .from(experience)
        .where(eq(experience.id, row.experienceId));
      if (
        !listing ||
        input.guests < listing.minGuests ||
        input.guests > listing.maxGuests
      ) {
        throw bookingError("guestsOutOfRange");
      }

      const base = {
        bookingId: row.id,
        refundedHalalas: 0,
        pendingRefundHalalas: 0,
        chargeId: null,
        attemptIds: [] as string[],
      };
      if (input.guests === row.guests) {
        return { ...base, outcome: AmendOutcome.UNCHANGED, deltaHalalas: 0 };
      }

      const { quote, deltaHalalas } = amendQuoteFor(row, input.guests);
      const paymentRow = await lockPayment(tx, row.id);
      if (!paymentRow) throw bookingError("notFound");
      const held =
        (await settledTotals(tx, paymentRow.id)).held -
        (await openRefundTotal(tx, row.id));
      /* Money kept from an earlier smaller party pays for seats first (#122). */
      const chargeHalalas = amendChargeFor(
        deltaHalalas,
        held - row.totalHalalas,
      );
      /* Before any seat is held: the provider would refuse a tiny difference. */
      assertPayable(chargeHalalas);
      const seatDelta = input.guests - row.guests;
      if (seatDelta > 0 && !(await reserveSeats(tx, slot.id, seatDelta))) {
        throw bookingError("soldOut");
      }

      if (chargeHalalas > 0) {
        const [charge] = await tx
          .insert(bookingCharge)
          .values({
            bookingId: row.id,
            paymentId: paymentRow.id,
            userId: row.guestId,
            kind: BookingChargeKind.AMEND,
            amountHalalas: chargeHalalas,
            currency: row.currency,
            provider: getPaymentProvider().name,
            guests: input.guests,
            newSubtotalHalalas: quote.subtotalHalalas,
            newServiceFeeHalalas: quote.serviceFeeHalalas,
            newTotalHalalas: quote.totalHalalas,
            bookingVersion: row.version,
            holdExpiresAt: holdUntil(now, row.startsAt),
          })
          .returning({ id: bookingCharge.id });
        return {
          ...base,
          outcome: AmendOutcome.PAYMENT_REQUIRED,
          deltaHalalas,
          chargeId: charge?.id ?? null,
        };
      }

      /* Smaller party, a free listing or a bigger one already paid for: apply now. A guest gets
         dropped seats back by the booking's own policy; an admin change refunds the whole
         difference (#122). */
      const owed =
        deltaHalalas >= 0
          ? 0
          : isGuest
            ? amendRefundFor({
                current: row,
                next: quote,
                startsAt: row.startsAt,
                now,
                policy: row.cancellationPolicy,
              })
            : -deltaHalalas;
      const refund = Math.min(owed, Math.max(0, held - quote.totalHalalas));
      const plan = await planRefund(tx, {
        booking: row,
        payment: paymentRow,
        amountHalalas: refund,
        kind: BookingRefundKind.AMEND,
      });

      if (seatDelta < 0) await releaseSeats(tx, slot.id, -seatDelta);
      const [amended] = await tx
        .update(booking)
        .set({
          guests: input.guests,
          subtotalHalalas: quote.subtotalHalalas,
          serviceFeeHalalas: quote.serviceFeeHalalas,
          totalHalalas: quote.totalHalalas,
          version: row.version + 1,
        })
        .where(eq(booking.id, row.id))
        .returning();
      await syncPaymentTotals(tx, paymentRow);
      if (amended) {
        await notify(tx, {
          userId: amended.guestId,
          type: NotificationType.BOOKING_AMENDED,
          booking: amended,
          link: `/trips/${amended.id}`,
          email: { refundHalalas: refund },
        });
      }

      return {
        ...base,
        outcome: refund > 0 ? AmendOutcome.REFUNDED : AmendOutcome.APPLIED,
        deltaHalalas,
        refundedHalalas: plan.recordedHalalas,
        pendingRefundHalalas: refund,
        attemptIds: plan.attemptIds,
      };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw bookingError("amendPending");
    throw error;
  }

  const { attemptIds, ...result } = planned;
  const refundedHalalas =
    result.refundedHalalas + (await processRefunds(attemptIds, now));
  return {
    ...result,
    refundedHalalas,
    pendingRefundHalalas: Math.max(
      0,
      result.pendingRefundHalalas - refundedHalalas,
    ),
  };
};
