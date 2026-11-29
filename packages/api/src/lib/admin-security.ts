/**
 * Admin hardening checks shared by the API guard (`requireAdminSecurity`) and
 * the `/admin` page guard. Import as `@workspace/api/lib/admin-security`.
 */
import { eq } from "@workspace/db";
import { sessionMfa } from "@workspace/db/schema";
import { db } from "@workspace/db/server";

/** An admin session lives at most this long, however often it is refreshed. */
export const ADMIN_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/**
 * Did THIS session pass a second factor? Enrolment alone is not enough: a
 * session opened before two-factor was turned on never did.
 */
export const hasSecondFactorSession = async (sessionId: string | undefined) => {
  if (!sessionId) return false;

  const [row] = await db
    .select({ sessionId: sessionMfa.sessionId })
    .from(sessionMfa)
    .where(eq(sessionMfa.sessionId, sessionId))
    .limit(1);

  return !!row;
};
