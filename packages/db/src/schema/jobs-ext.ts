import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { createdAt, pk, tstz, updatedAt } from "./_shared";
import { user } from "./auth";

/**
 * Transactional email outbox. Other code inserts a row INSIDE its own transaction
 * (`enqueueEmail`), so the mail exists if and only if the change it announces was
 * committed. A job sends due rows in batches (claimed with `FOR UPDATE SKIP LOCKED`).
 *
 * `data` holds facts only (ids, amounts, ISO dates), never rendered text and never
 * an email address: the address is read from the user at send time.
 * `dedupeKey` is unique, so an event can never produce two emails.
 */
export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: pk(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    template: text().notNull(),
    /** "ar" | "en", copied from the recipient's saved locale when queued. */
    locale: text().notNull().default("ar"),
    data: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    dedupeKey: text().notNull(),
    /** PENDING → SENDING (leased) → SENT | FAILED (gave up) | SKIPPED (nothing to send). */
    status: text().notNull().default("PENDING"),
    attempts: integer().notNull().default(0),
    /** When the row is next due. While SENDING it is the lease expiry. */
    nextAttemptAt: tstz().notNull().defaultNow(),
    sentAt: tstz(),
    lastError: text(),
    /**
     * Why the last failure happened, for a safe manual retry: NOT_SENT = the
     * provider explicitly refused it or it never reached the provider;
     * AMBIGUOUS = timeout / lost worker / unknown (the provider may have
     * accepted it). Sticky: once AMBIGUOUS, it stays so. Null = no failure
     * recorded (or a row from before this column: treated as AMBIGUOUS).
     */
    failureKind: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("email_outbox_dedupe_key").on(t.dedupeKey),
    check(
      "email_outbox_failure_kind_valid",
      sql`${t.failureKind} IS NULL OR ${t.failureKind} IN ('NOT_SENT', 'AMBIGUOUS')`,
    ),
    check(
      "email_outbox_status_valid",
      sql`${t.status} IN ('PENDING', 'SENDING', 'SENT', 'FAILED', 'SKIPPED')`,
    ),
    /* Due-work scan: only rows that still need a send. */
    index("email_outbox_due_idx")
      .on(t.nextAttemptAt)
      .where(sql`${t.status} IN ('PENDING', 'SENDING')`),
    index("email_outbox_user_idx").on(t.userId),
  ],
);

/** One row per scheduled-job run, for the admin to read later. */
export const jobRun = pgTable(
  "job_run",
  {
    id: pk(),
    name: text().notNull(),
    startedAt: tstz().notNull().defaultNow(),
    finishedAt: tstz(),
    counts: jsonb().$type<Record<string, unknown>>(),
    error: text(),
  },
  (t) => [index("job_run_name_started_idx").on(t.name, t.startedAt)],
);

export type EmailOutbox = typeof emailOutbox.$inferSelect;
export type NewEmailOutbox = typeof emailOutbox.$inferInsert;
export type JobRun = typeof jobRun.$inferSelect;
