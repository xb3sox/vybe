/**
 * Server-only allowance for the public contact form. Import as
 * `@workspace/api/lib/contact`.
 *
 * It reuses Better Auth's `rate_limit` table (no schema change): one row per
 * sender under a `contact:` key that can never collide with Better Auth's own
 * `ip|path` keys. `last_request` holds the start of the current window.
 */
import { createHash } from "node:crypto";

import { sql } from "@workspace/db";
import { rateLimit } from "@workspace/db/schema";
import { db } from "@workspace/db/server";

export const CONTACT_LIMIT = 5;
export const CONTACT_WINDOW_MS = 60 * 60 * 1000;

interface Sender {
  /** Signed-in senders are counted per account, everyone else per IP address. */
  readonly userId?: string | null;
  readonly ip?: string | null;
}

/** The address is hashed: the table never holds a raw IP for this feature. */
const keyFor = ({ userId, ip }: Sender) => {
  const subject = userId ? `user:${userId}` : `ip:${ip?.trim() || "unknown"}`;
  const digest = createHash("sha256").update(subject).digest("hex");

  return `contact:${digest.slice(0, 40)}`;
};

/**
 * Takes one message from the sender's hourly allowance and says whether it may
 * be sent. One atomic upsert: parallel submissions queue on the row lock, so the
 * limit holds under a burst.
 */
export const consumeContactAllowance = async (
  sender: Sender,
  now = Date.now(),
) => {
  const key = keyFor(sender);
  const isExpired = sql`"rate_limit"."last_request" <= ${now - CONTACT_WINDOW_MS}`;

  const [row] = await db
    .insert(rateLimit)
    .values({ id: key, key, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`CASE WHEN ${isExpired} THEN 1 ELSE "rate_limit"."count" + 1 END`,
        lastRequest: sql`CASE WHEN ${isExpired} THEN ${now} ELSE "rate_limit"."last_request" END`,
      },
    })
    .returning({ count: rateLimit.count });

  return (row?.count ?? 1) <= CONTACT_LIMIT;
};
