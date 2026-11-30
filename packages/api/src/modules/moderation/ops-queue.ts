/**
 * Operations › money that needs a human: refund attempts stuck or in REVIEW,
 * and charges in REVIEW (paid at the provider, but not what we asked for).
 *
 * "Re-check" runs the EXISTING reconciliation for that one item; it never
 * re-sends an ambiguous refund (the refund step only re-reads a sent or
 * REVIEW attempt). "Resolve" records that a human handled it, with a note:
 * it takes the item off this queue and never changes money state.
 */
import { and, asc, count, eq, lt, notExists, or, sql } from "@workspace/db";
import {
  booking,
  bookingCharge,
  bookingRefund,
  opsResolution,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { ProviderPaymentStatus } from "@workspace/payments";
import {
  BookingChargeStatus,
  BookingRefundStatus,
  HttpStatusCode,
} from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { getPaymentProvider } from "../bookings/provider";
import { processRefunds, stuckRefundWhere } from "../bookings/refunds";
import { conflict, invalid, notFound, writeAudit } from "./audit";

import type { AuditActor, Tx } from "./audit";
import type { pageSchema } from "./schemas";
import type { Column } from "@workspace/db";
import type * as z from "zod";

type PageQuery = z.infer<typeof pageSchema>;

/** A refund attempt is listed once it has been open (or unsent) this long. */
export const OPS_STUCK_AFTER_MS = 60 * 60_000;

export const OpsTarget = {
  REFUND: "booking_refund",
  CHARGE: "booking_charge",
} as const;
export type OpsTarget = (typeof OpsTarget)[keyof typeof OpsTarget];

const OPEN_REFUND = new Set<string>([
  BookingRefundStatus.PENDING,
  BookingRefundStatus.REVIEW,
]);

const providerUnavailable = () =>
  new HttpException(HttpStatusCode.SERVICE_UNAVAILABLE, {
    code: "moderation:error.providerUnavailable",
  });

/** Not marked resolved by an admin yet. */
const unresolved = (targetType: OpsTarget, id: Column) =>
  notExists(
    db
      .select({ one: sql`1` })
      .from(opsResolution)
      .where(
        and(
          eq(opsResolution.targetType, targetType),
          eq(opsResolution.targetId, id),
        ),
      ),
  );

/** Whole minutes an item has been waiting (computed here: one clock for the page). */
const withAge = <T extends { createdAt: Date }>(rows: T[], now: Date) =>
  rows.map((row) => ({
    ...row,
    waitingMinutes: Math.max(
      0,
      Math.floor((now.getTime() - row.createdAt.getTime()) / 60_000),
    ),
  }));

const refundQueueWhere = (now: Date) => {
  const olderThan = new Date(now.getTime() - OPS_STUCK_AFTER_MS);

  return and(
    stuckRefundWhere(olderThan),
    /* The age bar is for PENDING only: a REVIEW attempt needs a human now. */
    or(
      eq(bookingRefund.status, BookingRefundStatus.REVIEW),
      lt(bookingRefund.createdAt, olderThan),
    ),
    unresolved(OpsTarget.REFUND, bookingRefund.id),
  );
};

const chargeQueueWhere = () =>
  and(
    eq(bookingCharge.status, BookingChargeStatus.REVIEW),
    unresolved(OpsTarget.CHARGE, bookingCharge.id),
  );

export const countOpsQueue = async (now = new Date()) => {
  const [[refunds], [charges]] = await Promise.all([
    db
      .select({ value: count() })
      .from(bookingRefund)
      .where(refundQueueWhere(now)),
    db.select({ value: count() }).from(bookingCharge).where(chargeQueueWhere()),
  ]);

  return { refunds: refunds?.value ?? 0, charges: charges?.value ?? 0 };
};

/** Oldest first: the longest-waiting money is at the top. */
export const listOpsRefunds = async (
  { page, perPage }: PageQuery,
  now = new Date(),
) => {
  const where = refundQueueWhere(now);
  const [rows, total] = await Promise.all([
    db
      .select({
        id: bookingRefund.id,
        bookingId: bookingRefund.bookingId,
        bookingCode: booking.code,
        kind: bookingRefund.kind,
        status: bookingRefund.status,
        provider: bookingRefund.provider,
        providerChargeRef: bookingRefund.providerChargeRef,
        amountHalalas: bookingRefund.amountHalalas,
        refundedHalalas: bookingRefund.refundedHalalas,
        currency: bookingRefund.currency,
        postedAt: bookingRefund.postedAt,
        createdAt: bookingRefund.createdAt,
      })
      .from(bookingRefund)
      .innerJoin(booking, eq(booking.id, bookingRefund.bookingId))
      .where(where)
      .orderBy(asc(bookingRefund.createdAt), asc(bookingRefund.id))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db.select({ value: count() }).from(bookingRefund).where(where),
  ]);

  return {
    items: withAge(rows, now),
    total: total[0]?.value ?? 0,
    page,
    perPage,
  };
};

export const listOpsCharges = async (
  { page, perPage }: PageQuery,
  now = new Date(),
) => {
  const where = chargeQueueWhere();
  const [rows, total] = await Promise.all([
    db
      .select({
        id: bookingCharge.id,
        bookingId: bookingCharge.bookingId,
        bookingCode: booking.code,
        kind: bookingCharge.kind,
        status: bookingCharge.status,
        provider: bookingCharge.provider,
        providerRef: bookingCharge.providerRef,
        providerChargeRef: bookingCharge.providerChargeRef,
        amountHalalas: bookingCharge.amountHalalas,
        currency: bookingCharge.currency,
        createdAt: bookingCharge.createdAt,
      })
      .from(bookingCharge)
      .innerJoin(booking, eq(booking.id, bookingCharge.bookingId))
      .where(where)
      .orderBy(asc(bookingCharge.createdAt), asc(bookingCharge.id))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db.select({ value: count() }).from(bookingCharge).where(where),
  ]);

  return {
    items: withAge(rows, now),
    total: total[0]?.value ?? 0,
    page,
    perPage,
  };
};

/** One audit row in its own committed transaction (around a provider call). */
const auditNow = (actor: AuditActor, entry: Parameters<typeof writeAudit>[2]) =>
  db.transaction((tx) => writeAudit(tx, actor, entry));

const refundRow = async (id: string) => {
  const [row] = await db
    .select()
    .from(bookingRefund)
    .where(eq(bookingRefund.id, id));
  return row ?? null;
};

/**
 * Runs the normal refund step for this one attempt, outside any lock (it takes
 * its own): reads the charge at the provider, ledgers what the provider shows.
 * A sent or REVIEW attempt is only re-read; only a never-sent one is sent.
 */
export const recheckRefund = async ({
  id,
  actor,
}: {
  id: string;
  actor: AuditActor;
}) => {
  const before = await refundRow(id);
  if (!before) throw notFound();
  if (!OPEN_REFUND.has(before.status)) throw conflict();

  /*
   * The provider call cannot share a transaction, and it may move money: the
   * request is on the trail (committed) BEFORE it runs, the outcome after.
   */
  const trail = {
    targetType: OpsTarget.REFUND,
    targetId: id,
  };
  await auditNow(actor, {
    ...trail,
    action: "ops.refund.recheck",
    metadata: {
      bookingId: before.bookingId,
      statusBefore: before.status,
      wasSent: before.postedAt !== null,
      amountHalalas: before.amountHalalas,
      currency: before.currency,
    },
  });

  let confirmedHalalas;
  try {
    confirmedHalalas = await processRefunds([id]);
  } catch (error) {
    await auditNow(actor, {
      ...trail,
      action: "ops.refund.recheck.result",
      metadata: { bookingId: before.bookingId, failed: true },
    });
    throw error;
  }
  const after = (await refundRow(id)) ?? before;
  await auditNow(actor, {
    ...trail,
    action: "ops.refund.recheck.result",
    metadata: {
      bookingId: before.bookingId,
      statusAfter: after.status,
      confirmedHalalas,
      currency: before.currency,
    },
  });

  return { id, status: after.status, confirmedHalalas };
};

/**
 * A REVIEW charge is final for the settle flow (never auto-confirmed). This
 * reads it back from the provider so the admin sees what it holds now.
 * Read-only for money; the reading is kept in the audit trail.
 */
export const recheckCharge = async ({
  id,
  actor,
}: {
  id: string;
  actor: AuditActor;
}) => {
  const [charge] = await db
    .select()
    .from(bookingCharge)
    .where(eq(bookingCharge.id, id));
  if (!charge) throw notFound();
  if (charge.status !== BookingChargeStatus.REVIEW) throw conflict();

  const provider = getPaymentProvider();
  if (!charge.providerRef || charge.provider !== provider.name) {
    throw invalid("providerMismatch");
  }

  const trail = { targetType: OpsTarget.CHARGE, targetId: id };
  await auditNow(actor, {
    ...trail,
    action: "ops.charge.recheck",
    metadata: { bookingId: charge.bookingId },
  });

  let remote;
  try {
    remote = await provider.fetchPayment(charge.providerRef);
  } catch {
    await auditNow(actor, {
      ...trail,
      action: "ops.charge.recheck.result",
      metadata: { bookingId: charge.bookingId, failed: true },
    });
    throw providerUnavailable();
  }

  const reading = {
    providerStatus: remote.status,
    amountHalalas: remote.amountHalalas,
    capturedHalalas: remote.capturedHalalas,
    refundedHalalas: remote.refundedHalalas,
    currency: remote.currency,
    /* Same test the settle flow uses: anything else is why it is in REVIEW. */
    matches:
      remote.status === ProviderPaymentStatus.PAID &&
      remote.providerRef === charge.providerRef &&
      remote.amountHalalas === charge.amountHalalas &&
      remote.currency === charge.currency &&
      Boolean(remote.chargeRef) &&
      remote.capturedHalalas === charge.amountHalalas &&
      remote.chargeCurrency === charge.currency,
  };

  await auditNow(actor, {
    ...trail,
    action: "ops.charge.recheck.result",
    metadata: { bookingId: charge.bookingId, ...reading },
  });

  return { id, ...reading };
};

/** Locks the item and checks it still needs a human. */
const lockOpenItem = async (tx: Tx, targetType: OpsTarget, id: string) => {
  if (targetType === OpsTarget.REFUND) {
    const [row] = await tx
      .select()
      .from(bookingRefund)
      .where(eq(bookingRefund.id, id))
      .for("update");
    if (!row) throw notFound();
    if (!OPEN_REFUND.has(row.status)) throw conflict();
    return { bookingId: row.bookingId, status: row.status };
  }

  const [row] = await tx
    .select()
    .from(bookingCharge)
    .where(eq(bookingCharge.id, id))
    .for("update");
  if (!row) throw notFound();
  if (row.status !== BookingChargeStatus.REVIEW) throw conflict();
  return { bookingId: row.bookingId, status: row.status };
};

/** Marks one item handled (once). Money state is untouched. */
export const resolveOpsItem = ({
  targetType,
  id,
  note,
  actor,
}: {
  targetType: OpsTarget;
  id: string;
  note: string;
  actor: AuditActor;
}) =>
  db.transaction(async (tx) => {
    const item = await lockOpenItem(tx, targetType, id);

    const inserted = await tx
      .insert(opsResolution)
      .values({
        targetType,
        targetId: id,
        note,
        resolvedById: actor.id,
        resolvedByName: actor.name,
      })
      .onConflictDoNothing()
      .returning({ id: opsResolution.id });
    if (inserted.length !== 1) throw conflict();

    await writeAudit(tx, actor, {
      action:
        targetType === OpsTarget.REFUND
          ? "ops.refund.resolve"
          : "ops.charge.resolve",
      targetType,
      targetId: id,
      metadata: { bookingId: item.bookingId, status: item.status, note },
    });

    return { id, resolved: true };
  });
