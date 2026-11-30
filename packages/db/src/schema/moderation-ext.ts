import { sql } from "drizzle-orm";
import { check, index, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";

import { createdAt, pk, tstz } from "./_shared";
import { payout } from "./payments";

/**
 * An admin's claim on a PENDING payout, taken BEFORE the bank transfer is sent so two
 * operators never pay the same request. Only the claimer can settle or release it.
 * `transferReference` is set at settlement and is unique: one bank transfer settles one payout.
 * Actor columns are snapshots (no FK): the trail must survive account deletion.
 */
export const payoutClaim = pgTable(
  "payout_claim",
  {
    id: pk(),
    payoutId: text()
      .notNull()
      .unique()
      .references(() => payout.id, { onDelete: "restrict" }),
    claimedById: text().notNull(),
    claimedByName: text().notNull(),
    claimedAt: tstz().notNull().defaultNow(),
    transferReference: text(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("payout_claim_transfer_reference_key")
      .on(t.transferReference)
      .where(sql`${t.transferReference} IS NOT NULL`),
    index("payout_claim_claimed_by_idx").on(t.claimedById),
  ],
);

export type PayoutClaim = typeof payoutClaim.$inferSelect;

/**
 * An admin marked a money item that needs a human (a refund attempt or a charge
 * in REVIEW) as handled, with a note. It only takes the item off the Operations
 * queue: money state is never changed here (a REVIEW refund is still re-read by
 * the sweep, so a late refund still lands in the ledger).
 * Actor columns are snapshots (no FK), like the audit log.
 */
export const opsResolution = pgTable(
  "ops_resolution",
  {
    id: pk(),
    /** "booking_refund" | "booking_charge". */
    targetType: text().notNull(),
    targetId: text().notNull(),
    note: text().notNull(),
    resolvedById: text().notNull(),
    resolvedByName: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("ops_resolution_target_key").on(t.targetType, t.targetId),
    check(
      "ops_resolution_target_type_valid",
      sql`${t.targetType} IN ('booking_refund', 'booking_charge')`,
    ),
  ],
);

export type OpsResolution = typeof opsResolution.$inferSelect;
