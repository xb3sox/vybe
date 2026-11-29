/**
 * Outbox sender. Rows are CLAIMED (status SENDING + a lease in `nextAttemptAt`) in one
 * short statement using `FOR UPDATE SKIP LOCKED`, sent outside any transaction, then
 * settled. Two workers never claim the same row; a crashed worker row is re-claimed
 * when its lease runs out. Failures back off exponentially up to MAX_ATTEMPTS.
 */
import { and, eq, inArray, lte, sql } from "@workspace/db";
import { emailOutbox } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { sendEmail } from "@workspace/email/server";
import { logger } from "@workspace/shared/logger";

import { buildMessage } from "./payloads";

import type { EmailOutbox } from "@workspace/db/schema";
import type { EmailTemplate } from "@workspace/email";

export const MAX_ATTEMPTS = 6;
const LEASE_MS = 5 * 60_000;
const BACKOFF_BASE_MS = 60_000;
const BACKOFF_CAP_MS = 6 * 60 * 60_000;

/** 1 min, 2, 4, 8, 16 ... capped at 6 h. `attempts` is the number of tries so far. */
export const backoffMs = (attempts: number) =>
  Math.min(BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1), BACKOFF_CAP_MS);

export interface Delivery {
  to: string;
  template: EmailTemplate;
  locale: string;
  variables: Record<string, unknown>;
}
export type Deliver = (message: Delivery) => Promise<unknown>;

const defaultDeliver: Deliver = (message) =>
  sendEmail({
    to: message.to,
    template: message.template,
    locale: message.locale,
    variables: message.variables as never,
  });

const claim = (now: Date, limit: number) =>
  db.transaction(async (tx) => {
    const due = tx
      .select({ id: emailOutbox.id })
      .from(emailOutbox)
      .where(
        and(
          inArray(emailOutbox.status, ["PENDING", "SENDING"]),
          lte(emailOutbox.nextAttemptAt, now),
          sql`${emailOutbox.attempts} < ${MAX_ATTEMPTS}`,
        ),
      )
      .orderBy(emailOutbox.nextAttemptAt)
      .limit(limit)
      .for("update", { skipLocked: true });

    return tx
      .update(emailOutbox)
      .set({
        status: "SENDING",
        attempts: sql`${emailOutbox.attempts} + 1`,
        nextAttemptAt: new Date(now.getTime() + LEASE_MS),
      })
      .where(
        and(
          inArray(emailOutbox.id, due),
          inArray(emailOutbox.status, ["PENDING", "SENDING"]),
        ),
      )
      .returning();
  });

/** Settles a claimed row, but only while this worker still holds the lease. */
const settle = (
  row: EmailOutbox,
  patch: Partial<typeof emailOutbox.$inferInsert>,
) =>
  db
    .update(emailOutbox)
    .set(patch)
    .where(
      and(
        eq(emailOutbox.id, row.id),
        eq(emailOutbox.status, "SENDING"),
        eq(emailOutbox.attempts, row.attempts),
      ),
    );

export interface SendOutboxResult {
  claimed: number;
  sent: number;
  skipped: number;
  retried: number;
  failed: number;
}

export const sendOutbox = async (
  options: { now?: Date; limit?: number; deliver?: Deliver } = {},
): Promise<SendOutboxResult> => {
  const now = options.now ?? new Date();
  const deliver = options.deliver ?? defaultDeliver;
  const result: SendOutboxResult = {
    claimed: 0,
    sent: 0,
    skipped: 0,
    retried: 0,
    failed: 0,
  };

  /* A row whose last allowed attempt died with its worker is given up, not retried forever. */
  const abandoned = await db
    .update(emailOutbox)
    .set({
      status: "FAILED",
      lastError: "gave up: worker lost on last attempt",
    })
    .where(
      and(
        eq(emailOutbox.status, "SENDING"),
        lte(emailOutbox.nextAttemptAt, now),
        sql`${emailOutbox.attempts} >= ${MAX_ATTEMPTS}`,
      ),
    )
    .returning({ id: emailOutbox.id });
  result.failed += abandoned.length;

  const rows = await claim(now, options.limit ?? 25);
  result.claimed = rows.length;

  for (const row of rows) {
    try {
      const message = await buildMessage(row);
      if (!message) {
        await settle(row, { status: "SKIPPED", lastError: null });
        result.skipped += 1;
        continue;
      }
      await deliver(message);
      await settle(row, {
        status: "SENT",
        sentAt: new Date(),
        lastError: null,
      });
      result.sent += 1;
    } catch (error) {
      const text = (
        error instanceof Error ? error.message : String(error)
      ).slice(0, 500);
      logger.error(error, `email outbox ${row.template} failed`);
      if (row.attempts >= MAX_ATTEMPTS) {
        await settle(row, { status: "FAILED", lastError: text });
        result.failed += 1;
      } else {
        await settle(row, {
          status: "PENDING",
          lastError: text,
          nextAttemptAt: new Date(now.getTime() + backoffMs(row.attempts)),
        });
        result.retried += 1;
      }
    }
  }
  return result;
};
