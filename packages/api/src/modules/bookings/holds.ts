/**
 * Hold expiry (cron). Releases the seats of unpaid charges whose hold has
 * passed — exactly once, batch-safe across parallel runs:
 * the charge row is taken with FOR UPDATE SKIP LOCKED (a run never waits on,
 * or double-processes, a row another run holds) and re-checked under lock.
 */
import { and, asc, eq, isNotNull, isNull, lte, sql } from "@workspace/db";
import { booking, bookingCharge } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { ProviderPaymentStatus } from "@workspace/payments";
import { BookingChargeStatus } from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { lockBooking, lockSlot } from "./ledger";
import { getPaymentProvider } from "./provider";
import { releaseCharge, settleCharge, SettleOutcome } from "./settle";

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

/** An expired charge without a final provider answer is re-read at most this often. */
export const EXPIRED_RECHECK_MS = 15 * 60_000;
const EXPIRED_RECONCILE_BATCH = 25;

/**
 * A hold can be released while the provider is unreachable (past
 * `UNREACHABLE_GRACE_MS`) even though the guest paid and every notification
 * was lost. Re-read EXPIRED charges that have a provider reference and no
 * final provider answer yet — a bounded batch per run, least recently checked
 * first, each at most every `EXPIRED_RECHECK_MS` — however old they are:
 * - paid: settles through `settleCharge` (captured, then refunded in full);
 * - expired / failed at the provider: `providerFinalAt` is set, never read again;
 * - unreachable or still open: stays in the queue.
 */
export const reconcileExpiredCharges = async (
  options: {
    now?: Date;
    batchSize?: number;
    /** Epoch ms after which no further charge is read (job budget). */
    deadline?: number;
  } = {},
) => {
  const now = options.now ?? new Date();
  const due = await db
    .select({ id: bookingCharge.id, providerRef: bookingCharge.providerRef })
    .from(bookingCharge)
    .where(
      and(
        eq(bookingCharge.status, BookingChargeStatus.EXPIRED),
        isNotNull(bookingCharge.providerRef),
        isNull(bookingCharge.providerFinalAt),
        lte(
          bookingCharge.updatedAt,
          new Date(now.getTime() - EXPIRED_RECHECK_MS),
        ),
      ),
    )
    .orderBy(asc(bookingCharge.updatedAt))
    .limit(options.batchSize ?? EXPIRED_RECONCILE_BATCH);

  const result = { checked: 0, refunded: 0, closed: 0, failed: 0 };
  for (const { id, providerRef } of due) {
    if (options.deadline !== undefined && Date.now() >= options.deadline) break;
    /* Backoff + rotation: the next run starts with charges not checked for the longest. */
    await db
      .update(bookingCharge)
      .set({ updatedAt: now })
      .where(eq(bookingCharge.id, id));
    try {
      const remote = await getPaymentProvider().fetchPayment(providerRef ?? "");
      result.checked += 1;
      if (remote.status === ProviderPaymentStatus.PAID) {
        const { outcome } = await settleCharge({ id }, now);
        if (outcome === SettleOutcome.REFUNDED_LATE) result.refunded += 1;
      } else if (
        remote.status === ProviderPaymentStatus.EXPIRED ||
        remote.status === ProviderPaymentStatus.FAILED
      ) {
        await db
          .update(bookingCharge)
          .set({ providerFinalAt: now })
          .where(
            and(
              eq(bookingCharge.id, id),
              eq(bookingCharge.status, BookingChargeStatus.EXPIRED),
            ),
          );
        result.closed += 1;
      }
    } catch (error) {
      result.failed += 1;
      logger.warn("expired charge reconciliation failed", {
        chargeId: id,
        error: error instanceof Error ? error.message : "unknown",
      });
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
