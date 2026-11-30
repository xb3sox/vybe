/**
 * Balance and payout requests.
 *
 *   available  earned from completed bookings, payable now
 *   reserved   held by the ONE open (PENDING) payout request
 *   paidOut    lifetime total sent
 *   upcoming   estimate for confirmed bookings that have not completed yet
 *
 * A request locks `host_balance` (`SELECT … FOR UPDATE`), so two parallel
 * requests queue up and the second one sees the first. The client key is
 * unique per host (`payout_host_operation_key`): a retry returns the same row.
 *
 * The bank account is frozen onto the request (`payout_destination_snapshot`,
 * same transaction as the reservation): changing the IBAN later never moves a
 * pending transfer. The admin slice settles or rejects a PENDING payout
 * (`moderation/payouts`) and reads the frozen account with
 * `revealPayoutDestination`.
 */
import { and, desc, eq, sql } from "@workspace/db";
import {
  availabilitySlot,
  booking,
  hostBalance,
  hostEarning,
  notification,
  payout,
  payoutDestination,
  payoutDestinationSnapshot,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  BookingStatus,
  DEFAULT_CURRENCY,
  NotificationType,
  PayoutStatus,
  SlotStatus,
} from "@workspace/shared/constants";

import { hostError } from "../host/errors";
import { MIN_PAYOUT_HALALAS } from "../host/schema";
import { decryptIban, encryptIban } from "./crypto";
import {
  accrueHostEarnings,
  hostEarningFor,
  lockHostBalance,
  reconcileRecentEarnings,
} from "./earnings";
import { maskIban, normalizeIban } from "./iban";

import type { Payout } from "@workspace/db/schema";

const toPayoutDto = (row: Payout) => ({
  id: row.id,
  amountHalalas: row.amountHalalas,
  currency: row.currency,
  status: row.status,
  destinationLabel: row.destinationLabel,
  note: row.note,
  createdAt: row.createdAt.toISOString(),
  reviewedAt: row.reviewedAt?.toISOString() ?? null,
});
export type PayoutDto = ReturnType<typeof toPayoutDto>;

/** Masked view of where the host is paid — the only shape that leaves the server. */
export const getPayoutDestination = async (hostId: string) => {
  const [row] = await db
    .select({
      holderName: payoutDestination.holderName,
      ibanLast4: payoutDestination.ibanLast4,
      updatedAt: payoutDestination.updatedAt,
    })
    .from(payoutDestination)
    .where(eq(payoutDestination.hostId, hostId));
  if (!row) return null;

  return {
    holderName: row.holderName,
    label: maskIban(row.ibanLast4),
    updatedAt: row.updatedAt.toISOString(),
  };
};

export const savePayoutDestination = async (
  hostId: string,
  input: { holderName: string; iban: string },
) => {
  const iban = normalizeIban(input.iban);
  const values = {
    holderName: input.holderName,
    ibanCiphertext: encryptIban(iban),
    ibanLast4: iban.slice(-4),
  };
  await db
    .insert(payoutDestination)
    .values({ hostId, ...values })
    .onConflictDoUpdate({ target: payoutDestination.hostId, set: values });

  return getPayoutDestination(hostId);
};

/**
 * Admin slice only: the account THIS payout was requested for (frozen at
 * request time), decrypted. The caller checks the claim and writes the audit
 * row. Never log the result.
 */
export const revealPayoutDestination = async (payoutId: string) => {
  const [row] = await db
    .select()
    .from(payoutDestinationSnapshot)
    .where(eq(payoutDestinationSnapshot.payoutId, payoutId));
  if (!row) return null;

  return { holderName: row.holderName, iban: decryptIban(row.ibanCiphertext) };
};

/** Estimate for confirmed, paid bookings whose session has not completed yet. */
const upcomingEarnings = async (hostId: string) => {
  const rows = await db
    .select({
      subtotalHalalas: booking.subtotalHalalas,
      serviceFeeHalalas: booking.serviceFeeHalalas,
      totalHalalas: booking.totalHalalas,
    })
    .from(booking)
    .innerJoin(availabilitySlot, eq(availabilitySlot.id, booking.slotId))
    .where(
      and(
        eq(booking.hostId, hostId),
        eq(booking.status, BookingStatus.CONFIRMED),
        sql`${availabilitySlot.status} <> ${SlotStatus.CANCELLED}`,
      ),
    )
    .limit(1000);

  return rows.reduce(
    (sum, row) =>
      sum +
      hostEarningFor({ ...row, heldHalalas: row.totalHalalas }).amountHalalas,
    0,
  );
};

