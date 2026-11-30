/**
 * Refunds, in three steps so no provider call ever runs inside the slot /
 * booking locks and no refund is ever sent twice:
 *
 * 1. `planRefund` (inside the caller's short locked transaction) writes one
 *    PENDING `booking_refund` row per provider charge — the money owed, with
 *    the provider's refunded total at that moment (`base`).
 * 2. `processRefunds` (no locks) reads the charge back from the provider,
 *    claims the row (`postedAt`), sends ONE refund request.
 * 3. A short transaction writes the immutable REFUND ledger row.
 *
 * A request that timed out stays PENDING. It is resolved by reading the charge
 * from the provider (`refunded >= base + amount` = done). Provider refunds
 * have no idempotency key, so an ambiguous request (timeout, 5xx) is NEVER
 * re-sent: it is re-read every `REFUND_RETRY_GRACE_MS` and moves to REVIEW
 * (a human) after `REFUND_REVIEW_AFTER_MS`. Only a provider-confirmed refusal
 * (`PaymentErrorCode.REJECTED`: nothing moved) is sent again.
 * Refunds made outside Vybe (provider dashboard) are reconciled into the
 * ledger before anything new is computed.
 */
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "@workspace/db";
import { booking, bookingCharge, bookingRefund } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  BookingChargeStatus,
  BookingRefundKind,
  BookingRefundStatus,
} from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { bookingError } from "./errors";
import { SANDBOX_PROVIDER, settledTotals, syncPaymentTotals } from "./ledger";
import { getPaymentProvider } from "./provider";
import { processRefunds } from "./refund-attempts";
import {
  ledgerRefundedOn,
  lockBookingForRefund,
  lockPaymentRow,
  recordRefund,
  UNSETTLED,
} from "./refund-ledger";

import type { Tx } from "./ledger";
import type { Booking, Payment } from "@workspace/db/schema";

export { processRefunds } from "./refund-attempts";
export {
  openRefundTotal,
  REFUND_RETRY_GRACE_MS,
  REFUND_REVIEW_AFTER_MS,
  REVIEW_RECHECK_MS,
} from "./refund-ledger";

/**
 * Step 1 — inside the caller's locked transaction: record what is owed, per
 * charge (newest first), WITHOUT calling the provider. Returns the attempt ids
 * to pass to `processRefunds` after commit.
 */
export const planRefund = async (
  tx: Tx,
  input: {
    booking: Booking;
    payment: Payment;
    amountHalalas: number;
    kind: BookingRefundKind;
    /** Only refund this charge (late payments). */
    chargeId?: string;
  },
) => {
  const provider = getPaymentProvider();
  let remaining = input.amountHalalas;
  let recordedHalalas = 0;
  const attemptIds: string[] = [];
  if (remaining <= 0) return { attemptIds, recordedHalalas };

  const charges = await tx
    .select()
    .from(bookingCharge)
    .where(
      and(
        eq(bookingCharge.bookingId, input.booking.id),
        eq(bookingCharge.status, BookingChargeStatus.PAID),
        input.chargeId ? eq(bookingCharge.id, input.chargeId) : undefined,
      ),
    )
    .orderBy(desc(bookingCharge.settledAt))
    .for("update");
  const open = new Set(
    (
      await tx
        .select({ chargeId: bookingRefund.chargeId })
        .from(bookingRefund)
        .where(
          and(
            eq(bookingRefund.bookingId, input.booking.id),
            inArray(bookingRefund.status, UNSETTLED),
          ),
        )
    ).map((row) => row.chargeId),
  );

  for (const charge of charges) {
    if (remaining <= 0) break;
    if (!charge.providerChargeRef || open.has(charge.id)) continue;
    const already = await ledgerRefundedOn(
      tx,
      charge.provider,
      charge.providerChargeRef,
    );
    const part = Math.min(remaining, charge.amountHalalas - already);
    if (part <= 0) continue;

    const [attempt] = await tx
      .insert(bookingRefund)
      .values({
        bookingId: input.booking.id,
        paymentId: input.payment.id,
        chargeId: charge.id,
        kind: input.kind,
        provider: charge.provider,
        providerChargeRef: charge.providerChargeRef,
        currency: charge.currency,
        amountHalalas: part,
        baseRefundedHalalas: already,
      })
      .returning({ id: bookingRefund.id });
    if (attempt) attemptIds.push(attempt.id);
    remaining -= part;
  }

  /* Seeded demo payments have no provider charge: settle locally, fake provider only. */
  if (
    remaining > 0 &&
    input.payment.provider === SANDBOX_PROVIDER &&
    provider.isFake
  ) {
    const totals = await settledTotals(tx, input.payment.id);
    recordedHalalas = await recordRefund(tx, {
      paymentId: input.payment.id,
      bookingId: input.booking.id,
      provider: SANDBOX_PROVIDER,
      chargeRef: `sandbox_refund_${input.booking.code}`,
      currency: input.payment.currency,
      amountHalalas: Math.min(remaining, totals.held),
      operationKey: `refund:${input.payment.id}:sandbox:${totals.refunded}`,
    });
    remaining -= recordedHalalas;
    if (input.kind === BookingRefundKind.CANCEL && recordedHalalas > 0) {
      await tx
        .update(booking)
        .set({
          refundedHalalas: sql`LEAST(${booking.totalHalalas}, ${booking.refundedHalalas} + ${recordedHalalas})`,
        })
        .where(eq(booking.id, input.booking.id));
    }
    await syncPaymentTotals(tx, input.payment);
  }

  if (remaining > 0) {
    logger.error("refund could not be allocated to a charge", {
      bookingId: input.booking.id,
      remaining,
    });
    throw bookingError("refundFailed");
  }

  return { attemptIds, recordedHalalas };
};

