-- [R63/A3-M5 + A2-M4] register-drain wave 1 schema additions. Generated to
-- mirror the prisma db push output for this round's additive columns
-- (hand-written ALTER TABLE ADD COLUMN set — every column nullable, so the
-- push is data-loss-free); marked applied with 'migrate resolve --applied'
-- against the db-push-built dev database exactly like 1_reconcile_drift
-- (R56), so the migration history and the live schema agree and fresh
-- environments replay 0_init + 1_reconcile_drift + this file.
--
-- Report: resolution audit trail (resolvedBy snapshot id/name + timestamp —
--         no FK on purpose: cascade-free so admin deletion can't vanish it).
-- Payout: masked destination label snapshotted at request time.
-- User:   payout destination defaults (masked label only — full account
--         numbers are never persisted anywhere).

-- AlterTable
ALTER TABLE "Report" ADD COLUMN "resolvedById" TEXT;
ALTER TABLE "Report" ADD COLUMN "resolvedByName" TEXT;
ALTER TABLE "Report" ADD COLUMN "resolvedAt" DATETIME;

-- AlterTable
ALTER TABLE "Payout" ADD COLUMN "destinationLabel" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN "payoutMethod" TEXT;
ALTER TABLE "User" ADD COLUMN "payoutDestination" TEXT;
