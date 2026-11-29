/**
 * Admin hardening checks shared by the API guard (`requireAdminSecurity`) and
 * the `/admin` page guard. Import as `@workspace/api/lib/admin-security`.
 */
import { eq } from "@workspace/db";
import { sessionMfa } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { UserRole } from "@workspace/shared/constants";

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

/** The checks of `requireAdminSecurity`, as a yes/no (nothing is thrown). */
export const isSecureAdminSession = async (
  user: { twoFactorEnabled?: boolean | null },
  session: { id: string; createdAt: Date | string } | undefined,
) => {
  if (!user.twoFactorEnabled || !session) return false;
  const age = Date.now() - new Date(session.createdAt).getTime();
  if (age > ADMIN_SESSION_MAX_AGE_MS) return false;
  return hasSecondFactorSession(session.id);
};

/**
 * The actor the booking services see. The ADMIN role opens other people's
 * trips and bookings, so it only counts for a session that passes the admin
 * guard; otherwise an admin acts as a host (own listings and own trips only).
 */
export const bookingActorOf = async (c: {
  var: {
    user: {
      id: string;
      role?: string | null;
      twoFactorEnabled?: boolean | null;
    };
    session?: { id: string; createdAt: Date | string };
  };
}) => {
  const { user, session } = c.var;
  const role =
    user.role === UserRole.ADMIN && !(await isSecureAdminSession(user, session))
      ? UserRole.HOST
      : (user.role ?? "");
  return { id: user.id, role };
};
