/** Steps 2 and 3 of a refund (see `refunds.ts`): send once, read back, ledger. */
import { and, eq, inArray, isNull, sql } from "@workspace/db";
import { booking, bookingRefund } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { isPaymentError, PaymentErrorCode } from "@workspace/payments";
import {
  BookingRefundKind,
  BookingRefundStatus,
} from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { bookingError } from "./errors";
import { syncPaymentTotals } from "./ledger";
import { getPaymentProvider } from "./provider";
import {
  lockBookingForRefund,
  lockPaymentRow,
  recordRefund,
  REFUND_RETRY_GRACE_MS,
  REFUND_REVIEW_AFTER_MS,
  REVIEW_RECHECK_MS,
  UNSETTLED,
} from "./refund-ledger";

import type { BookingRefund } from "@workspace/db/schema";

/**
 * Step 3 — short transaction: write what the provider shows for this attempt
 * to the ledger (only the part not recorded before). `final` closes it
 * (SUCCEEDED); otherwise it stays in REVIEW with the rest still owed.
 */
const recordAttempt = async (
  { id: attemptId, bookingId }: Pick<BookingRefund, "id" | "bookingId">,
  confirmedHalalas: number,
  final: boolean,
) =>
  db.transaction(async (tx) => {
    /* Lock order: booking → attempt → payment (see `ledger.ts`). */
    await lockBookingForRefund(tx, bookingId);
    const [attempt] = await tx
      .select()
      .from(bookingRefund)
      .where(eq(bookingRefund.id, attemptId))
      .for("update");
    if (
      attempt?.status !== BookingRefundStatus.PENDING &&
      attempt?.status !== BookingRefundStatus.REVIEW
    ) {
      return 0;
    }

    const actual = Math.max(
      attempt.refundedHalalas,
      Math.min(confirmedHalalas, attempt.amountHalalas),
    );
    const added = actual - attempt.refundedHalalas;
    const paymentRow = await lockPaymentRow(tx, attempt.paymentId);
    await recordRefund(tx, {
      paymentId: attempt.paymentId,
      bookingId: attempt.bookingId,
      provider: attempt.provider,
      chargeRef: attempt.providerChargeRef,
      currency: attempt.currency,
      amountHalalas: added,
      operationKey: final
        ? `refund:${attempt.id}`
        : `refund:${attempt.id}:seen:${actual}`,
    });
    await tx
      .update(bookingRefund)
      .set(
        final
          ? {
              status: BookingRefundStatus.SUCCEEDED,
              refundedHalalas: actual,
              settledAt: new Date(),
            }
          : {
              status: BookingRefundStatus.REVIEW,
              refundedHalalas: actual,
              nextAttemptAt: new Date(Date.now() + REVIEW_RECHECK_MS),
            },
      )
      .where(eq(bookingRefund.id, attempt.id));
    if (attempt.kind === BookingRefundKind.CANCEL && added > 0) {
      await tx
        .update(booking)
        .set({
          refundedHalalas: sql`LEAST(${booking.totalHalalas}, ${booking.refundedHalalas} + ${added})`,
        })
        .where(eq(booking.id, attempt.bookingId));
    }
    if (paymentRow) await syncPaymentTotals(tx, paymentRow);
    return added;
  });

const finalize = (
  attempt: Pick<BookingRefund, "id" | "bookingId">,
  confirmedHalalas: number,
) => recordAttempt(attempt, confirmedHalalas, true);

/**
 * Money the provider shows as refunded beyond `base` before we ever sent this
 * attempt (an operator refund in the dashboard): record it, and owe only the rest.
 */
const absorbExternal = async (
  attempt: BookingRefund,
  providerRefunded: number,
) =>
  db.transaction(async (tx) => {
    await lockBookingForRefund(tx, attempt.bookingId);
    const [locked] = await tx
      .select()
      .from(bookingRefund)
      .where(eq(bookingRefund.id, attempt.id))
      .for("update");
    if (locked?.status !== BookingRefundStatus.PENDING || locked.postedAt) {
      return locked ?? null;
    }
    const external = providerRefunded - locked.baseRefundedHalalas;
    const paymentRow = await lockPaymentRow(tx, locked.paymentId);
    await recordRefund(tx, {
      paymentId: locked.paymentId,
      bookingId: locked.bookingId,
      provider: locked.provider,
      chargeRef: locked.providerChargeRef,
      currency: locked.currency,
      amountHalalas: external,
      operationKey: `refund:${locked.chargeId}:external:${locked.baseRefundedHalalas}`,
    });
    const covered = Math.min(external, locked.amountHalalas);
    if (locked.kind === BookingRefundKind.CANCEL && covered > 0) {
      await tx
        .update(booking)
        .set({
          refundedHalalas: sql`LEAST(${booking.totalHalalas}, ${booking.refundedHalalas} + ${covered})`,
        })
        .where(eq(booking.id, locked.bookingId));
    }
    const rest = locked.amountHalalas - covered;
    const [updated] = await tx
      .update(bookingRefund)
      .set(
        rest > 0
          ? { amountHalalas: rest, baseRefundedHalalas: providerRefunded }
          : {
              status: BookingRefundStatus.SUCCEEDED,
              refundedHalalas: 0,
              settledAt: new Date(),
            },
      )
      .where(eq(bookingRefund.id, locked.id))
      .returning();
    if (paymentRow) await syncPaymentTotals(tx, paymentRow);
    return updated ?? null;
  });

