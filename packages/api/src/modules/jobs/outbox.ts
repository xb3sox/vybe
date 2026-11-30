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
/* Per-row lease, claimed right before that row is sent; the provider call is bounded below it. */
const LEASE_MS = 3 * 60_000;
export const DELIVER_TIMEOUT_MS = 60_000;
const BACKOFF_BASE_MS = 60_000;
const BACKOFF_CAP_MS = 6 * 60 * 60_000;

/** 1 min, 2, 4, 8, 16 ... capped at 6 h. `attempts` is the number of tries so far. */
export const backoffMs = (attempts: number) =>
  Math.min(BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1), BACKOFF_CAP_MS);

export interface Delivery {
  /** The outbox row id: a stable Message-ID so a re-send is recognisable downstream. */
  id: string;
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
    messageId: message.id,
  });

/** Rejects after `ms` so one stuck provider call cannot outlive its lease. */
const withTimeout = async <T>(work: Promise<T>, ms: number) => {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("delivery timed out")), ms);
    timer.unref();
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
};

/** Email addresses inside provider error text are replaced: the admin UI and the audit trail show it. */
export const redactEmails = (text: string) =>
  text.replaceAll(/[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+/g, "[email]");

export const OutboxFailureKind = {
  /** Explicitly refused by the provider, or never handed to it: nothing was delivered. */
  NOT_SENT: "NOT_SENT",
  /** Timeout, lost worker or unknown error: the provider may have accepted it. */
  AMBIGUOUS: "AMBIGUOUS",
} as const;
export type OutboxFailureKind =
  (typeof OutboxFailureKind)[keyof typeof OutboxFailureKind];

/** An SMTP reply code (4xx/5xx) means the server refused the message. */
const isExplicitRefusal = (error: unknown) => {
  const code = (error as { responseCode?: unknown } | null)?.responseCode;
  return typeof code === "number" && code >= 400 && code < 600;
};

/** Once a try was ambiguous the row stays ambiguous (that try may have been delivered). */
const stickyKind = (kind: OutboxFailureKind) =>
  sql`CASE WHEN ${emailOutbox.failureKind} = 'AMBIGUOUS' THEN 'AMBIGUOUS' ELSE ${kind} END`;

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
  patch: Parameters<ReturnType<typeof db.update<typeof emailOutbox>>["set"]>[0],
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
  options: {
    now?: Date;
    limit?: number;
    deliver?: Deliver;
    deliverTimeoutMs?: number;
    /** Epoch ms after which no new row is claimed. */
    deadline?: number;
  } = {},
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
      failureKind: OutboxFailureKind.AMBIGUOUS,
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

  const limit = options.limit ?? 25;
  const timeoutMs = options.deliverTimeoutMs ?? DELIVER_TIMEOUT_MS;

  while (result.claimed < limit) {
    if (options.deadline !== undefined && Date.now() >= options.deadline) break;
    /* One row at a time: its lease starts now, not when the batch began. */
    const [row] = await claim(now, 1);
    if (!row) break;
    result.claimed += 1;

    /* Until the provider is called, a failure means nothing was sent. */
    let isHandedOver = false;
    try {
      const message = await buildMessage(row, now);
      if (!message) {
        await settle(row, { status: "SKIPPED", lastError: null });
        result.skipped += 1;
        continue;
      }
      isHandedOver = true;
      await withTimeout(deliver(message), timeoutMs);
      await settle(row, {
        status: "SENT",
        sentAt: new Date(),
        lastError: null,
      });
      result.sent += 1;
    } catch (error) {
      const text = redactEmails(
        error instanceof Error ? error.message : String(error),
      ).slice(0, 500);
      const failureKind = stickyKind(
        !isHandedOver || isExplicitRefusal(error)
          ? OutboxFailureKind.NOT_SENT
          : OutboxFailureKind.AMBIGUOUS,
      );
      logger.error(error, `email outbox ${row.template} failed`);
      if (row.attempts >= MAX_ATTEMPTS) {
        await settle(row, { status: "FAILED", lastError: text, failureKind });
        result.failed += 1;
      } else {
        await settle(row, {
          status: "PENDING",
          lastError: text,
          failureKind,
          nextAttemptAt: new Date(now.getTime() + backoffMs(row.attempts)),
        });
        result.retried += 1;
      }
    }
  }
  return result;
};
