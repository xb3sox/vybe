/**
 * Settlement — the ONLY code that confirms a booking or applies a paid
 * amendment. It never trusts a redirect, a client or a webhook body: it
 * fetches the payment from the provider, checks amount + currency, then
 * writes the CAPTURE ledger row exactly once (operation key per charge).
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
  refundThroughProvider,
  releaseSeats,
  syncPaymentTotals,
} from "./ledger";
import { getPaymentProvider } from "./provider";

import type { Tx } from "./ledger";
import type { BookingCharge } from "@workspace/db/schema";
import type { FetchedPayment } from "@workspace/payments";

export const SettleOutcome = {
  CONFIRMED: "CONFIRMED",
  AMENDED: "AMENDED",
  PENDING: "PENDING",
  FAILED: "FAILED",
  /** Paid after the hold was gone: captured and refunded in full. */
  REFUNDED_LATE: "REFUNDED_LATE",
  /** Already settled earlier (duplicate webhook / return / retry). */
  UNCHANGED: "UNCHANGED",
} as const;
export type SettleOutcome = (typeof SettleOutcome)[keyof typeof SettleOutcome];

const tripsLink = (bookingId: string) => `/trips/${bookingId}`;

/** Marks a pending charge failed/expired and gives its seats back. */
export const releaseCharge = async (
  tx: Tx,
  charge: BookingCharge,
  status:
    | typeof BookingChargeStatus.FAILED
    | typeof BookingChargeStatus.EXPIRED,
) => {
  const [current] = await tx
    .select()
    .from(booking)
    .where(eq(booking.id, charge.bookingId));
  if (!current) return;

  await tx
    .update(bookingCharge)
    .set({ status, settledAt: new Date() })
    .where(eq(bookingCharge.id, charge.id));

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

const applyPaid = async (
  tx: Tx,
  charge: BookingCharge,
  remote: FetchedPayment,
): Promise<SettleOutcome> => {
  const current = await lockBooking(tx, charge.bookingId);
  const paymentRow = await lockPayment(tx, charge.bookingId);
  if (!current || !paymentRow) throw bookingError("notFound");

  /* Seats are only still held for a charge that was open until now. */
  const wasOpen = charge.status === BookingChargeStatus.PENDING;
  await capture(tx, charge, remote);

  const isInitialOnHold =
    wasOpen &&
    charge.kind === BookingChargeKind.INITIAL &&
    current.status === BookingStatus.PENDING_PAYMENT;
  const isAmendInPlace =
    wasOpen &&
    charge.kind === BookingChargeKind.AMEND &&
    current.status === BookingStatus.CONFIRMED &&
    current.version === charge.bookingVersion;

  if (isInitialOnHold) {
    const [confirmed] = await tx
      .update(booking)
      .set({
        status: BookingStatus.CONFIRMED,
        confirmedAt: new Date(),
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
    return SettleOutcome.CONFIRMED;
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
    return SettleOutcome.AMENDED;
  }

  /* Paid too late (hold expired / booking cancelled / booking changed): give it all back. */
  await syncPaymentTotals(tx, paymentRow);
  const [fresh] = await tx
    .select()
    .from(payment)
    .where(eq(payment.id, paymentRow.id));
  await refundThroughProvider(tx, {
    booking: current,
    payment: fresh ?? paymentRow,
    amountHalalas: charge.amountHalalas,
    provider: getPaymentProvider(),
  });
  await syncPaymentTotals(tx, paymentRow);
  logger.warn("late payment refunded", { chargeId: charge.id });
  return SettleOutcome.REFUNDED_LATE;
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
 * return page, the expiry job or a retry: the charge row lock + status check
 * make every effect happen once.
 */
export const settleCharge = async (
  where: { id: string } | { providerRef: string },
): Promise<{ outcome: SettleOutcome; bookingId: string | null }> => {
  const charge = await findCharge(where);
  if (!charge) return { outcome: SettleOutcome.UNCHANGED, bookingId: null };
  if (!charge.providerRef) {
    return { outcome: SettleOutcome.PENDING, bookingId: charge.bookingId };
  }
  /* PAID is final. EXPIRED/FAILED are re-checked: a payment can still land after the hold. */
  if (charge.status === BookingChargeStatus.PAID) {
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

  if (
    remote.status === ProviderPaymentStatus.PAID &&
    (remote.providerRef !== charge.providerRef ||
      remote.amountHalalas !== charge.amountHalalas ||
      remote.currency !== charge.currency)
  ) {
    logger.error("payment amount mismatch — not confirming", {
      chargeId: charge.id,
    });
    throw bookingError("amountMismatch");
  }

  const [slotRow] = await db
    .select({ slotId: booking.slotId })
    .from(booking)
    .where(eq(booking.id, charge.bookingId));

  const outcome = await db.transaction(async (tx) => {
    /* Lock order: slot → booking → charge. */
    if (slotRow) await lockSlot(tx, slotRow.slotId);
    await lockBooking(tx, charge.bookingId);
    const [locked] = await tx
      .select()
      .from(bookingCharge)
      .where(eq(bookingCharge.id, charge.id))
      .for("update");
    if (!locked || locked.status === BookingChargeStatus.PAID) {
      return SettleOutcome.UNCHANGED;
    }

    if (remote.status === ProviderPaymentStatus.PAID) {
      /* An expired/failed charge that got paid anyway lands in the late-refund branch. */
      return applyPaid(tx, locked, remote);
    }
    if (locked.status !== BookingChargeStatus.PENDING) {
      return SettleOutcome.UNCHANGED;
    }

    await releaseCharge(
      tx,
      locked,
      remote.status === ProviderPaymentStatus.EXPIRED
        ? BookingChargeStatus.EXPIRED
        : BookingChargeStatus.FAILED,
    );
    return SettleOutcome.FAILED;
  });

  return { outcome, bookingId: charge.bookingId };
};
