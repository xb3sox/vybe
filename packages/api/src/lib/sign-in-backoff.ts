/**
 * Sign-in backoff per email, ON TOP of the fixed-window limits in
 * `rate-limits.ts`. The fixed window alone lets an attacker try
 * `signInAccount.limit` passwords every window, forever; here consecutive
 * failures grow a lock window instead:
 *
 *   failures < 10      no lock (the fixed window still applies)
 *   10th failure       locked 15 min (the fixed window's own length)
 *   each one after     the lock doubles: 30 min, 1 h, 2 h, … capped at 24 h
 *
 * A successful sign-in clears it; failures are forgotten after 48 h without
 * one. Keyed on the email alone, so known and unknown emails behave the same
 * (same 429, same timing). It reuses the `rate_limit` table (hashed `rl:` key,
 * `count` = consecutive failures, `last_request` = time of the last failure);
 * the jobs purge drops idle rows.
 */
import { eq, sql } from "@workspace/db";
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

export const signInBackoffKey = (email: string) => rateLimitKey(RULE, email);

/** How long the account is locked after `failures` consecutive failures. */
export const signInLockMs = (failures: number) => {
  if (failures < SIGN_IN_BACKOFF.freeFailures) return 0;
  const doublings = Math.min(failures - SIGN_IN_BACKOFF.freeFailures, 20);
  return Math.min(
    SIGN_IN_BACKOFF.firstLockMs * 2 ** doublings,
    SIGN_IN_BACKOFF.maxLockMs,
  );
};

/** Seconds the email must still wait (0 = it may try). */
export const signInLockSeconds = async (email: string, now = Date.now()) => {
  const [row] = await db
    .select({ count: rateLimit.count, lastRequest: rateLimit.lastRequest })
    .from(rateLimit)
    .where(eq(rateLimit.key, signInBackoffKey(email)));
  if (!row || now - row.lastRequest >= SIGN_IN_BACKOFF.memoryMs) return 0;

  const remaining = row.lastRequest + signInLockMs(row.count) - now;
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
};

/** One more failed sign-in for this email (atomic; starts over after the memory window). */
export const recordSignInFailure = async (email: string, now = Date.now()) => {
  const key = signInBackoffKey(email);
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

/** A successful sign-in: the backoff starts from zero again. */
export const clearSignInFailures = async (email: string) => {
  await db.delete(rateLimit).where(eq(rateLimit.key, signInBackoffKey(email)));
};
