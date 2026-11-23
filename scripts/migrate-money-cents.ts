/// <reference types="bun-types" />
/**
 * [T2] Dev-DB money migration: Float dollars ×100 → INTEGER cents.
 *
 * Rebuilds the 4 money tables (Experience, Booking, Payment, Payout) of the
 * SQLite database pointed to by DATABASE_URL, converting the 9 legacy REAL
 * dollar columns to INTEGER cents while preserving EVERY row and every
 * non-money column verbatim.
 *
 * The new table shapes are the EXACT DDL Prisma generates for the new
 * (integer-cents) schema — copied verbatim from a throwaway push, so the
 * rebuilt tables are byte-identical to what `prisma db push` would create.
 *
 * Usage:  bun scripts/migrate-money-cents.ts
 * (the lead runs this AFTER the code refactor lands; it is NOT part of any
 *  automated flow and must never run against db/test.db)
 *
 * Safety properties:
 *  - Idempotent: a table is skipped when its target cents column already
 *    exists with declared type INTEGER (PRAGMA table_info probe).
 *  - PRAGMA busy_timeout=8000 and foreign_keys=OFF before, foreign_keys=ON
 *    after; each table rebuild runs inside one transaction (create → copy →
 *    drop → rename → recreate indexes).
 *  - Per-table row counts before/after plus a whole-row checksum (converted
 *    money sums + non-money text lengths) are compared; ANY mismatch exits
 *    non-zero.
 */
import path from "node:path";
import { Database } from "bun:sqlite";

// ---------------------------------------------------------------- connection
const rawUrl = process.env.DATABASE_URL ?? "file:./db/custom.db";
if (!rawUrl.startsWith("file:"))
  fail(`Unsupported DATABASE_URL (expected a sqlite file: URL): ${rawUrl}`);
const dbPath = path.resolve(import.meta.dir, "..", rawUrl.slice("file:".length));

function fail(msg: string): never {
  console.error(`[migrate-money-cents] FATAL: ${msg}`);
  process.exit(1);
}

// --------------------------------------------------- exact new-schema DDL
// Verbatim from a throwaway `prisma db push` of the integer-cents schema
// (sqlite_master of a fresh database). Do not hand-edit.
const NEW_TABLES: Record<string, string> = {
  Experience: `CREATE TABLE "Experience" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "hostId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "tagline" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "tags" TEXT NOT NULL DEFAULT '[]',
    "city" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "lat" REAL NOT NULL,
    "lng" REAL NOT NULL,
    "meetingPoint" TEXT,
    "priceCents" INTEGER NOT NULL,
    "durationMins" INTEGER NOT NULL,
    "maxGuests" INTEGER NOT NULL,
    "minGuests" INTEGER NOT NULL DEFAULT 1,
    "images" TEXT NOT NULL DEFAULT '[]',
    "highlights" TEXT NOT NULL DEFAULT '[]',
    "included" TEXT NOT NULL DEFAULT '[]',
    "toBring" TEXT NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "suspendedByAdmin" BOOLEAN NOT NULL DEFAULT false,
    "pausedBySuspension" BOOLEAN NOT NULL DEFAULT false,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "rating" REAL NOT NULL DEFAULT 0,
    "reviewCount" INTEGER NOT NULL DEFAULT 0,
    "popularity" INTEGER NOT NULL DEFAULT 0,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "bookingCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Experience_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
)`,
  Booking: `CREATE TABLE "Booking" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "experienceId" TEXT NOT NULL,
    "availabilityId" TEXT NOT NULL,
    "guests" INTEGER NOT NULL,
    "unitPriceCents" INTEGER NOT NULL,
    "subtotalCents" INTEGER NOT NULL,
    "serviceFeeCents" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "refundCents" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" DATETIME,
    "cancelReason" TEXT,
    CONSTRAINT "Booking_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Booking_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Booking_experienceId_fkey" FOREIGN KEY ("experienceId") REFERENCES "Experience" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Booking_availabilityId_fkey" FOREIGN KEY ("availabilityId") REFERENCES "Availability" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
)`,
  Payment: `CREATE TABLE "Payment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "bookingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "method" TEXT NOT NULL DEFAULT 'CARD',
    "cardBrand" TEXT NOT NULL,
    "cardLast4" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PAID',
    "refundCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Payment_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Payment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
)`,
  Payout: `CREATE TABLE "Payout" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "hostId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'BANK_TRANSFER',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Payout_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
)`,
};

