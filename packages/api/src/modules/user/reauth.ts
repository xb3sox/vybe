import { auth } from "@workspace/auth/server";
import { and, eq, isNotNull } from "@workspace/db";
import { account } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { consumeRateLimit } from "../../lib/rate-limit";
import { ADMIN_REAUTH_MAX_AGE_MS } from "../../middleware";
import { rateLimited, RateLimits } from "../../rate-limits";

import type { Context } from "hono";

const reauthRequired = () =>
  new HttpException(HttpStatusCode.FORBIDDEN, {
    code: "shell:error.reauthRequired",
  });

/**
 * Proves the person at the keyboard owns the account before a destructive or
 * revealing action. Password accounts must type their password (counted
 * against the password bucket); passwordless accounts (social / passkey only)
 * need a sign-in from the last 15 minutes.
 */
export const reauthenticate = async (
  c: Context,
  {
    userId,
    session,
    password,
  }: {
    userId: string;
    session: { id: string; createdAt: Date | string } | undefined;
    password?: string;
  },
) => {
  const [credential] = await db
    .select({ id: account.id })
    .from(account)
    .where(
      and(
        eq(account.userId, userId),
        eq(account.providerId, "credential"),
        isNotNull(account.password),
      ),
    )
    .limit(1);

  if (!credential) {
    const age = session
      ? Date.now() - new Date(session.createdAt).getTime()
      : Infinity;
    if (age > ADMIN_REAUTH_MAX_AGE_MS) throw reauthRequired();
    return;
  }

  if (!password) throw reauthRequired();

  const attempt = await consumeRateLimit(
    RateLimits.passwordSession,
    session?.id ?? userId,
  );
  if (!attempt.allowed) throw await rateLimited(c, attempt.retryAfter);

  const verified = await auth.api
    .verifyPassword({ body: { password }, headers: c.req.raw.headers })
    .then(() => true)
    .catch(() => false);

  if (!verified) {
    throw new HttpException(HttpStatusCode.FORBIDDEN, {
      code: "auth:account.reauth.invalidPassword",
    });
  }
};
