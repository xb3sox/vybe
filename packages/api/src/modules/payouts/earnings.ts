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
 * `booking.totalHalalas`. Refunds made at the provider are pulled into the
 * ledger BEFORE a booking is credited, and a refund that settles afterwards
 * debits the host again (`adjustments.ts`).
 */
import { and, asc, desc, eq, gte, isNull, lt, sql } from "@workspace/db";
import {
  booking,
  hostBalance,
  hostEarning,
  payment,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { BookingStatus } from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { forEachLimited } from "../../lib/concurrency";
import {
  reconcileExternalRefunds,
  resolvePendingRefunds,
  settledTotals,
} from "../bookings/service";
import { settleAdjustments } from "./adjustments";
import { hostEarningFor, lockHostBalance } from "./share";

export { HOST_FEE_BPS, hostEarningFor, lockHostBalance } from "./share";
export type { Tx } from "./share";

/** A payout request re-reads the provider for bookings credited this recently. */
export const RECONCILE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const RECONCILE_LIMIT = 25;

/**
 * Pulls refunds the provider knows about (dashboard refunds, timed-out
 * attempts) into the ledger. Runs outside any lock; throws when the provider
 * cannot be read, so nothing becomes withdrawable on stale numbers.
 */
const reconcileBooking = async (bookingId: string, strict = false) => {
  /* Strict (claims): an open refund whose charge cannot be read fails too. */
  await resolvePendingRefunds({ bookingId, strict });
  await reconcileExternalRefunds(bookingId);
};

/**
 * Credits one COMPLETED booking. Returns the credited amount, or null when
 * there is nothing to do (not completed, or credited before).
 */
export const creditCompletedBooking = async (bookingId: string) => {
  await reconcileBooking(bookingId);

  return db.transaction(async (tx) => {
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
      /* Money owed back from an earlier refund is taken from this credit first. */
      await settleAdjustments(tx, row.hostId, row.currency);
    }

    return { hostId: row.hostId, ...earning };
  });
};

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
    try {
      const result = await creditCompletedBooking(id);
      if (result) {
        credited += 1;
        creditedHalalas += result.amountHalalas;
      }
    } catch {
      /* Provider unreachable: this booking stays uncredited until it can be checked. */
      logger.error("host earning could not be reconciled", { bookingId: id });
    }
  }

  return { scanned: due.length, credited, creditedHalalas };
};

/**
 * Before money can leave: re-read the provider for the host's recently
 * credited bookings. A refund found here is ledgered and debited at once
 * (the bookings refund path calls `applyRefundToHostEarning`). Throws when
 * the provider cannot be read.
 */
export const reconcileRecentEarnings = async (
  hostId: string,
  now = new Date(),
) => {
  const recent = await db
    .select({ bookingId: hostEarning.bookingId })
    .from(hostEarning)
    .where(
      and(
        eq(hostEarning.hostId, hostId),
        gte(
          hostEarning.createdAt,
          new Date(now.getTime() - RECONCILE_WINDOW_MS),
        ),
      ),
    )
    .orderBy(desc(hostEarning.createdAt))
    .limit(RECONCILE_LIMIT);

  for (const { bookingId } of recent) {
    await reconcileBooking(bookingId);
  }
};

const FUNDING_PAGE = 50;
/** Provider reads in flight at once during a claim (each booking is still read). */
export const FUNDING_RECONCILE_CONCURRENCY = 4;

/** Exact `timestamptz` as text (microseconds kept; a JS Date would drop them). */
const exactCreatedAt = sql<string>`${hostEarning.createdAt}::text`;

/**
 * Before a payout is claimed (money is about to leave): re-read the provider
 * for EVERY earning credited up to `until` (the request time) whose booking
 * still holds money — paged, no window — so a refund on an old booking cannot
 * fund the transfer. Up to `FUNDING_RECONCILE_CONCURRENCY` bookings are read
 * at once (different bookings: their ledgers do not interfere); every one is
 * reconciled before this returns. Throws when the provider cannot be read.
 * `until` and the (created_at, id) cursor stay exact `timestamptz` text and are
 * compared in SQL: a millisecond Date would repeat (or skip) rows forever.
 */
export const reconcileEarningsFundingPayout = async (
  hostId: string,
  until: string,
) => {
  let after: { createdAt: string; id: string } | null = null;
  for (;;) {
    const page: { id: string; bookingId: string; createdAt: string }[] =
      await db
        .select({
          id: hostEarning.id,
          bookingId: hostEarning.bookingId,
          createdAt: exactCreatedAt,
        })
        .from(hostEarning)
        .innerJoin(payment, eq(payment.bookingId, hostEarning.bookingId))
        .where(
          and(
            eq(hostEarning.hostId, hostId),
            sql`${hostEarning.createdAt} <= ${until}::timestamptz`,
            lt(payment.refundedHalalas, payment.amountHalalas),
            after
              ? sql`(${hostEarning.createdAt}, ${hostEarning.id}) > (${after.createdAt}::timestamptz, ${after.id})`
              : undefined,
          ),
        )
        .orderBy(asc(hostEarning.createdAt), asc(hostEarning.id))
        .limit(FUNDING_PAGE);

    await forEachLimited(page, FUNDING_RECONCILE_CONCURRENCY, (row) =>
      reconcileBooking(row.bookingId, true),
    );
    const last = page.at(-1);
    if (!last || page.length < FUNDING_PAGE) return;
    after = { createdAt: last.createdAt, id: last.id };
  }
};
