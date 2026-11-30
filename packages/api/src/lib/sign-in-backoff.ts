/**
 * Sign-in backoff per (email, client source), ON TOP of the fixed-window
 * limits in `rate-limits.ts` (per IP, and per email). The fixed windows alone
 * let one source try `signInAccount.limit` passwords every window, forever;
 * here that source's consecutive failures grow a lock window instead:
 *
 *   failures < 10      no lock (the fixed windows still apply)
 *   10th failure       locked 15 min (the fixed window's own length)
 *   each one after     the lock doubles: 30 min, 1 h, 2 h, … capped at 24 h
 *
 * The source is the trusted client IP, or the one shared fallback bucket when
 * there is none — so an attacker who knows an email can only lock THEIR OWN
 * source out of it, never the real owner signing in from elsewhere. When an
 * escalated lock runs out, exactly ONE trial attempt is admitted (reserved
 * atomically); parallel requests stay locked until it is decided.
 *
 * A successful sign-in clears it; failures are forgotten after 48 h without
 * one. Known and unknown emails behave the same (same 429, same timing). It
 * reuses the `rate_limit` table (hashed `rl:` key, `count` = consecutive
 * failures, `last_request` = time of the last failure or trial); the jobs
 * purge drops idle rows.
 */
import { and, eq, sql } from "@workspace/db";
import { rateLimit } from "@workspace/db/schema";
import { db } from "@workspace/db/server";

import { isUniqueViolation, rateLimitKey } from "./rate-limit";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const SIGN_IN_BACKOFF = {
  /** Failures before the first lock (same as the per-account window limit). */
  freeFailures: 10,
  firstLockMs: 15 * MINUTE,
  maxLockMs: 24 * HOUR,
  /** Failures older than this (since the last one) no longer count. */
  memoryMs: 48 * HOUR,
} as const;

const RULE = { name: "sign-in:backoff", limit: 0, windowMs: 0 } as const;

/** One backoff per email AND client source (trusted IP or the shared fallback). */
export const signInBackoffKey = (email: string, source: string) =>
  rateLimitKey(RULE, `${email}\n${source}`);

/** How long a source is locked after `failures` consecutive failures. */
export const signInLockMs = (failures: number) => {
  if (failures < SIGN_IN_BACKOFF.freeFailures) return 0;
  const doublings = Math.min(failures - SIGN_IN_BACKOFF.freeFailures, 20);
  return Math.min(
    SIGN_IN_BACKOFF.firstLockMs * 2 ** doublings,
    SIGN_IN_BACKOFF.maxLockMs,
  );
};

interface BackoffRow {
  count: number;
  lastRequest: number;
}

export interface SignInAdmission {
  /** Seconds to wait (429); 0 = the attempt may go ahead. */
  retryAfter: number;
  /** This attempt is the one trial after an escalated lock (already counted as a failure). */
  trial: BackoffRow | null;
}

const readRow = async (key: string): Promise<BackoffRow | undefined> => {
  const [row] = await db
    .select({ count: rateLimit.count, lastRequest: rateLimit.lastRequest })
    .from(rateLimit)
    .where(eq(rateLimit.key, key));
  return row;
};

const remainingSeconds = (row: BackoffRow, now: number) => {
  const remaining = row.lastRequest + signInLockMs(row.count) - now;
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
};

/**
 * May this (email, source) try a password now? Below the threshold: yes.
 * Locked: no, with the seconds left. Escalated lock just expired: only the
 * request that atomically reserves the trial (counted as a failure up front,
 * so every parallel request sees a fresh lock) goes ahead.
 */
export const admitSignIn = async (
  email: string,
  source: string,
  now = Date.now(),
): Promise<SignInAdmission> => {
  const key = signInBackoffKey(email, source);
  const row = await readRow(key);
  if (
    !row ||
    now - row.lastRequest >= SIGN_IN_BACKOFF.memoryMs ||
    row.count < SIGN_IN_BACKOFF.freeFailures
  ) {
    return { retryAfter: 0, trial: null };
  }

  const waiting = remainingSeconds(row, now);
  if (waiting > 0) return { retryAfter: waiting, trial: null };

  /* Compare-and-set on the row we read: one winner, everyone else re-reads a lock. */
  const reserved = await db
    .update(rateLimit)
    .set({ count: row.count + 1, lastRequest: now })
    .where(
      and(
        eq(rateLimit.key, key),
        eq(rateLimit.count, row.count),
        eq(rateLimit.lastRequest, row.lastRequest),
      ),
    )
    .returning({ key: rateLimit.key });
  if (reserved.length === 1) return { retryAfter: 0, trial: row };

  const current = await readRow(key);
  return {
    retryAfter: Math.max(1, current ? remainingSeconds(current, now) : 1),
    trial: null,
  };
};

/** One more failed sign-in for this (email, source) (atomic; starts over after the memory window). */
export const recordSignInFailure = async (
  email: string,
  source: string,
  now = Date.now(),
) => {
  const key = signInBackoffKey(email, source);
  const isForgotten = sql`"rate_limit"."last_request" <= ${now - SIGN_IN_BACKOFF.memoryMs}`;
  const upsert = () =>
    db
      .insert(rateLimit)
      .values({ id: key, key, count: 1, lastRequest: now })
      .onConflictDoUpdate({
        target: rateLimit.key,
        set: {
          count: sql`CASE WHEN ${isForgotten} THEN 1 ELSE "rate_limit"."count" + 1 END`,
          lastRequest: now,
        },
      });

  try {
    await upsert();
  } catch (error) {
    /* Two FIRST failures racing on the `id` index (see `consumeRateLimitKey`): retry once. */
    if (!isUniqueViolation(error)) throw error;
    await upsert();
  }
};

/** The trial ended without a password verdict (e.g. a 5xx): give the reservation back. */
export const releaseSignInTrial = async (
  email: string,
  source: string,
  previous: BackoffRow,
) => {
  await db
    .update(rateLimit)
    .set({ count: previous.count, lastRequest: previous.lastRequest })
    .where(
      and(
        eq(rateLimit.key, signInBackoffKey(email, source)),
        eq(rateLimit.count, previous.count + 1),
      ),
    );
};

/** A successful sign-in: this source's backoff starts from zero again. */
export const clearSignInFailures = async (email: string, source: string) => {
  await db
    .delete(rateLimit)
    .where(eq(rateLimit.key, signInBackoffKey(email, source)));
};
