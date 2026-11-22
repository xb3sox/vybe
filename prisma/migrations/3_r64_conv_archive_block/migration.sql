-- [R64/A4-M3] conversation archive + user blocks — the register head item the
-- R63 disposition queued as "the next schema round's head item". Hand-written
-- to mirror the prisma db push output for this round's additive changes
-- (two nullable Conversation columns — every existing row stays live, no
-- data loss; one new junction-style table + its indexes), following the
-- 2_r63_report_audit_payout_dest (R63) house migration pattern: the dev
-- database is db-push-built, so the push applies the DDL live and this file
-- records it; fresh environments replay 0_init + 1_reconcile_drift +
-- 2_r63_report_audit_payout_dest + this file to reach the same schema.
--
-- Conversation: per-side archive markers (archivedAAt/archivedBAt mirror the
--               lastReadAAt/lastReadBAt naming pattern — archive is per-user;
--               cleared on the RECIPIENT side when a new message lands so the
--               thread unarchives itself).
-- BlockedUser:  directional blocks (blocker -> blocked), unique ordered pair,
--               cascade-cleaned with either user row.

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN "archivedAAt" DATETIME;
ALTER TABLE "Conversation" ADD COLUMN "archivedBAt" DATETIME;

-- CreateTable
CREATE TABLE "BlockedUser" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "blockerId" TEXT NOT NULL,
    "blockedId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BlockedUser_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BlockedUser_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "BlockedUser_blockerId_blockedId_key" ON "BlockedUser"("blockerId", "blockedId");
CREATE INDEX "BlockedUser_blockerId_idx" ON "BlockedUser"("blockerId");
CREATE INDEX "BlockedUser_blockedId_idx" ON "BlockedUser"("blockedId");
