/**
 * Server-only allowance for the public contact form. Import as
 * `@workspace/api/lib/contact`.
 *
 * It uses the shared Postgres limiter (`./rate-limit`, Better Auth's
 * `rate_limit` table) under a `contact:` key. The IP must be the TRUSTED
 * client IP (`getClientIp` from `@workspace/auth/client-ip`), never a raw
 * X-Forwarded-For.
 */
import { createHash } from "node:crypto";

import { consumeRateLimitKey } from "./rate-limit";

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
 * be sent. Same atomic Postgres upsert as every other limit
 * (`./rate-limit`), so the limit holds under a burst and across instances.
 */
export const consumeContactAllowance = async (
  sender: Sender,
  now = Date.now(),
) => {
  const { allowed } = await consumeRateLimitKey(
    { name: "contact", limit: CONTACT_LIMIT, windowMs: CONTACT_WINDOW_MS },
    keyFor(sender),
    now,
  );

  return allowed;
};
