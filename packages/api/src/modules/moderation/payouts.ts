import { and, count, desc, eq, sql } from "@workspace/db";
import {
  hostBalance,
  moneyMovement,
  payout,
  payoutClaim,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  MoneyMovementType,
  NotificationType,
  PayoutStatus,
} from "@workspace/shared/constants";

import { enqueueEmail } from "../jobs/enqueue";
import { reconcileEarningsFundingPayout } from "../payouts/earnings";
import {
  conflict,
  invalid,
  notClaimer,
  notFound,
  notifyUser,
  referenceUsed,
  writeAudit,
} from "./audit";

import type { AuditActor, Tx } from "./audit";
import type { payoutsQuerySchema } from "./schemas";
import type * as z from "zod";

type PayoutsQuery = z.infer<typeof payoutsQuerySchema>;

const PAYOUT_PROVIDER = "manual_transfer";
const HOST_EARNINGS_PATH = "/host/earnings";

export const getPayouts = async ({ page, perPage, status }: PayoutsQuery) => {
  const where = eq(payout.status, status);

  const [items, total, byStatus] = await Promise.all([
    db
      .select({
        id: payout.id,
        amountHalalas: payout.amountHalalas,
        currency: payout.currency,
        method: payout.method,
        status: payout.status,
        destinationLabel: payout.destinationLabel,
        providerRef: payout.providerRef,
        note: payout.note,
        reviewedAt: payout.reviewedAt,
        createdAt: payout.createdAt,
        hostId: user.id,
        hostName: user.name,
        availableHalalas: hostBalance.availableHalalas,
        reservedHalalas: hostBalance.reservedHalalas,
        paidOutHalalas: hostBalance.paidOutHalalas,
        claimedById: payoutClaim.claimedById,
        claimedByName: payoutClaim.claimedByName,
        claimedAt: payoutClaim.claimedAt,
      })
      .from(payout)
      .innerJoin(user, eq(user.id, payout.hostId))
      .leftJoin(
        hostBalance,
        and(
          eq(hostBalance.hostId, payout.hostId),
          eq(hostBalance.currency, payout.currency),
        ),
      )
      .leftJoin(payoutClaim, eq(payoutClaim.payoutId, payout.id))
      .where(where)
      .orderBy(
        status === PayoutStatus.PENDING
          ? payout.createdAt
          : desc(payout.updatedAt),
      )
      .limit(perPage)
      .offset((page - 1) * perPage),
    db.select({ value: count() }).from(payout).where(where),
    db
      .select({ status: payout.status, value: count() })
      .from(payout)
      .groupBy(payout.status),
  ]);

  return {
    items,
    total: total[0]?.value ?? 0,
    page,
    perPage,
    byStatus: Object.fromEntries(
      byStatus.map((row) => [row.status, row.value]),
    ) as Partial<Record<PayoutStatus, number>>,
  };
};

/**
 * Locks `host_balance` (first, like every writer) and then the payout row, so a
 * concurrent decision, host request or second approve waits and then sees the final state.
 */
export const lockPayout = async (tx: Tx, id: string) => {
  const [head] = await tx
    .select({ hostId: payout.hostId, currency: payout.currency })
    .from(payout)
    .where(eq(payout.id, id));

  if (!head) {
    throw notFound();
  }

  const [balance] = await tx
    .select()
    .from(hostBalance)
    .where(
      and(
        eq(hostBalance.hostId, head.hostId),
        eq(hostBalance.currency, head.currency),
      ),
    )
    .for("update");

  const [row] = await tx
    .select()
    .from(payout)
    .where(eq(payout.id, id))
    .for("update");

  if (!row) {
    throw notFound();
  }

  const [claim] = await tx
    .select()
    .from(payoutClaim)
    .where(eq(payoutClaim.payoutId, id));

  /* A pending payout always has its amount reserved: anything else is corrupt state. */
  if (row.status === PayoutStatus.PENDING) {
    if (!balance || balance.reservedHalalas < row.amountHalalas) {
      throw invalid("balanceMismatch");
    }
  }

  return { row, balance, claim };
};

