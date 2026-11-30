/**
 * Sign-in with a DEAD session cookie (its session was revoked by "sign out other
 * devices", a password reset/change, an admin, or a wiped database).
 *
 * Better Auth's `anonymous` plugin runs an after-hook on every sign-in path that
 * reads the request's session cookie (`resolveAnonymousSession` →
 * `getSessionFromCtx` → `getSession`). For a dead cookie `getSession` calls
 * `deleteSessionCookie`, whose `expireCookie` → `removeSetCookieEntries` also
 * deletes the NEW session cookie the sign-in just set — the response clears
 * every session cookie and the user is a guest again (still true upstream,
 * better-auth 1.7.10 → main). The plugin has no option to skip that read.
 *
 * Fix: on those paths, before the handler runs, drop a session cookie that does
 * not resolve to a live session row from the REQUEST. The dead session stays
 * dead (nothing is restored or extended) and a live cookie is never touched, so
 * anonymous-account linking, 2FA, rate limits and cookie flags are unchanged.
 */

/** The anonymous plugin's after-hook matcher (better-auth `plugins/anonymous`). */
const SIGN_IN_PATH_PREFIXES = [
  "/sign-in",
  "/sign-up",
  "/callback",
  "/magic-link/verify",
  "/email-otp/verify-email",
  "/one-tap/callback",
  "/passkey/verify-authentication",
  "/phone-number/verify",
  "/verify-email",
];

interface SignInContext {
  path?: string;
  headers?: Headers;
  getSignedCookie: (
    name: string,
    secret: string,
  ) => Promise<string | null | false | undefined>;
  context: {
    secret: string;
    authCookies: {
      sessionToken: { name: string };
      sessionData: { name: string };
    };
    internalAdapter: {
      findSession: (
        token: string,
      ) => Promise<{ session: { expiresAt: Date } } | null>;
    };
  };
}

/**
 * Returns request headers without the dead session cookie (and its cookie
 * cache), or `undefined` when there is nothing to drop.
 */
export const withoutDeadSessionCookie = async (
  ctx: SignInContext,
): Promise<Headers | undefined> => {
  const path = ctx.path ?? "";
  if (!SIGN_IN_PATH_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    return undefined;
  }

  const cookie = ctx.headers?.get("cookie");
  const { sessionToken, sessionData } = ctx.context.authCookies;
  if (!cookie?.includes(sessionToken.name)) return undefined;

  /* Signature checked first: an unsigned/forged value is already ignored by Better Auth. */
  const token = await ctx.getSignedCookie(
    sessionToken.name,
    ctx.context.secret,
  );
  if (!token) return undefined;

  const found = await ctx.context.internalAdapter.findSession(token);
  if (found && found.session.expiresAt > new Date()) return undefined;

  const kept = cookie
    .split(";")
    .map((pair) => pair.trim())
    .filter((pair) => {
      const name = pair.slice(0, pair.indexOf("="));
      return (
        name !== sessionToken.name &&
        name !== sessionData.name &&
        !name.startsWith(`${sessionData.name}.`)
      );
    });

  return new Headers({ cookie: kept.join("; ") });
};