/** Cron + pre-step of every refund: resolve open attempts (oldest first). */
export const resolvePendingRefunds = async (
  options: {
    bookingId?: string;
    now?: Date;
    limit?: number;
    /** Epoch ms after which no further attempt is started (sweep budget). */
    deadline?: number;
    /** Payout claims: throw `providerUnavailable` when the provider cannot be read. */
    strict?: boolean;
  } = {},
) => {
  const now = options.now ?? new Date();
  const open = await db
    .select({ id: bookingRefund.id })
    .from(bookingRefund)
    .where(
      and(
        /* REVIEW attempts are only re-read (see processOne), never re-sent. */
        inArray(bookingRefund.status, UNSETTLED),
        options.bookingId
          ? eq(bookingRefund.bookingId, options.bookingId)
          : /* The sweep takes only due attempts, earliest due first. */
            or(
              isNull(bookingRefund.nextAttemptAt),
              lte(bookingRefund.nextAttemptAt, now),
            ),
      ),
    )
    .orderBy(
      asc(
        sql`coalesce(${bookingRefund.nextAttemptAt}, ${bookingRefund.createdAt})`,
      ),
    )
    .limit(options.limit ?? 100);
  const confirmed = await processRefunds(
    open.map((row) => row.id),
    now,
    options.deadline,
    options.strict,
  );
  return { attempted: open.length, confirmedHalalas: confirmed };
};

/**
 * Before computing what is still owed: pull refunds made outside Vybe into
 * the ledger (charges without an open attempt). Throws when the provider
 * cannot be read — computing a refund on stale numbers is not safe.
 */
export const reconcileExternalRefunds = async (bookingId: string) => {
  const provider = getPaymentProvider();
  const charges = await db
    .select()
    .from(bookingCharge)
    .where(
      and(
        eq(bookingCharge.bookingId, bookingId),
        eq(bookingCharge.status, BookingChargeStatus.PAID),
      ),
    );
  const open = await db
    .select({ chargeId: bookingRefund.chargeId })
    .from(bookingRefund)
    .where(
      and(
        eq(bookingRefund.bookingId, bookingId),
        inArray(bookingRefund.status, UNSETTLED),
        inArray(
          bookingRefund.chargeId,
          charges.map((charge) => charge.id).concat(["-"]),
        ),
      ),
    );
  const openIds = new Set(open.map((row) => row.chargeId));

  for (const charge of charges) {
    if (!charge.providerChargeRef || openIds.has(charge.id)) continue;
    if (charge.provider !== provider.name) continue;
    let state;
    try {
      state = await provider.fetchCharge(charge.providerChargeRef);
    } catch {
      throw bookingError("providerUnavailable");
    }
    const chargeRef = charge.providerChargeRef;
    await db.transaction(async (tx) => {
      /* Lock order: booking → payment (see `ledger.ts`). */
      await lockBookingForRefund(tx, charge.bookingId);
      const paymentRow = await lockPaymentRow(tx, charge.paymentId);
      /* An attempt planned and sent after the snapshot above shows in the provider's
         total too: its own path ledgers it (re-read after the locks, fresh snapshot). */
      const [opened] = await tx
        .select({ id: bookingRefund.id })
        .from(bookingRefund)
        .where(
          and(
            eq(bookingRefund.chargeId, charge.id),
            inArray(bookingRefund.status, UNSETTLED),
          ),
        )
        .limit(1);
      if (opened) return;
      const ledger = await ledgerRefundedOn(tx, charge.provider, chargeRef);
      const external =
        Math.min(state.refundedHalalas, charge.amountHalalas) - ledger;
      if (external <= 0) return;
      await recordRefund(tx, {
        paymentId: charge.paymentId,
        bookingId: charge.bookingId,
        provider: charge.provider,
        chargeRef,
        currency: charge.currency,
        amountHalalas: external,
        operationKey: `refund:${charge.id}:external:${ledger}`,
      });
      if (paymentRow) await syncPaymentTotals(tx, paymentRow);
    });
  }
};

/** Open attempts that are stuck: in REVIEW, or PENDING and never sent / sent before `olderThan`. */
export const stuckRefundWhere = (olderThan: Date) =>
  or(
    eq(bookingRefund.status, BookingRefundStatus.REVIEW),
    and(
      eq(bookingRefund.status, BookingRefundStatus.PENDING),
      or(isNull(bookingRefund.postedAt), lt(bookingRefund.postedAt, olderThan)),
    ),
  );

/** Open attempts that are stuck (for monitoring / admin). */
export const listStuckRefunds = (olderThan: Date) =>
  db.select().from(bookingRefund).where(stuckRefundWhere(olderThan));