/** An unresolved attempt is retried by the sweep no sooner than this (so stuck ones never starve newer ones). */
const deferAttempt = async (attemptId: string, now: Date, isReview = false) => {
  await db
    .update(bookingRefund)
    .set({
      nextAttemptAt: new Date(
        now.getTime() + (isReview ? REVIEW_RECHECK_MS : REFUND_RETRY_GRACE_MS),
      ),
    })
    .where(
      and(
        eq(bookingRefund.id, attemptId),
        inArray(bookingRefund.status, UNSETTLED),
      ),
    );
};

/** The provider refused the request (nothing moved): the attempt may be sent again. */
const unpost = async (attemptId: string, postedAt: Date) => {
  await db
    .update(bookingRefund)
    .set({ postedAt: null })
    .where(
      and(
        eq(bookingRefund.id, attemptId),
        eq(bookingRefund.status, BookingRefundStatus.PENDING),
        eq(bookingRefund.postedAt, postedAt),
      ),
    );
};

/** Sent long ago, never confirmed, never visible: out of the sweep, still owed, for a human. */
const sendToReview = async (attemptId: string) => {
  const moved = await db
    .update(bookingRefund)
    .set({
      status: BookingRefundStatus.REVIEW,
      nextAttemptAt: new Date(Date.now() + REVIEW_RECHECK_MS),
    })
    .where(
      and(
        eq(bookingRefund.id, attemptId),
        eq(bookingRefund.status, BookingRefundStatus.PENDING),
      ),
    )
    .returning({ id: bookingRefund.id });
  if (moved.length === 1) {
    logger.error("refund never confirmed by the provider: sent to REVIEW", {
      attemptId,
    });
  }
};

/**
 * Step 2 — no locks held. Returns what the provider confirmed for this attempt.
 * `strict` (payout claims): a provider that cannot be READ is an error, not a
 * "try later" — money must not leave on numbers nobody could check.
 */
const processOne = async (attemptId: string, now: Date, strict = false) => {
  const provider = getPaymentProvider();
  let [attempt] = await db
    .select()
    .from(bookingRefund)
    .where(eq(bookingRefund.id, attemptId));
  if (
    attempt?.status !== BookingRefundStatus.PENDING &&
    attempt?.status !== BookingRefundStatus.REVIEW
  ) {
    return 0;
  }
  const isReview = attempt.status === BookingRefundStatus.REVIEW;

  let state;
  try {
    state = await provider.fetchCharge(attempt.providerChargeRef);
  } catch {
    await deferAttempt(attempt.id, now, isReview);
    if (strict) throw bookingError("providerUnavailable");
    return 0; /* Unresolved: try again later. */
  }

  const target = attempt.baseRefundedHalalas + attempt.amountHalalas;
  /* REVIEW is only ever re-read: a late or manual refund lands, nothing is re-sent. */
  if (attempt.postedAt || isReview) {
    if (state.refundedHalalas >= target) {
      return finalize(attempt, attempt.amountHalalas);
    }
    if (state.refundedHalalas > attempt.baseRefundedHalalas) {
      /* Only part is visible: ledger that part, keep the rest owed, for a human. */
      logger.error("refund only partly visible at the provider", {
        attemptId: attempt.id,
      });
      return recordAttempt(
        attempt,
        state.refundedHalalas - attempt.baseRefundedHalalas,
        false,
      );
    }
    if (isReview || !attempt.postedAt) {
      await deferAttempt(attempt.id, now, true);
      return 0;
    }
    /* Sent, outcome unknown, nothing visible: re-sending could refund twice. Wait, then a human. */
    if (now.getTime() - attempt.postedAt.getTime() >= REFUND_REVIEW_AFTER_MS) {
      await sendToReview(attempt.id);
    } else {
      await deferAttempt(attempt.id, now);
    }
    return 0;
  } else if (state.refundedHalalas > attempt.baseRefundedHalalas) {
    const updated = await absorbExternal(attempt, state.refundedHalalas);
    if (updated?.status !== BookingRefundStatus.PENDING) return 0;
    attempt = updated;
  }

  /* Claim the send: only one worker wins (only a never-sent or refused attempt gets here). */
  const postedAt = new Date();
  const claimed = await db
    .update(bookingRefund)
    .set({ postedAt })
    .where(
      and(
        eq(bookingRefund.id, attempt.id),
        eq(bookingRefund.status, BookingRefundStatus.PENDING),
        isNull(bookingRefund.postedAt),
      ),
    )
    .returning({ id: bookingRefund.id });
  if (claimed.length !== 1) return 0;

  try {
    const result = await provider.refund({
      chargeRef: attempt.providerChargeRef,
      amountHalalas: attempt.amountHalalas,
    });
    return finalize(
      attempt,
      result.refundedTotalHalalas - attempt.baseRefundedHalalas,
    );
  } catch (error) {
    const isRefused =
      isPaymentError(error) && error.paymentCode === PaymentErrorCode.REJECTED;
    logger.error(
      isRefused
        ? "refund refused by the provider"
        : "refund request unresolved",
      {
        attemptId: attempt.id,
        error: error instanceof Error ? error.message : "unknown",
      },
    );
    /* Refused = nothing moved: it may be sent again later. Anything else stays "sent". */
    if (isRefused) await unpost(attempt.id, postedAt);
    await deferAttempt(attempt.id, now);
    return 0;
  }
};

/** Runs attempts after the caller's transaction committed. Returns the confirmed total. */
export const processRefunds = async (
  attemptIds: string[],
  now = new Date(),
  deadline?: number,
  strict = false,
) => {
  let confirmed = 0;
  for (const id of attemptIds) {
    if (deadline !== undefined && Date.now() >= deadline) break;
    confirmed += await processOne(id, now, strict);
  }
  return confirmed;
};
