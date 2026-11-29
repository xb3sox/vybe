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
import {
  booking,
  bookingCharge,
  bookingRefund,
  moneyMovement,
  payment,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { isPaymentError, PaymentErrorCode } from "@workspace/payments";
import {
  BookingChargeStatus,
  BookingRefundKind,
  BookingRefundStatus,
  MoneyMovementType,
} from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { enqueueEmail } from "../jobs/enqueue";
import { bookingError } from "./errors";
import { SANDBOX_PROVIDER, settledTotals, syncPaymentTotals } from "./ledger";
import { getPaymentProvider } from "./provider";

import type { Tx } from "./ledger";
import type { Booking, BookingRefund, Payment } from "@workspace/db/schema";

/** An unresolved attempt is re-read from the provider no sooner than this. */
export const REFUND_RETRY_GRACE_MS = 10 * 60_000;
/** A sent refund still invisible at the provider after this goes to REVIEW. */
export const REFUND_REVIEW_AFTER_MS = 24 * 60 * 60_000;
/** A REVIEW attempt is re-read (never re-sent) this often, so a late refund still lands. */
export const REVIEW_RECHECK_MS = 60 * 60_000;

/** Attempts that still hold money owed on a charge: open, or parked for a human. */
const UNSETTLED = [BookingRefundStatus.PENDING, BookingRefundStatus.REVIEW];

type Reader = Pick<Tx, "select">;

/** Refunds already in OUR ledger for one provider charge. */
const ledgerRefundedOn = async (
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

const lockPaymentRow = async (tx: Tx, paymentId: string) => {
  const [row] = await tx
    .select()
    .from(payment)
    .where(eq(payment.id, paymentId))
    .for("update");
  return row ?? null;
};

/** Writes a REFUND row for money the provider already returned (once per state). */
const recordRefund = async (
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

/**
 * Step 3 — short transaction: write what the provider shows for this attempt
 * to the ledger (only the part not recorded before). `final` closes it
 * (SUCCEEDED); otherwise it stays in REVIEW with the rest still owed.
 */
const recordAttempt = async (
  attemptId: string,
  confirmedHalalas: number,
  final: boolean,
) =>
  db.transaction(async (tx) => {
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

const finalize = (attemptId: string, confirmedHalalas: number) =>
  recordAttempt(attemptId, confirmedHalalas, true);

/**
 * Money the provider shows as refunded beyond `base` before we ever sent this
 * attempt (an operator refund in the dashboard): record it, and owe only the rest.
 */
const absorbExternal = async (
  attempt: BookingRefund,
  providerRefunded: number,
) =>
  db.transaction(async (tx) => {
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

/** Step 2 — no locks held. Returns what the provider confirmed for this attempt. */
const processOne = async (attemptId: string, now: Date) => {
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
    return 0; /* Unresolved: try again later. */
  }

  const target = attempt.baseRefundedHalalas + attempt.amountHalalas;
  /* REVIEW is only ever re-read: a late or manual refund lands, nothing is re-sent. */
  if (attempt.postedAt || isReview) {
    if (state.refundedHalalas >= target) {
      return finalize(attempt.id, attempt.amountHalalas);
    }
    if (state.refundedHalalas > attempt.baseRefundedHalalas) {
      /* Only part is visible: ledger that part, keep the rest owed, for a human. */
      logger.error("refund only partly visible at the provider", {
        attemptId: attempt.id,
      });
      return recordAttempt(
        attempt.id,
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
      attempt.id,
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
) => {
  let confirmed = 0;
  for (const id of attemptIds) {
    if (deadline !== undefined && Date.now() >= deadline) break;
    confirmed += await processOne(id, now);
  }
  return confirmed;
};

/** Cron + pre-step of every refund: resolve open attempts (oldest first). */
export const resolvePendingRefunds = async (
  options: {
    bookingId?: string;
    now?: Date;
    limit?: number;
    /** Epoch ms after which no further attempt is started (sweep budget). */
    deadline?: number;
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
      const paymentRow = await lockPaymentRow(tx, charge.paymentId);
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

/** Open attempts that are stuck (for monitoring / admin). */
export const listStuckRefunds = (olderThan: Date) =>
  db
    .select()
    .from(bookingRefund)
    .where(
      or(
        eq(bookingRefund.status, BookingRefundStatus.REVIEW),
        and(
          eq(bookingRefund.status, BookingRefundStatus.PENDING),
          or(
            isNull(bookingRefund.postedAt),
            lt(bookingRefund.postedAt, olderThan),
          ),
        ),
      ),
    );
