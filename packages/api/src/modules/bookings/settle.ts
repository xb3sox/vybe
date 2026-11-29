/**
 * Settlement — the ONLY code that confirms a booking or applies a paid
 * amendment. It never trusts a redirect, a client or a webhook body: it
 * fetches the payment from the provider, checks the invoice AND the
 * underlying captured charge (amount, currency, refunds), then writes the
 * CAPTURE ledger row exactly once (operation key per charge). Refunds it owes
 * are recorded under the lock and sent after commit (see refunds.ts).
 */
import { and, eq } from "@workspace/db";
import {
  booking,
  bookingCharge,
  moneyMovement,
  payment,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { ProviderPaymentStatus } from "@workspace/payments";
import {
  BookingChargeKind,
  BookingChargeStatus,
  BookingRefundKind,
  BookingStatus,
  MoneyMovementType,
  NotificationType,
} from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { bookingError } from "./errors";
import {
  lockBooking,
  lockPayment,
  lockSlot,
  notify,
  releaseSeats,
  syncPaymentTotals,
} from "./ledger";
import { getPaymentProvider } from "./provider";
import { planRefund, processRefunds } from "./refunds";

import type { Tx } from "./ledger";
import type { BookingCharge } from "@workspace/db/schema";
import type { FetchedPayment } from "@workspace/payments";

export const SettleOutcome = {
  CONFIRMED: "CONFIRMED",
  AMENDED: "AMENDED",
  PENDING: "PENDING",
  FAILED: "FAILED",
  /** Paid too late / after session start / already refunded: captured and refunded in full. */
  REFUNDED_LATE: "REFUNDED_LATE",
  /** Provider amount/currency does not match: seats released, money left for a human. */
  REVIEW: "REVIEW",
  /** Already settled earlier (duplicate webhook / return / retry). */
  UNCHANGED: "UNCHANGED",
} as const;
export type SettleOutcome = (typeof SettleOutcome)[keyof typeof SettleOutcome];

const tripsLink = (bookingId: string) => `/trips/${bookingId}`;

/** Gives back the seats an open charge was holding (exactly once: conditional on state). */
const releaseHeld = async (tx: Tx, charge: BookingCharge) => {
  const [current] = await tx
    .select()
    .from(booking)
    .where(eq(booking.id, charge.bookingId));
  if (!current) return;

  if (charge.kind === BookingChargeKind.INITIAL) {
    /* Conditional: only a still-pending booking releases its seats (exactly once). */
    const released = await tx
      .update(booking)
      .set({ status: BookingStatus.EXPIRED, holdExpiresAt: null })
      .where(
        and(
          eq(booking.id, current.id),
          eq(booking.status, BookingStatus.PENDING_PAYMENT),
        ),
      )
      .returning({ id: booking.id });
    if (released.length === 1) {
      await releaseSeats(tx, current.slotId, current.guests);
      await tx
        .update(payment)
        .set({ status: "FAILED" })
        .where(eq(payment.id, charge.paymentId));
    }
    return;
  }

  /* AMEND: the extra seats were held on top of the current party. */
  await releaseSeats(tx, current.slotId, charge.guests - current.guests);
};

/** Closes a pending charge (failed / expired / under review) and gives its seats back. */
export const releaseCharge = async (
  tx: Tx,
  charge: BookingCharge,
  status:
    | typeof BookingChargeStatus.FAILED
    | typeof BookingChargeStatus.EXPIRED
    | typeof BookingChargeStatus.REVIEW,
) => {
  await tx
    .update(bookingCharge)
    .set({ status, settledAt: new Date() })
    .where(eq(bookingCharge.id, charge.id));
  await releaseHeld(tx, charge);
};

const capture = async (
  tx: Tx,
  charge: BookingCharge,
  remote: FetchedPayment,
) => {
  await tx
    .insert(moneyMovement)
    .values({
      type: MoneyMovementType.CAPTURE,
      paymentId: charge.paymentId,
      bookingId: charge.bookingId,
      provider: charge.provider,
      providerRef: remote.chargeRef ?? remote.providerRef,
      currency: charge.currency,
      amountHalalas: charge.amountHalalas,
      operationKey: `capture:${charge.id}`,
    })
    .onConflictDoNothing({ target: moneyMovement.operationKey });

  await tx
    .update(bookingCharge)
    .set({
      status: BookingChargeStatus.PAID,
      providerChargeRef: remote.chargeRef ?? remote.providerRef,
      method: remote.method,
      settledAt: new Date(),
    })
    .where(eq(bookingCharge.id, charge.id));
};

interface Applied {
  outcome: SettleOutcome;
  attemptIds: string[];
}

const applyPaid = async (
  tx: Tx,
  charge: BookingCharge,
  remote: FetchedPayment,
  now: Date,
): Promise<Applied> => {
  const current = await lockBooking(tx, charge.bookingId);
  const paymentRow = await lockPayment(tx, charge.bookingId);
  if (!current || !paymentRow) throw bookingError("notFound");

  /* Seats are only still held for a charge that was open until now. */
  const wasOpen = charge.status === BookingChargeStatus.PENDING;
  await capture(tx, charge, remote);

  /* Refunded at the provider before we ever settled it (e.g. by an operator): ledger it. */
  const preRefunded = Math.min(remote.refundedHalalas, charge.amountHalalas);
  if (preRefunded > 0) {
    await tx
      .insert(moneyMovement)
      .values({
        type: MoneyMovementType.REFUND,
        paymentId: charge.paymentId,
        bookingId: charge.bookingId,
        provider: charge.provider,
        providerRef: remote.chargeRef ?? remote.providerRef,
        currency: charge.currency,
        amountHalalas: preRefunded,
        operationKey: `refund:${charge.id}:external:0`,
      })
      .onConflictDoNothing({ target: moneyMovement.operationKey });
  }

  const canApply =
    wasOpen && preRefunded === 0 && current.startsAt.getTime() > now.getTime();
  const isInitialOnHold =
    canApply &&
    charge.kind === BookingChargeKind.INITIAL &&
    current.status === BookingStatus.PENDING_PAYMENT;
  const isAmendInPlace =
    canApply &&
    charge.kind === BookingChargeKind.AMEND &&
    current.status === BookingStatus.CONFIRMED &&
    current.version === charge.bookingVersion;

  if (isInitialOnHold) {
    const [confirmed] = await tx
      .update(booking)
      .set({
        status: BookingStatus.CONFIRMED,
        confirmedAt: now,
        holdExpiresAt: null,
        version: current.version + 1,
      })
      .where(eq(booking.id, current.id))
      .returning();
    await tx
      .update(payment)
      .set({ method: remote.method, providerRef: remote.providerRef })
      .where(eq(payment.id, paymentRow.id));
    await syncPaymentTotals(tx, paymentRow);
    if (confirmed) {
      await notify(tx, {
        userId: confirmed.guestId,
        type: NotificationType.BOOKING_CONFIRMED,
        booking: confirmed,
        link: tripsLink(confirmed.id),
      });
      await notify(tx, {
        userId: confirmed.hostId,
        type: NotificationType.NEW_BOOKING,
        booking: confirmed,
        link: "/host/bookings",
      });
    }
    return { outcome: SettleOutcome.CONFIRMED, attemptIds: [] };
  }

  if (isAmendInPlace) {
    const [amended] = await tx
      .update(booking)
      .set({
        guests: charge.guests,
        subtotalHalalas: charge.newSubtotalHalalas ?? current.subtotalHalalas,
        serviceFeeHalalas:
          charge.newServiceFeeHalalas ?? current.serviceFeeHalalas,
        totalHalalas: charge.newTotalHalalas ?? current.totalHalalas,
        version: current.version + 1,
      })
      .where(eq(booking.id, current.id))
      .returning();
    await syncPaymentTotals(tx, paymentRow);
    if (amended) {
      await notify(tx, {
        userId: amended.guestId,
        type: NotificationType.BOOKING_AMENDED,
        booking: amended,
        link: tripsLink(amended.id),
      });
    }
    return { outcome: SettleOutcome.AMENDED, attemptIds: [] };
  }

  /*
   * Too late (hold gone, session started, booking changed or cancelled) or
   * already refunded at the provider: give back any seats this charge still
   * held, and owe the rest of the charge back (sent after commit).
   */
  if (wasOpen) await releaseHeld(tx, charge);
  await syncPaymentTotals(tx, paymentRow);
  const [fresh] = await tx
    .select()
    .from(booking)
    .where(eq(booking.id, current.id));
  const plan = await planRefund(tx, {
    booking: fresh ?? current,
    payment: paymentRow,
    amountHalalas: charge.amountHalalas - preRefunded,
    kind: BookingRefundKind.LATE,
    chargeId: charge.id,
  });
  logger.warn("late or pre-refunded payment: refunding", {
    chargeId: charge.id,
  });
  return { outcome: SettleOutcome.REFUNDED_LATE, attemptIds: plan.attemptIds };
};

const findCharge = async (where: { id?: string; providerRef?: string }) => {
  const provider = getPaymentProvider();
  const [row] = await db
    .select()
    .from(bookingCharge)
    .where(
      where.id
        ? eq(bookingCharge.id, where.id)
        : and(
            eq(bookingCharge.provider, provider.name),
            eq(bookingCharge.providerRef, where.providerRef ?? ""),
          ),
    );
  return row ?? null;
};

/**
 * Fetch-to-confirm. Safe to call any number of times, from the webhook, the
 * invoice callback, the return page, the expiry job or a retry: the charge
 * row lock + status check make every effect happen once.
 */
export const settleCharge = async (
  where: { id: string } | { providerRef: string },
  now = new Date(),
): Promise<{ outcome: SettleOutcome; bookingId: string | null }> => {
  const charge = await findCharge(where);
  if (!charge) return { outcome: SettleOutcome.UNCHANGED, bookingId: null };
  if (!charge.providerRef) {
    return { outcome: SettleOutcome.PENDING, bookingId: charge.bookingId };
  }
  /* PAID and REVIEW are final. EXPIRED/FAILED are re-checked: a payment can still land after the hold. */
  if (
    charge.status === BookingChargeStatus.PAID ||
    charge.status === BookingChargeStatus.REVIEW
  ) {
    return { outcome: SettleOutcome.UNCHANGED, bookingId: charge.bookingId };
  }

  const remote = await getPaymentProvider().fetchPayment(charge.providerRef);
  const isOpen = charge.status === BookingChargeStatus.PENDING;
  if (
    remote.status === ProviderPaymentStatus.PENDING ||
    (!isOpen && remote.status !== ProviderPaymentStatus.PAID)
  ) {
    return {
      outcome: isOpen ? SettleOutcome.PENDING : SettleOutcome.UNCHANGED,
      bookingId: charge.bookingId,
    };
  }

  /* Paid must match on the invoice AND on the underlying captured charge. */
  const isMismatch =
    remote.status === ProviderPaymentStatus.PAID &&
    (remote.providerRef !== charge.providerRef ||
      remote.amountHalalas !== charge.amountHalalas ||
      remote.currency !== charge.currency ||
      !remote.chargeRef ||
      remote.capturedHalalas !== charge.amountHalalas ||
      remote.chargeCurrency !== charge.currency);

  const [slotRow] = await db
    .select({ slotId: booking.slotId })
    .from(booking)
    .where(eq(booking.id, charge.bookingId));

  const applied = await db.transaction(async (tx): Promise<Applied> => {
    const none = { attemptIds: [] };
    /* Lock order: slot → booking → charge. */
    if (slotRow) await lockSlot(tx, slotRow.slotId);
    await lockBooking(tx, charge.bookingId);
    const [locked] = await tx
      .select()
      .from(bookingCharge)
      .where(eq(bookingCharge.id, charge.id))
      .for("update");
    if (
      !locked ||
      locked.status === BookingChargeStatus.PAID ||
      locked.status === BookingChargeStatus.REVIEW
    ) {
      return { ...none, outcome: SettleOutcome.UNCHANGED };
    }

    if (isMismatch) {
      /* Out of the expiry queue for good; seats go back now, the money waits for a human. */
      logger.error("payment amount mismatch: charge sent to REVIEW", {
        chargeId: locked.id,
      });
      if (locked.status === BookingChargeStatus.PENDING) {
        await releaseCharge(tx, locked, BookingChargeStatus.REVIEW);
      } else {
        await tx
          .update(bookingCharge)
          .set({ status: BookingChargeStatus.REVIEW })
          .where(eq(bookingCharge.id, locked.id));
      }
      return { ...none, outcome: SettleOutcome.REVIEW };
    }

    if (remote.status === ProviderPaymentStatus.PAID) {
      /* An expired/failed charge that got paid anyway lands in the late-refund branch. */
      return applyPaid(tx, locked, remote, now);
    }
    if (locked.status !== BookingChargeStatus.PENDING) {
      return { ...none, outcome: SettleOutcome.UNCHANGED };
    }

    await releaseCharge(
      tx,
      locked,
      remote.status === ProviderPaymentStatus.EXPIRED
        ? BookingChargeStatus.EXPIRED
        : BookingChargeStatus.FAILED,
    );
    return { ...none, outcome: SettleOutcome.FAILED };
  });

  /* Refunds owed by a late payment are sent outside the locks. */
  await processRefunds(applied.attemptIds, now);
  return { outcome: applied.outcome, bookingId: charge.bookingId };
};
