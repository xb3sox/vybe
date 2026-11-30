/**
 * Operations › background work: scheduled job runs (read-only) and the email
 * outbox (failed / still queued rows, with a retry for a FAILED row).
 * Recipients are masked here: a full address never reaches the admin UI.
 */
import { and, count, desc, eq, inArray } from "@workspace/db";
import { emailOutbox, jobRun, user } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { OutboxFailureKind, redactEmails } from "../jobs/outbox";
import { conflict, notFound, writeAudit } from "./audit";
import { OpsEmailFilter } from "./schemas";

import type { AuditActor } from "./audit";
import type { emailsQuerySchema, pageSchema } from "./schemas";
import type * as z from "zod";

type PageQuery = z.infer<typeof pageSchema>;
type EmailsQuery = z.infer<typeof emailsQuerySchema>;

const EMAIL_STATUSES: Record<OpsEmailFilter, string[]> = {
  FAILED: ["FAILED"],
  PENDING: ["PENDING", "SENDING"],
};

/** `sara@example.com` → `s***@e***.com` (enough to tell rows apart, not to contact anyone). */
export const maskEmail = (email: string) => {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "***";
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";

  return `${local.slice(0, 1)}***@${host.slice(0, 1)}***${tld}`;
};

export type JobRunResult = "running" | "ok" | "failed";

const resultOf = (row: {
  error: string | null;
  finishedAt: Date | null;
}): JobRunResult => {
  if (row.error) return "failed";
  return row.finishedAt ? "ok" : "running";
};

/** Newest first. `durationMs` is null while the run has not finished. */
export const listJobRuns = async ({ page, perPage }: PageQuery) => {
  const [rows, total] = await Promise.all([
    db
      .select({
        id: jobRun.id,
        name: jobRun.name,
        startedAt: jobRun.startedAt,
        finishedAt: jobRun.finishedAt,
        error: jobRun.error,
      })
      .from(jobRun)
      .orderBy(desc(jobRun.startedAt), desc(jobRun.id))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db.select({ value: count() }).from(jobRun),
  ]);

  const items = rows.map((row) => ({
    ...row,
    durationMs: row.finishedAt
      ? row.finishedAt.getTime() - row.startedAt.getTime()
      : null,
    result: resultOf(row),
  }));

  return { items, total: total[0]?.value ?? 0, page, perPage };
};

const emailWhere = (status: OpsEmailFilter) =>
  inArray(emailOutbox.status, EMAIL_STATUSES[status]);

export const countOpsEmails = async () => {
  const [[failed], [pending]] = await Promise.all([
    db
      .select({ value: count() })
      .from(emailOutbox)
      .where(emailWhere(OpsEmailFilter.FAILED)),
    db
      .select({ value: count() })
      .from(emailOutbox)
      .where(emailWhere(OpsEmailFilter.PENDING)),
  ]);

  return { failed: failed?.value ?? 0, pending: pending?.value ?? 0 };
};

/**
 * A manual retry is safe only when no try could have been delivered: FAILED
 * and every failure known to be before provider acceptance. Unknown (rows from
 * before `failureKind` existed) counts as ambiguous.
 */
const isRetryable = (row: { status: string; failureKind: string | null }) =>
  row.status === "FAILED" && row.failureKind === OutboxFailureKind.NOT_SENT;

/** Newest first. */
export const listOpsEmails = async ({ page, perPage, status }: EmailsQuery) => {
  const where = emailWhere(status);
  const [rows, total] = await Promise.all([
    db
      .select({
        id: emailOutbox.id,
        template: emailOutbox.template,
        status: emailOutbox.status,
        attempts: emailOutbox.attempts,
        lastError: emailOutbox.lastError,
        failureKind: emailOutbox.failureKind,
        nextAttemptAt: emailOutbox.nextAttemptAt,
        createdAt: emailOutbox.createdAt,
        email: user.email,
      })
      .from(emailOutbox)
      .innerJoin(user, eq(user.id, emailOutbox.userId))
      .where(where)
      .orderBy(desc(emailOutbox.createdAt), desc(emailOutbox.id))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db.select({ value: count() }).from(emailOutbox).where(where),
  ]);

  const items = rows.map(({ email, lastError, failureKind, ...row }) => ({
    ...row,
    recipient: maskEmail(email),
    /* Older rows were stored raw: redact on the way out too. */
    lastError: lastError ? redactEmails(lastError) : null,
    /* Only a failure known to have sent nothing may be sent again. */
    canRetry: isRetryable({ status: row.status, failureKind }),
  }));

  return { items, total: total[0]?.value ?? 0, page, perPage };
};

/**
 * Puts a FAILED row back in the queue (the same row: its unique `dedupeKey`
 * still stops a second email for the event). Only FAILED rows whose failures
 * all happened before the provider accepted anything qualify (an ambiguous
 * one stays for a human: re-sending could deliver it twice), so a
 * row a worker holds (SENDING) or already SENT is never touched. `attempts`
 * restarts at 0: a late settle from a lost worker matches on its own attempt
 * number and can no longer touch the row.
 */
export const retryEmail = ({ id, actor }: { id: string; actor: AuditActor }) =>
  db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.id, id))
      .for("update");
    if (!row) throw notFound();
    if (row.status !== "FAILED") throw conflict();
    if (!isRetryable(row)) {
      throw new HttpException(HttpStatusCode.CONFLICT, {
        code: "moderation:error.emailMaybeDelivered",
      });
    }

    const [queued] = await tx
      .update(emailOutbox)
      .set({ status: "PENDING", attempts: 0, nextAttemptAt: new Date() })
      .where(and(eq(emailOutbox.id, id), eq(emailOutbox.status, "FAILED")))
      .returning({ id: emailOutbox.id });
    if (!queued) throw conflict();

    await writeAudit(tx, actor, {
      action: "ops.email.retry",
      targetType: "email_outbox",
      targetId: id,
      metadata: {
        template: row.template,
        previousAttempts: row.attempts,
        lastError: row.lastError ? redactEmails(row.lastError) : null,
        failureKind: row.failureKind,
      },
    });

    return { id, status: "PENDING" };
  });