/** legacy REAL dollar column → new INTEGER cents column */
const MONEY_MAP: Record<string, Record<string, string>> = {
  Experience: { price: "priceCents" },
  Booking: {
    unitPrice: "unitPriceCents",
    subtotal: "subtotalCents",
    serviceFee: "serviceFeeCents",
    totalAmount: "totalCents",
    refundAmount: "refundCents",
  },
  Payment: { amount: "amountCents", refundAmount: "refundCents" },
  Payout: { amount: "amountCents" },
};

/** one sentinel cents column per table drives the idempotency probe */
const SENTINEL: Record<string, string> = {
  Experience: "priceCents",
  Booking: "totalCents",
  Payment: "amountCents",
  Payout: "amountCents",
};

// longest-first so totalAmount/refundAmount/unitPrice win over amount/price
const RENAME_TOKENS: Array<[RegExp, string]> = [
  [/totalAmount/g, "totalCents"],
  [/refundAmount/g, "refundCents"],
  [/unitPrice/g, "unitPriceCents"],
  [/serviceFee/g, "serviceFeeCents"],
  [/subtotal/g, "subtotalCents"],
  [/\bamount\b/g, "amountCents"],
  [/\bprice\b/g, "priceCents"],
];

function renameTokens(sql: string): string {
  let out = sql;
  for (const [re, to] of RENAME_TOKENS) out = out.replace(re, to);
  return out;
}

interface ColInfo {
  name: string;
  type: string;
}

console.log(`[migrate-money-cents] database: ${dbPath}`);
const db = new Database(dbPath);
db.run("PRAGMA busy_timeout=8000;");
db.run("PRAGMA foreign_keys=OFF;");

let failures = 0;

