/**
 * Refunds after completion. When a refund settles on a booking the host was
 * already credited for, the host's share is recomputed from the money still
 * held and the difference is debited:
 *
 *   1. one `host_earning_adjustment` row per (booking, money held) — the same
 *      refund state replayed changes nothing;
 *   2. the debit is taken from the available balance;
 *   3. if that is not enough and the host has a payout request nobody has
 *      claimed yet, the request is released back to the balance first (the
 *      host can ask again for what is left);
 *   4. anything still owed (the payout was claimed or already sent) stays on
 *      the adjustment row and is taken from the host's next earnings.
 *
 * The balance can never go negative: the debit is capped at what is there.
 *
 * `applyRefundToHostEarning` is called by the bookings refund path INSIDE the
 * transaction that writes the REFUND ledger row, so the two commit together.
 */
import { and, asc, eq, isNull, lt, sql } from "@workspace/db";
import {
  booking,
  hostBalance,
  hostEarning,
  hostEarningAdjustment,
  moneyMovement,
  notification,
  payment,
  payout,
  payoutClaim,
} from "@workspace/db/schema";
import {
  MoneyMovementType,
  NotificationType,
  PayoutStatus,
} from "@workspace/shared/constants";

import { hostEarningFor, lockHostBalance } from "./share";

import type { Tx } from "./share";

/** `payout.note` of a request released because a refund reduced the balance. */
export const PAYOUT_HELD_FOR_REFUND = "REFUND_ADJUSTMENT";

const balanceOf = (hostId: string, currency: string) =>
  and(eq(hostBalance.hostId, hostId), eq(hostBalance.currency, currency));

/** Money held for a booking, from the ledger, inside the caller's transaction. */
const heldFor = async (tx: Tx, paymentId: string) => {
  const [row] = await tx
    .select({
      held: sql<number>`coalesce(sum(case when ${moneyMovement.type} = ${MoneyMovementType.CAPTURE} then ${moneyMovement.amountHalalas} when ${moneyMovement.type} = ${MoneyMovementType.REFUND} then -${moneyMovement.amountHalalas} else 0 end), 0)::int`,
    })
    .from(moneyMovement)
    .where(eq(moneyMovement.paymentId, paymentId));
  return row?.held ?? 0;
};

/** Gives an unclaimed PENDING payout back to the balance. Returns true when one was released. */
const releaseUnclaimedPayout = async (
  tx: Tx,
  hostId: string,
  currency: string,
) => {
  const [open] = await tx
    .select({ id: payout.id, amountHalalas: payout.amountHalalas })
    .from(payout)
    .leftJoin(payoutClaim, eq(payoutClaim.payoutId, payout.id))
    .where(
      and(
        eq(payout.hostId, hostId),
        eq(payout.currency, currency),
        eq(payout.status, PayoutStatus.PENDING),
        isNull(payoutClaim.id),
      ),
    )
    .limit(1)
    .for("update", { of: payout });
  if (!open) return false;

  await tx
    .update(payout)
    .set({
      status: PayoutStatus.REJECTED,
      note: PAYOUT_HELD_FOR_REFUND,
      reviewedAt: new Date(),
    })
    .where(eq(payout.id, open.id));
  await tx
    .update(hostBalance)
    .set({
      reservedHalalas: sql`${hostBalance.reservedHalalas} - ${open.amountHalalas}`,
      availableHalalas: sql`${hostBalance.availableHalalas} + ${open.amountHalalas}`,
      version: sql`${hostBalance.version} + 1`,
    })
    .where(balanceOf(hostId, currency));
  await tx.insert(notification).values({
    userId: hostId,
    type: NotificationType.PAYOUT,
    data: {
      event: "payout.heldForRefund",
      payoutId: open.id,
      amountHalalas: open.amountHalalas,
      status: PayoutStatus.REJECTED,
    },
    link: "/host/earnings",
  });

  return true;
};

/**
 * Takes what the host still owes from the balance. The caller holds the
 * `host_balance` lock (`lockHostBalance`).
 */
