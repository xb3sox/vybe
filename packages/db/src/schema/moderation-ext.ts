import { sql } from "drizzle-orm";
import { index, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";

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