const isUniqueViolation = (error: unknown): boolean => {
  const e = error as { code?: string; cause?: { code?: string } } | null;

  return e?.code === "23505" || e?.cause?.code === "23505";
};

/**
 * Claim a pending payout BEFORE sending the bank transfer. Idempotent for the claimer.
 * Refunds made at the provider on ANY earning that could fund this request are
 * pulled in first (throws when the provider cannot be read): one that eats
 * into the reservation releases the unclaimed request, which the locked
 * re-check then refuses.
 */
export const claimPayout = async ({
  id,
  actor,
}: {
  id: string;
  actor: AuditActor;
}) => {
  const [head] = await db
    .select({
      hostId: payout.hostId,
      status: payout.status,
      /* Exact text: the funding scan compares it in SQL (a Date drops microseconds). */
      createdAt: sql<string>`${payout.createdAt}::text`,
    })
    .from(payout)
    .where(eq(payout.id, id));
  if (head?.status === PayoutStatus.PENDING) {
    await reconcileEarningsFundingPayout(head.hostId, head.createdAt);
  }
  return claimLocked({ id, actor });
};

const claimLocked = ({ id, actor }: { id: string; actor: AuditActor }) =>
  db.transaction(async (tx) => {
    const { row, claim } = await lockPayout(tx, id);

    if (row.status !== PayoutStatus.PENDING) {
      throw conflict();
    }

    if (claim) {
      if (claim.claimedById === actor.id) {
        return { id, claimedById: actor.id, replayed: true };
      }
      throw notClaimer();
    }

    await tx.insert(payoutClaim).values({
      payoutId: id,
      claimedById: actor.id,
      claimedByName: actor.name,
    });
    await writeAudit(tx, actor, {
      action: "payout.claim",
      targetType: "payout",
      targetId: id,
      metadata: { hostId: row.hostId, amountHalalas: row.amountHalalas },
    });

    return { id, claimedById: actor.id, replayed: false };
  });

/** Give a claim back (only the claimer, only before settlement). */
export const releasePayout = ({
  id,
  actor,
}: {
  id: string;
  actor: AuditActor;
}) =>
  db.transaction(async (tx) => {
    const { row, claim } = await lockPayout(tx, id);

    if (
      row.status !== PayoutStatus.PENDING ||
      claim?.claimedById !== actor.id
    ) {
      throw notClaimer();
    }

    await tx.delete(payoutClaim).where(eq(payoutClaim.payoutId, id));
    await writeAudit(tx, actor, {
      action: "payout.release",
      targetType: "payout",
      targetId: id,
      metadata: { hostId: row.hostId, amountHalalas: row.amountHalalas },
    });

    return { id };
  });

