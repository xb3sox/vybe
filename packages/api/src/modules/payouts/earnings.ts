/**
 * Host earnings. A booking becomes payable when it is COMPLETED: the host's
 * share is written as one `host_earning` row and added to `host_balance` in
 * the SAME transaction. The unique booking id on `host_earning` makes that
 * happen exactly once, no matter how often (or how concurrently) accrual runs
 * — on completion by the host, on the earnings page, before a payout request
 * and from the cron.
 *
 *   base    = min(subtotal, money still held − guest service fee)
 *   hostFee = round(base × (1 − HOST_SHARE_BPS))        (12% of the price)
 *   earning = base − hostFee
 *
 * "Held" always comes from the ledger (`settledTotals`), never from
 * `booking.totalHalalas`: an unpaid or refunded booking earns nothing.
 */
import { and, eq, isNull, sql } from "@workspace/db";
import {
  booking,
  hostBalance,
  hostEarning,
  payment,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { divideRounded } from "@workspace/payments/pricing";
import {
  BookingStatus,
  BPS_DENOMINATOR,
  HOST_SHARE_BPS,
} from "@workspace/shared/constants";

import { settledTotals } from "../bookings/service";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const HOST_FEE_BPS = BPS_DENOMINATOR - HOST_SHARE_BPS;

/** Pure: what a host earns from one booking, given the money actually held. */
export const hostEarningFor = (input: {
  subtotalHalalas: number;
  serviceFeeHalalas: number;
  heldHalalas: number;
}) => {
  const baseHalalas = Math.max(
    0,
    Math.min(
      input.subtotalHalalas,
      input.heldHalalas - input.serviceFeeHalalas,
    ),
  );
  const feeHalalas = divideRounded(baseHalalas * HOST_FEE_BPS, BPS_DENOMINATOR);

  return { baseHalalas, feeHalalas, amountHalalas: baseHalalas - feeHalalas };
};

/** Locks the host's balance row (creating it first), so balance writes queue up. */
export const lockHostBalance = async (
  tx: Tx,
  hostId: string,
  currency: string,
) => {
  await tx
    .insert(hostBalance)
    .values({ hostId, currency })
    .onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(hostBalance)
    .where(
      and(eq(hostBalance.hostId, hostId), eq(hostBalance.currency, currency)),
    )
    .for("update");
  if (!row) throw new Error("host balance row is missing");
  return row;
};

/**
 * Credits one COMPLETED booking. Returns the credited amount, or null when
 * there is nothing to do (not completed, or credited before).
 */
export const creditCompletedBooking = async (bookingId: string) =>
  db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: booking.id,
        hostId: booking.hostId,
        status: booking.status,
        currency: booking.currency,
        subtotalHalalas: booking.subtotalHalalas,
        serviceFeeHalalas: booking.serviceFeeHalalas,
        paymentId: payment.id,
      })
      .from(booking)
      .leftJoin(payment, eq(payment.bookingId, booking.id))
      .where(eq(booking.id, bookingId));
    if (!row || row.status !== BookingStatus.COMPLETED) return null;

    /* Lock first: parallel credits and payout requests for this host line up here. */
    await lockHostBalance(tx, row.hostId, row.currency);

    const heldHalalas = row.paymentId
      ? (await settledTotals(tx, row.paymentId)).held
      : 0;
    const earning = hostEarningFor({ ...row, heldHalalas });

    const inserted = await tx
      .insert(hostEarning)
      .values({
        bookingId: row.id,
        hostId: row.hostId,
        heldHalalas: Math.max(0, heldHalalas),
        feeHalalas: earning.feeHalalas,
        amountHalalas: earning.amountHalalas,
        currency: row.currency,
      })
      .onConflictDoNothing({ target: hostEarning.bookingId })
      .returning({ id: hostEarning.id });
    if (inserted.length === 0) return null;

    if (earning.amountHalalas > 0) {
      await tx
        .update(hostBalance)
        .set({
          availableHalalas: sql`${hostBalance.availableHalalas} + ${earning.amountHalalas}`,
          version: sql`${hostBalance.version} + 1`,
        })
        .where(
          and(
            eq(hostBalance.hostId, row.hostId),
            eq(hostBalance.currency, row.currency),
          ),
        );
    }

    return { hostId: row.hostId, ...earning };
  });

/** Credits every completed booking that has no earning row yet (one host, or all). */
export const accrueHostEarnings = async (
  input: { hostId?: string; limit?: number } = {},
) => {
  const due = await db
    .select({ id: booking.id })
    .from(booking)
    .leftJoin(hostEarning, eq(hostEarning.bookingId, booking.id))
    .where(
      and(
        eq(booking.status, BookingStatus.COMPLETED),
        isNull(hostEarning.id),
        input.hostId ? eq(booking.hostId, input.hostId) : undefined,
      ),
    )
    .limit(input.limit ?? 500);

  let credited = 0;
  let creditedHalalas = 0;
  for (const { id } of due) {
    const result = await creditCompletedBooking(id);
    if (result) {
      credited += 1;
      creditedHalalas += result.amountHalalas;
    }
  }

  return { scanned: due.length, credited, creditedHalalas };
};