try {
  for (const [table, createSql] of Object.entries(NEW_TABLES)) {
    const money = MONEY_MAP[table];
    const sentinel = SENTINEL[table];

    const cols = db
      .query(`PRAGMA table_info("${table}")`)
      .all() as unknown as ColInfo[];
    if (cols.length === 0) {
      console.error(`[migrate-money-cents] ${table}: table missing — nothing to do`);
      failures++;
      continue;
    }

    // ---------- idempotency: already migrated? ----------
    const sentinelCol = cols.find((c) => c.name === sentinel);
    if (sentinelCol && sentinelCol.type.toUpperCase() === "INTEGER") {
      console.log(
        `[migrate-money-cents] ${table}: already integer cents ("${sentinel}" INTEGER present) — skipped`
      );
      continue;
    }
    for (const newCol of Object.values(money)) {
      const legacy = cols.find((c) => c.name === newCol);
      if (legacy && legacy.type.toUpperCase() !== "INTEGER") {
        fail(`${table}: column "${newCol}" exists with non-INTEGER type ${legacy.type} — unexpected schema`);
      }
    }

    // ---------- build the column mapping from the new DDL ----------
    const body = createSql.slice(createSql.indexOf("(") + 1, createSql.lastIndexOf(")"));
    const colDefs = body
      .split(",\n")
      .map((s) => s.trim())
      .filter((s) => s.startsWith('"'))
      .map((s) => s.slice(1, s.indexOf('"', 1)));
    if (colDefs.length === 0) fail(`${table}: could not parse the new DDL column list`);

    const oldNames = cols.map((c) => c.name);
    const selectExprs: string[] = [];
    for (const newCol of colDefs) {
      const legacyCol = Object.entries(money).find(([, n]) => n === newCol)?.[0];
      if (legacyCol) {
        if (!oldNames.includes(legacyCol))
          fail(`${table}: legacy money column "${legacyCol}" not found`);
        selectExprs.push(`CAST(ROUND("${legacyCol}" * 100) AS INTEGER)`);
        continue;
      }
      if (!oldNames.includes(newCol))
        fail(`${table}: new-schema column "${newCol}" missing in the current table — schema drift beyond the money rename`);
      selectExprs.push(`"${newCol}"`);
    }
    // unexpected extra legacy columns would be silently lost — refuse
    for (const oldName of oldNames) {
      if (!Object.keys(money).includes(oldName) && !colDefs.includes(oldName))
        fail(`${table}: legacy column "${oldName}" has no counterpart in the new schema — refusing to drop data`);
    }

    // ---------- pre-flight snapshot: counts, checksums, index SQL ----------
    const before = db.query(`SELECT COUNT(*) AS n FROM "${table}"`).get() as { n: number };
    const chkExprsBefore = colDefs.map((c) => {
      const legacyCol = Object.entries(money).find(([, n]) => n === c)?.[0];
      return legacyCol
        ? `IFNULL(CAST(ROUND("${legacyCol}" * 100) AS INTEGER), 0)`
        : `IFNULL(LENGTH(CAST("${c}" AS TEXT)), 0)`;
    });
    const chkBefore = db
      .query(`SELECT IFNULL(SUM(${chkExprsBefore.join(" + ")}), 0) AS chk FROM "${table}"`)
      .get() as { chk: number };

    // read the index SQL BEFORE the drop (the drop deletes them)
    const indexSqls = (
      db
        .query(
          `SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name=? AND sql IS NOT NULL`
        )
        .all(table) as Array<{ sql: string }>
    ).map((r) => renameTokens(r.sql));

    // ---------- rebuild inside one transaction ----------
    db.run("BEGIN");
    try {
      db.run(createSql.replace(`CREATE TABLE "${table}"`, `CREATE TABLE "__${table}_cents_new"`));
      db.run(
        `INSERT INTO "__${table}_cents_new" (${colDefs.map((c) => `"${c}"`).join(", ")}) ` +
          `SELECT ${selectExprs.join(", ")} FROM "${table}";`
      );
      db.run(`DROP TABLE "${table}";`);
      db.run(`ALTER TABLE "__${table}_cents_new" RENAME TO "${table}";`);
      for (const idxSql of indexSqls) db.run(`${idxSql};`);
      db.run("COMMIT");
    } catch (err) {
      db.run("ROLLBACK");
      throw err;
    }

    // ---------- verify ----------
    const after = db.query(`SELECT COUNT(*) AS n FROM "${table}"`).get() as { n: number };
    const chkExprsAfter = colDefs.map((c) =>
      Object.values(money).includes(c)
        ? `IFNULL("${c}", 0)`
        : `IFNULL(LENGTH(CAST("${c}" AS TEXT)), 0)`
    );
    const chkAfter = db
      .query(`SELECT IFNULL(SUM(${chkExprsAfter.join(" + ")}), 0) AS chk FROM "${table}"`)
      .get() as { chk: number };

    const countOk = after.n === before.n;
    const chkOk = Number(chkAfter.chk) === Number(chkBefore.chk);
    console.log(
      `[migrate-money-cents] ${table}: rows ${before.n} → ${after.n} (${countOk ? "OK" : "MISMATCH"}), checksum ${chkBefore.chk} → ${chkAfter.chk} (${chkOk ? "OK" : "MISMATCH"})`
    );
    if (!countOk || !chkOk) failures++;
  }
} finally {
  db.run("PRAGMA foreign_keys=ON;");
  db.close();
}

if (failures > 0) fail(`${failures} table(s) failed verification`);
console.log("[migrate-money-cents] done: all money columns are integer cents");
