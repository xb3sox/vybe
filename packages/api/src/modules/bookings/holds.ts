/**
 * Hold expiry (cron). Releases the seats of unpaid charges whose hold has
 * passed — exactly once, batch-safe across parallel runs:
 * the charge row is taken with FOR UPDATE SKIP LOCKED (a run never waits on,
 * or double-processes, a row another run holds) and re-checked under lock.
 */
import { and, asc, eq, lte, sql } from "@workspace/db";
import { booking, bookingCharge } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { ProviderPaymentStatus } from "@workspace/payments";
import { BookingChargeStatus } from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { lockBooking, lockSlot } from "./ledger";
import { getPaymentProvider } from "./provider";
import { releaseCharge, settleCharge } from "./settle";

/** Past this, a hold is released even if the provider cannot be reached. */
const UNREACHABLE_GRACE_MS = 60 * 60_000;

export interface ExpireHoldsResult {
  expired: number;
  settled: number;
  skipped: number;
}

const expireOne = async (chargeId: string, slotId: string, now: Date) =>
  db.transaction(async (tx) => {
    await lockSlot(tx, slotId);
    const [chargeRow] = await tx
      .select({ bookingId: bookingCharge.bookingId })
      .from(bookingCharge)
      .where(eq(bookingCharge.id, chargeId));
    if (!chargeRow) return false;
    await lockBooking(tx, chargeRow.bookingId);

    const [locked] = await tx
      .select()
      .from(bookingCharge)
      .where(
        and(
          eq(bookingCharge.id, chargeId),
          eq(bookingCharge.status, BookingChargeStatus.PENDING),
          lte(bookingCharge.holdExpiresAt, now),
        ),
      )
      .for("update", { skipLocked: true });
    if (!locked) return false;

    await releaseCharge(tx, locked, BookingChargeStatus.EXPIRED);
    return true;
  });

export const expireHolds = async (
  options: { now?: Date; batchSize?: number } = {},
): Promise<ExpireHoldsResult> => {
  const now = options.now ?? new Date();
  const batchSize = options.batchSize ?? 100;
  const result: ExpireHoldsResult = { expired: 0, settled: 0, skipped: 0 };

  const due = await db
    .select({
      id: bookingCharge.id,
      providerRef: bookingCharge.providerRef,
      holdExpiresAt: bookingCharge.holdExpiresAt,
      slotId: booking.slotId,
    })
    .from(bookingCharge)
    .innerJoin(booking, eq(booking.id, bookingCharge.bookingId))
    .where(
      and(
        eq(bookingCharge.status, BookingChargeStatus.PENDING),
        lte(bookingCharge.holdExpiresAt, now),
      ),
    )
    .orderBy(asc(bookingCharge.holdExpiresAt))
    .limit(batchSize);

  for (const charge of due) {
    /* The guest may have paid at the last second: settle instead of expiring. */
    if (charge.providerRef) {
      let remoteStatus: string | null = null;
      try {
        remoteStatus = (
          await getPaymentProvider().fetchPayment(charge.providerRef)
        ).status;
      } catch (error) {
        const overdue = now.getTime() - charge.holdExpiresAt.getTime();
        if (overdue < UNREACHABLE_GRACE_MS) {
          logger.warn("hold expiry deferred: provider unreachable", {
            chargeId: charge.id,
            error: error instanceof Error ? error.message : "unknown",
          });
          result.skipped += 1;
          continue;
        }
      }

      if (remoteStatus === ProviderPaymentStatus.PAID) {
        try {
          await settleCharge({ id: charge.id });
          result.settled += 1;
        } catch {
          /* e.g. amount mismatch: keep the hold for manual review. */
          result.skipped += 1;
        }
        continue;
      }
    }

    if (await expireOne(charge.id, charge.slotId, now)) {
      result.expired += 1;
    } else {
      result.skipped += 1;
    }
  }

  return result;
};

/** Count of holds still waiting to expire (for monitoring). */
export const countDueHolds = async (now = new Date()) => {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(bookingCharge)
    .where(
      and(
        eq(bookingCharge.status, BookingChargeStatus.PENDING),
        lte(bookingCharge.holdExpiresAt, now),
      ),
    );
  return row?.count ?? 0;
};