export const getEarnings = async (hostId: string) => {
  /* Completed bookings become payable here at the latest. */
  await accrueHostEarnings({ hostId });

  const [balance, payouts, earnings, destination, upcomingHalalas] =
    await Promise.all([
      db
        .select()
        .from(hostBalance)
        .where(
          and(
            eq(hostBalance.hostId, hostId),
            eq(hostBalance.currency, DEFAULT_CURRENCY),
          ),
        ),
      db
        .select()
        .from(payout)
        .where(eq(payout.hostId, hostId))
        .orderBy(desc(payout.createdAt))
        .limit(50),
      db
        .select({
          id: hostEarning.id,
          amountHalalas: hostEarning.amountHalalas,
          feeHalalas: hostEarning.feeHalalas,
          createdAt: hostEarning.createdAt,
          code: booking.code,
          titleAr: booking.titleAr,
          titleEn: booking.titleEn,
          guests: booking.guests,
          startsAt: booking.startsAt,
          timezone: booking.timezone,
        })
        .from(hostEarning)
        .innerJoin(booking, eq(booking.id, hostEarning.bookingId))
        .where(eq(hostEarning.hostId, hostId))
        .orderBy(desc(hostEarning.createdAt))
        .limit(30),
      getPayoutDestination(hostId),
      upcomingEarnings(hostId),
    ]);

  const row = balance[0];
  return {
    currency: DEFAULT_CURRENCY,
    availableHalalas: row?.availableHalalas ?? 0,
    reservedHalalas: row?.reservedHalalas ?? 0,
    paidOutHalalas: row?.paidOutHalalas ?? 0,
    upcomingHalalas,
    minPayoutHalalas: MIN_PAYOUT_HALALAS,
    hasOpenPayout: payouts.some((p) => p.status === PayoutStatus.PENDING),
    destination,
    payouts: payouts.map(toPayoutDto),
    earnings: earnings.map((earning) => ({
      ...earning,
      createdAt: earning.createdAt.toISOString(),
      startsAt: earning.startsAt.toISOString(),
    })),
  };
};
export type EarningsDto = Awaited<ReturnType<typeof getEarnings>>;

/**
 * Reserves money for a payout. One transaction, with the balance row locked:
 * replay check → one open request → minimum → available balance → reserve.
 */
export const requestPayout = async (
  hostId: string,
  input: { amountHalalas: number; idempotencyKey: string },
) => {
  await accrueHostEarnings({ hostId });
  /* Refunds made at the provider are debited before anything is reserved. */
  await reconcileRecentEarnings(hostId);

  return db.transaction(async (tx) => {
    const balance = await lockHostBalance(tx, hostId, DEFAULT_CURRENCY);

    const [replay] = await tx
      .select()
      .from(payout)
      .where(
        and(
          eq(payout.hostId, hostId),
          eq(payout.operationKey, input.idempotencyKey),
        ),
      );
    if (replay) {
      if (replay.amountHalalas !== input.amountHalalas) {
        throw hostError("idempotencyConflict");
      }
      return { ...toPayoutDto(replay), replayed: true };
    }

    const [open] = await tx
      .select({ id: payout.id })
      .from(payout)
      .where(
        and(eq(payout.hostId, hostId), eq(payout.status, PayoutStatus.PENDING)),
      )
      .limit(1);
    if (open) throw hostError("payoutOpen");

    if (input.amountHalalas < MIN_PAYOUT_HALALAS) {
      throw hostError("payoutBelowMinimum");
    }
    if (input.amountHalalas > balance.availableHalalas) {
      throw hostError("payoutExceedsBalance");
    }

    const [destination] = await tx
      .select()
      .from(payoutDestination)
      .where(eq(payoutDestination.hostId, hostId));
    if (!destination) throw hostError("payoutNoDestination");

    /* The CHECK on host_balance is the last line: available can never go below 0. */
    await tx
      .update(hostBalance)
      .set({
        availableHalalas: sql`${hostBalance.availableHalalas} - ${input.amountHalalas}`,
        reservedHalalas: sql`${hostBalance.reservedHalalas} + ${input.amountHalalas}`,
        version: balance.version + 1,
      })
      .where(
        and(
          eq(hostBalance.hostId, hostId),
          eq(hostBalance.currency, DEFAULT_CURRENCY),
        ),
      );

    const [created] = await tx
      .insert(payout)
      .values({
        hostId,
        amountHalalas: input.amountHalalas,
        currency: DEFAULT_CURRENCY,
        destinationLabel: maskIban(destination.ibanLast4),
        operationKey: input.idempotencyKey,
        /* The claim reconciles every earning created up to this time. now() is the
           transaction START (before the balance lock): a credit committed while this
           waited would fund the payout yet look newer. clock_timestamp() is read now,
           after the lock: every earning in the balance read above was committed by a
           credit that held the lock first, and stamped with its own (earlier) start. */
        createdAt: sql`clock_timestamp()`,
      })
      .returning();
    if (!created) throw new Error("payout row was not written");

    /* Freeze where this request goes (still encrypted). */
    await tx.insert(payoutDestinationSnapshot).values({
      payoutId: created.id,
      holderName: destination.holderName,
      ibanCiphertext: destination.ibanCiphertext,
      ibanLast4: destination.ibanLast4,
    });

    await tx.insert(notification).values({
      userId: hostId,
      type: NotificationType.PAYOUT,
      data: {
        event: "payout.requested",
        payoutId: created.id,
        amountHalalas: created.amountHalalas,
        status: created.status,
      },
      link: "/host/earnings",
    });

    return { ...toPayoutDto(created), replayed: false };
  });
};