export const approvePayout = ({
  id,
  reference,
  note,
  actor,
}: {
  id: string;
  reference: string;
  note?: string;
  actor: AuditActor;
}) =>
  db.transaction(async (tx) => {
    const { row, balance, claim } = await lockPayout(tx, id);

    /* Idempotent: the same approval again changes nothing. */
    if (row.status === PayoutStatus.PAID && row.providerRef === reference) {
      return { id, status: PayoutStatus.PAID, replayed: true };
    }

    if (row.status !== PayoutStatus.PENDING || !balance) {
      throw conflict();
    }

    /* Only the operator who claimed it (before sending the transfer) may settle it. */
    if (claim?.claimedById !== actor.id) {
      throw notClaimer();
    }

    /* One bank transfer settles one payout: the reference is unique across payouts. */
    try {
      await tx
        .update(payoutClaim)
        .set({ transferReference: reference })
        .where(eq(payoutClaim.payoutId, id));
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw referenceUsed();
      }
      throw error;
    }

    const [settled] = await tx
      .update(payout)
      .set({
        status: PayoutStatus.PAID,
        providerRef: reference,
        note: note ?? row.note,
        reviewedById: actor.id,
        reviewedAt: new Date(),
      })
      .where(and(eq(payout.id, id), eq(payout.status, PayoutStatus.PENDING)))
      .returning({ id: payout.id });

    if (!settled) {
      throw conflict();
    }

    await tx
      .update(hostBalance)
      .set({
        reservedHalalas: sql`${hostBalance.reservedHalalas} - ${row.amountHalalas}`,
        paidOutHalalas: sql`${hostBalance.paidOutHalalas} + ${row.amountHalalas}`,
        version: sql`${hostBalance.version} + 1`,
      })
      .where(
        and(
          eq(hostBalance.hostId, row.hostId),
          eq(hostBalance.currency, row.currency),
          eq(hostBalance.version, balance.version),
        ),
      );

    await tx.insert(moneyMovement).values({
      type: MoneyMovementType.PAYOUT,
      payoutId: id,
      provider: PAYOUT_PROVIDER,
      providerRef: reference,
      currency: row.currency,
      amountHalalas: row.amountHalalas,
      /* One ledger row per payout, ever. */
      operationKey: `payout:${id}`,
    });

    await writeAudit(tx, actor, {
      action: "payout.approve",
      targetType: "payout",
      targetId: id,
      metadata: {
        hostId: row.hostId,
        amountHalalas: row.amountHalalas,
        currency: row.currency,
        reference,
      },
    });
    await notifyUser(tx, {
      userId: row.hostId,
      type: NotificationType.PAYOUT,
      data: {
        event: "payout.paid",
        payoutId: id,
        amountHalalas: row.amountHalalas,
        currency: row.currency,
      },
      link: HOST_EARNINGS_PATH,
    });
    /* Emails slice (jobs): same transaction as the payout settlement. */
    await enqueueEmail(tx, {
      userId: row.hostId,
      template: "host-payout-paid",
      data: { amountHalalas: row.amountHalalas, currency: row.currency },
      dedupeKey: `payout-paid:${id}`,
    });

    return { id, status: PayoutStatus.PAID, replayed: false };
  });

export const rejectPayout = ({
  id,
  reason,
  actor,
}: {
  id: string;
  reason: string;
  actor: AuditActor;
}) =>
  db.transaction(async (tx) => {
    const { row, balance, claim } = await lockPayout(tx, id);

    if (row.status !== PayoutStatus.PENDING || !balance) {
      throw conflict();
    }

    /* A payout someone else is working on is theirs to decide. */
    if (claim && claim.claimedById !== actor.id) {
      throw notClaimer();
    }

    const [rejected] = await tx
      .update(payout)
      .set({
        status: PayoutStatus.REJECTED,
        note: reason,
        reviewedById: actor.id,
        reviewedAt: new Date(),
      })
      .where(and(eq(payout.id, id), eq(payout.status, PayoutStatus.PENDING)))
      .returning({ id: payout.id });

    if (!rejected) {
      throw conflict();
    }

    /* Give the reserved money back to the host's available balance. */
    await tx
      .update(hostBalance)
      .set({
        reservedHalalas: sql`${hostBalance.reservedHalalas} - ${row.amountHalalas}`,
        availableHalalas: sql`${hostBalance.availableHalalas} + ${row.amountHalalas}`,
        version: sql`${hostBalance.version} + 1`,
      })
      .where(
        and(
          eq(hostBalance.hostId, row.hostId),
          eq(hostBalance.currency, row.currency),
          eq(hostBalance.version, balance.version),
        ),
      );

    await writeAudit(tx, actor, {
      action: "payout.reject",
      targetType: "payout",
      targetId: id,
      metadata: {
        hostId: row.hostId,
        amountHalalas: row.amountHalalas,
        currency: row.currency,
        reason,
      },
    });
    await notifyUser(tx, {
      userId: row.hostId,
      type: NotificationType.PAYOUT,
      data: {
        event: "payout.rejected",
        payoutId: id,
        amountHalalas: row.amountHalalas,
        currency: row.currency,
        reason,
      },
      link: HOST_EARNINGS_PATH,
    });

    return { id, status: PayoutStatus.REJECTED };
  });
