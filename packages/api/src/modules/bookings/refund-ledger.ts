/** Refund ledger helpers shared by the refund steps (see `refunds.ts`). */
import { and, eq, inArray, sql } from "@workspace/db";
import {
  booking,
  bookingRefund,
  moneyMovement,
  payment,
} from "@workspace/db/schema";
import {
  BookingRefundStatus,
  MoneyMovementType,
} from "@workspace/shared/constants";

import { enqueueEmail } from "../jobs/enqueue";

import type { Tx } from "./ledger";

/** An unresolved attempt is re-read from the provider no sooner than this. */
export const REFUND_RETRY_GRACE_MS = 10 * 60_000;
/** A sent refund still invisible at the provider after this goes to REVIEW. */
export const REFUND_REVIEW_AFTER_MS = 24 * 60 * 60_000;
/** A REVIEW attempt is re-read (never re-sent) this often, so a late refund still lands. */
export const REVIEW_RECHECK_MS = 60 * 60_000;

/** Attempts that still hold money owed on a charge: open, or parked for a human. */
export const UNSETTLED = [
  BookingRefundStatus.PENDING,
  BookingRefundStatus.REVIEW,
];

export type Reader = Pick<Tx, "select">;

/** Refunds already in OUR ledger for one provider charge. */
export const ledgerRefundedOn = async (
  reader: Reader,
  provider: string,
  chargeRef: string,
) => {
  const [row] = await reader
    .select({
      refunded: sql<number>`coalesce(sum(${moneyMovement.amountHalalas}), 0)::int`,
    })
    .from(moneyMovement)
    .where(
      and(
        eq(moneyMovement.type, MoneyMovementType.REFUND),
        eq(moneyMovement.provider, provider),
        eq(moneyMovement.providerRef, chargeRef),
      ),
    );
  return row?.refunded ?? 0;
};

/** Money still owed by open (unresolved) refund attempts of a booking. */
export const openRefundTotal = async (reader: Reader, bookingId: string) => {
  const [row] = await reader
    .select({
      total: sql<number>`coalesce(sum(${bookingRefund.amountHalalas} - ${bookingRefund.refundedHalalas}), 0)::int`,
    })
    .from(bookingRefund)
    .where(
      and(
        eq(bookingRefund.bookingId, bookingId),
        inArray(bookingRefund.status, UNSETTLED),
      ),
    );
  return row?.total ?? 0;
};

export const lockPaymentRow = async (tx: Tx, paymentId: string) => {
  const [row] = await tx
    .select()
    .from(payment)
    .where(eq(payment.id, paymentId))
    .for("update");
  return row ?? null;
};

/**
 * Every refund-ledger transaction starts here: booking, THEN payment (the
 * lock order in `ledger.ts`). Writing a REFUND row touches the booking (FK
 * check, `refundedHalalas`), so taking the payment first could deadlock with
 * completion / cancellation, which hold the booking and wait for the payment.
 * FOR NO KEY UPDATE, not FOR UPDATE: it still queues behind (and blocks) those
 * writers, but not a host credit holding `host_balance` that only needs the
 * booking's KEY SHARE (the `host_earning` FK check).
 */
export const lockBookingForRefund = async (tx: Tx, bookingId: string) => {
  await tx
    .select({ id: booking.id })
    .from(booking)
    .where(eq(booking.id, bookingId))
    .for("no key update");
};

/** Writes a REFUND row for money the provider already returned (once per state). */
export const recordRefund = async (
  tx: Tx,
  input: {
    paymentId: string;
    bookingId: string;
    provider: string;
    chargeRef: string;
    currency: string;
    amountHalalas: number;
    operationKey: string;
  },
) => {
  if (input.amountHalalas <= 0) return 0;
  const inserted = await tx
    .insert(moneyMovement)
    .values({
      type: MoneyMovementType.REFUND,
      paymentId: input.paymentId,
      bookingId: input.bookingId,
      provider: input.provider,
      providerRef: input.chargeRef,
      currency: input.currency,
      amountHalalas: input.amountHalalas,
      operationKey: input.operationKey,
    })
    .onConflictDoNothing({ target: moneyMovement.operationKey })
    .returning({ id: moneyMovement.id });
  if (inserted.length !== 1) return 0;

  /* Payouts slice: a refund on a booking the host was already credited for
     debits the host in this same transaction (no-op otherwise). Loaded lazily:
     that module reads the ledger through this one. */
  const { applyRefundToHostEarning } = await import("../payouts/adjustments");
  await applyRefundToHostEarning(tx, input.bookingId);

  /* Emails slice (jobs): tell the guest the money went back, same transaction, once per refund row. */
  const [owner] = await tx
    .select({
      guestId: booking.guestId,
      code: booking.code,
      titleAr: booking.titleAr,
      titleEn: booking.titleEn,
    })
    .from(booking)
    .where(eq(booking.id, input.bookingId));
  if (owner) {
    await enqueueEmail(tx, {
      userId: owner.guestId,
      template: "refund-issued",
      data: {
        bookingId: input.bookingId,
        code: owner.code,
        titleAr: owner.titleAr,
        titleEn: owner.titleEn,
        amountHalalas: input.amountHalalas,
        currency: input.currency,
      },
      dedupeKey: `refund-issued:${input.operationKey}`,
    });
  }

  return input.amountHalalas;
};