export const settleAdjustments = async (
  tx: Tx,
  hostId: string,
  currency: string,
) => {
  const owed = await tx
    .select()
    .from(hostEarningAdjustment)
    .where(
      and(
        eq(hostEarningAdjustment.hostId, hostId),
        eq(hostEarningAdjustment.currency, currency),
        lt(
          hostEarningAdjustment.appliedHalalas,
          hostEarningAdjustment.amountHalalas,
        ),
      ),
    )
    .orderBy(asc(hostEarningAdjustment.createdAt))
    .for("update");
  const total = owed.reduce(
    (sum, row) => sum + row.amountHalalas - row.appliedHalalas,
    0,
  );
  if (total === 0) return 0;

  const read = async () => {
    const [row] = await tx
      .select({ availableHalalas: hostBalance.availableHalalas })
      .from(hostBalance)
      .where(balanceOf(hostId, currency));
    return row?.availableHalalas ?? 0;
  };
  let available = await read();
  if (
    available < total &&
    (await releaseUnclaimedPayout(tx, hostId, currency))
  ) {
    available = await read();
  }

  const debit = Math.min(available, total);
  if (debit === 0) return 0;

  await tx
    .update(hostBalance)
    .set({
      availableHalalas: sql`${hostBalance.availableHalalas} - ${debit}`,
      version: sql`${hostBalance.version} + 1`,
    })
    .where(balanceOf(hostId, currency));

  let left = debit;
  for (const row of owed) {
    const take = Math.min(left, row.amountHalalas - row.appliedHalalas);
    if (take === 0) break;
    await tx
      .update(hostEarningAdjustment)
      .set({ appliedHalalas: row.appliedHalalas + take })
      .where(eq(hostEarningAdjustment.id, row.id));
    left -= take;
  }

  return debit;
};

/**
 * Re-derives the host's share of a credited booking after a refund. Safe to
 * call for any booking, any number of times: no earning row, or nothing new
 * to debit, is a no-op.
 */
export const applyRefundToHostEarning = async (tx: Tx, bookingId: string) => {
  const [row] = await tx
    .select({
      hostId: hostEarning.hostId,
      currency: hostEarning.currency,
      creditedHalalas: hostEarning.amountHalalas,
      subtotalHalalas: booking.subtotalHalalas,
      serviceFeeHalalas: booking.serviceFeeHalalas,
      paymentId: payment.id,
    })
    .from(hostEarning)
    .innerJoin(booking, eq(booking.id, hostEarning.bookingId))
    .leftJoin(payment, eq(payment.bookingId, booking.id))
    .where(eq(hostEarning.bookingId, bookingId));
  if (!row) return null;

  await lockHostBalance(tx, row.hostId, row.currency);

  const heldHalalas = Math.max(
    0,
    row.paymentId ? await heldFor(tx, row.paymentId) : 0,
  );
  const [debited] = await tx
    .select({
      total: sql<number>`coalesce(sum(${hostEarningAdjustment.amountHalalas}), 0)::int`,
    })
    .from(hostEarningAdjustment)
    .where(eq(hostEarningAdjustment.bookingId, bookingId));
  const target = hostEarningFor({ ...row, heldHalalas }).amountHalalas;
  const dueHalalas = row.creditedHalalas - (debited?.total ?? 0) - target;
  if (dueHalalas <= 0) return null;

  const inserted = await tx
    .insert(hostEarningAdjustment)
    .values({
      bookingId,
      hostId: row.hostId,
      heldHalalas,
      amountHalalas: dueHalalas,
      currency: row.currency,
    })
    .onConflictDoNothing({
      target: [
        hostEarningAdjustment.bookingId,
        hostEarningAdjustment.heldHalalas,
      ],
    })
    .returning({ id: hostEarningAdjustment.id });
  if (inserted.length === 0) return null;

  const appliedHalalas = await settleAdjustments(tx, row.hostId, row.currency);
  return { hostId: row.hostId, dueHalalas, appliedHalalas };
};
