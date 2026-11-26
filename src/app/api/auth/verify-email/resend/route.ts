import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { getSessionUser, hashResetToken } from "@/lib/auth";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import {
  VERIFY_TTL_MS,
  buildVerificationEmail,
  sendMail,
  devMailTokensEnabled,
} from "@/lib/mailer";

// ---------- POST /api/auth/verify-email/resend ----------
// [R67/A5-H1] re-issues the verification email for the SIGNED-IN account
// (register sends the first one; this is the "resend from your profile"
// surface the verify-email failure copy points at). Session-gated, so —
// unlike register/forgot-password — there is no enumeration surface to close:
// the caller is by definition the account holder, and the per-user bucket
// (5/15min) is the anti-mail-bomb ceiling.

export async function POST() {
  try {
    const user = await getSessionUser();
    if (!user || user.status === "SUSPENDED") return fail("Not signed in", 401);

    if (user.emailVerifiedAt) return fail("This email is already verified.", 400);

    const rl = rateLimit(`verify-resend:${user.id}`, 5, 15 * 60_000);
    if (!rl.allowed)
      return fail(`Too many resend requests. Try again in ${Math.ceil(rl.retryIn / 60)} min`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    // one live token per account, issued ATOMICALLY (deleteMany + create in
    // one transaction — a fresh resend supersedes any previous link); only
    // the SHA-256 digest is persisted (PasswordResetToken pattern)
    const raw = randomBytes(32).toString("hex");
    await db.$transaction([
      db.emailVerificationToken.deleteMany({ where: { userId: user.id } }),
      db.emailVerificationToken.create({
        data: {
          tokenHash: hashResetToken(raw),
          userId: user.id,
          expiresAt: new Date(Date.now() + VERIFY_TTL_MS),
        },
      }),
    ]);

    const url = `${process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"}/?verify=${raw}`;
    await sendMail({ to: user.email, ...buildVerificationEmail(url) });

    // [R26 review W4] opportunistic GC of expired rows
    await db.emailVerificationToken.deleteMany({ where: { expiresAt: { lt: new Date() } } });

    // [R26] dev surfacing precedent: the raw link rides the response only
    // under the VYBE_DEV_RESET_TOKENS opt-in. Safe to include unconditionally
    // there (unlike register) because this route is session-gated — the only
    // possible recipient is the account holder themselves.
    return ok({
      verificationSent: true,
      ...(devMailTokensEnabled() ? { devVerifyUrl: url } : {}),
    });
  } catch (e) {
    return handleError(e);
  }
}
