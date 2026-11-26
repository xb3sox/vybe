-- [R67/B1+A5-H1] email verification — hand-written to mirror the prisma db
-- push output for this round's additive changes (two nullable User columns —
-- every existing row stays live, no data loss; one new token table + its
-- indexes), following the 2_r63/3_r64 house migration pattern: the dev
-- database is db-push-built, so the push applies the DDL live and this file
-- records it; fresh environments replay 0_init + 1_reconcile_drift +
-- 2_r63 + 3_r64 + this file to reach the same schema.
--
-- User.emailVerifiedAt: soft verification marker (null = unverified; set by
--                       the atomic single-use claim in verify-email).
-- User.welcomeSeenAt:   account-scoped one-time welcome flag (register no
--                       longer mints a session under the B1 wire change).
-- EmailVerificationToken: the PasswordResetToken pattern verbatim (SHA-256
--                       digest only, single-use, one live token per account).

-- AlterTable
ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "welcomeSeenAt" DATETIME;

-- CreateTable
CREATE TABLE "EmailVerificationToken" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "usedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailVerificationToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailVerificationToken_tokenHash_key" ON "EmailVerificationToken"("tokenHash");
CREATE INDEX "EmailVerificationToken_userId_idx" ON "EmailVerificationToken"("userId");

-- Backfill (R67/RV-M5): accounts that predate the welcome feature are
-- grandfathered as having seen it — the step is a first-time-account moment,
-- and existing users must not meet it as a surprise on their next sign-in.
-- Rows created after this migration (fresh registrations) keep NULL and DO
-- get the one-time welcome on first login. Applied identically to the live
-- dev database (db-push-built) at round time.
UPDATE "User" SET "welcomeSeenAt" = CURRENT_TIMESTAMP WHERE "welcomeSeenAt" IS NULL;
