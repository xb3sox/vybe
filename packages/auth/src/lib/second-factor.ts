import * as schema from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { logger } from "@workspace/shared/logger";

/**
 * Sign-in paths that prove a second factor for the session they create. The
 * admin guards require one of these for the CURRENT session (`session_mfa`).
 * `/sign-in/email` only creates a session for a two-factor account when a
 * trusted device (an earlier TOTP on that device) skipped the challenge.
 */
export const SECOND_FACTOR_PATHS: Record<string, string> = {
  "/two-factor/verify-totp": "totp",
  "/two-factor/verify-backup-code": "backup-code",
  "/two-factor/verify-otp": "otp",
  "/passkey/verify-authentication": "passkey",
  "/sign-in/email": "trusted-device",
};

export const recordSecondFactor = async (
  created:
    | {
        session: { id: string; userId: string };
        user: Record<string, unknown>;
      }
    | null
    | undefined,
  method: string,
) => {
  if (!created) return;
  if (method === "trusted-device" && created.user.twoFactorEnabled !== true)
    return;

  try {
    await db
      .insert(schema.sessionMfa)
      .values({
        sessionId: created.session.id,
        userId: created.session.userId,
        method,
      })
      .onConflictDoNothing();
  } catch (error) {
    /* The two-factor plugin may already have dropped a challenged session: nothing to record. */
    logger.warn(error, "second factor not recorded");
  }
};
