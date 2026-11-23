import { getSessionUser, clearSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, handleError, fail, rateLimit } from "@/lib/api-helpers";

export async function POST() {
  try {
    const user = await getSessionUser();
    if (user) {
      // [R5-D-4] logout bumps tokenVersion (a DB write) — keep it budgeted like
      // every other write path
      const rl = rateLimit(`logout:${user.id}`, 10, 60_000);
      if (!rl.allowed)
        return fail(`Too many logout attempts. Try again in ${rl.retryIn}s`, 429, {
          "Retry-After": String(rl.retryIn),
        });
      // [B-4] revoke every token issued so far for this user (all devices):
      // bump tokenVersion BEFORE clearing the cookie so old JWTs stop validating
      // immediately. If the DB write fails we still clear the cookie below so
      // the client is logged out regardless.
      try {
        await db.user.update({
          where: { id: user.id },
          data: { tokenVersion: { increment: 1 } },
        });
      } catch {
        // fall through: cookie clearing must not depend on DB availability
      }
    }
    await clearSession();
    return ok({ loggedOut: true });
  } catch (e) {
    return handleError(e);
  }
}
