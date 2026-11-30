/**
 * Postgres-backed fixed-window rate limiter. Import as `@workspace/api/lib/rate-limit`.
 *
 * It reuses Better Auth's `rate_limit` table (no schema change): one row per
 * (rule, subject) under an `rl:` key that can never collide with Better Auth's
 * own `ip|path` keys. `last_request` holds the start of the current window.
 * Works on serverless (no process memory), survives restarts and is shared by
 * every instance. Subjects are hashed: the table never holds a raw IP or email.
 */
import { createHash } from "node:crypto";

import { eq, lt, sql } from "@workspace/db";
import { rateLimit } from "@workspace/db/schema";
import { db } from "@workspace/db/server";

export interface RateLimitRule {
  /** Bucket name, part of the key (`login:ip`, `search:ip`, ...). */
  readonly name: string;
  readonly limit: number;
  readonly windowMs: number;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly count: number;
  /** Seconds until the window resets (for `Retry-After`). */
  readonly retryAfter: number;
}

export const rateLimitKey = (rule: RateLimitRule, subject: string) =>
  `rl:${rule.name}:${createHash("sha256").update(subject).digest("hex").slice(0, 40)}`;

const resultOf = (
  rule: RateLimitRule,
  row: { count: number; lastRequest: number } | undefined,
  now: number,
): RateLimitResult => {
  const count = row?.count ?? 0;
  const windowStart = row?.lastRequest ?? now;

  return {
    allowed: count <= rule.limit,
    count,
    retryAfter: Math.max(
      1,
      Math.ceil((windowStart + rule.windowMs - now) / 1000),
    ),
  };
};

/**
 * Counts one request against the subject's window and says whether it may go
 * ahead. One atomic upsert: parallel requests queue on the row lock, so the
 * limit holds under a burst.
 */
export const consumeRateLimit = (
  rule: RateLimitRule,
  subject: string,
  now = Date.now(),
): Promise<RateLimitResult> =>
  consumeRateLimitKey(rule, rateLimitKey(rule, subject), now);

/** Same as `consumeRateLimit`, for a caller that owns its (already hashed) key. */
export const consumeRateLimitKey = async (
  rule: RateLimitRule,
  key: string,
  now = Date.now(),
): Promise<RateLimitResult> => {
  const isExpired = sql`"rate_limit"."last_request" <= ${now - rule.windowMs}`;

  const upsert = () =>
    db
      .insert(rateLimit)
      .values({ id: key, key, count: 1, lastRequest: now })
      .onConflictDoUpdate({
        target: rateLimit.key,
        set: {
          count: sql`CASE WHEN ${isExpired} THEN 1 ELSE "rate_limit"."count" + 1 END`,
          lastRequest: sql`CASE WHEN ${isExpired} THEN ${now} ELSE "rate_limit"."last_request" END`,
        },
      })
      .returning({
        count: rateLimit.count,
        lastRequest: rateLimit.lastRequest,
      });

  try {
    const [row] = await upsert();
    return resultOf(rule, row, now);
  } catch (error) {
    /*
     * `id` and `key` are both unique. Two FIRST requests racing for a new row
     * can trip the `id` index, which ON CONFLICT (key) does not arbitrate. The
     * row exists now, so one retry takes the ON CONFLICT path.
     */
    if (!isUniqueViolation(error)) throw error;
    const [row] = await upsert();
    return resultOf(rule, row, now);
  }
};

export const isUniqueViolation = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && error.code === "23505") return true;
  return "cause" in error && isUniqueViolation(error.cause);
};

/**
 * Gives one request back (e.g. a sign-in that SUCCEEDED in a failures-only
 * bucket). Counting first and refunding after keeps a parallel burst from
 * slipping past the limit, which a check-then-count would allow.
 */
export const refundRateLimit = async (rule: RateLimitRule, subject: string) => {
  await db
    .update(rateLimit)
    .set({ count: sql`GREATEST("rate_limit"."count" - 1, 0)` })
    .where(eq(rateLimit.key, rateLimitKey(rule, subject)));
};

/** Longest window any rule uses; rows idle for longer are dead. */
const RETENTION_MS = 2 * 24 * 60 * 60 * 1000;

/** Jobs: drops windows nobody has touched for two days (ours and Better Auth's). */
export const purgeRateLimits = async (now = Date.now()) => {
  const removed = await db
    .delete(rateLimit)
    .where(lt(rateLimit.lastRequest, now - RETENTION_MS))
    .returning({ id: rateLimit.id });

  return { removed: removed.length };
};
