import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { hashResetToken } from "@/lib/auth";
import { ok, fail, handleError, rateLimit, clientIp } from "@/lib/api-helpers";

// ---------- POST /api/auth/verify-email ----------
// [R67/A5-H1] consumes the single-use email-verification token minted at
// register (or by /api/auth/verify-email/resend). Structural mirror of
// reset-password: the token is stored only as its SHA-256 digest, and
// single-use is claimed ATOMICALLY — the transaction's first statement is an
// updateMany whose WHERE re-checks usedAt + expiry, so two concurrent replays
// of the same link cannot both pass (updateMany's match count is the lock).
//
// NO session is minted here: email links never auto-login — a leaked or
// forwarded link must not become an account takeover, so the verified user
// signs in with their password like everyone else. Verification is soft:
// emailVerifiedAt only feeds the quiet profile nudge, it gates nothing.
//
// Rate limit keyed per IP for consistency with login/register (clientIp);
// the 256-bit token itself can't be brute-forced — the bucket only stops a
// scripted flood hammering the lookup.

const schema = z.object({
  token: z.string().trim().regex(/^[0-9a-f]{64}$/, "Malformed verification token"),
});

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(`verify-email:${clientIp(req)}`, 30, 60_000);
    if (!rl.allowed)
      return fail(`Too many attempts. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const input = schema.parse(await req.json());
    const tokenHash = hashResetToken(input.token);

    // friendly early-outs (the atomic claim below re-checks all of this)
    const record = await db.emailVerificationToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, usedAt: true, expiresAt: true },
    });
    if (!record)
      return fail(
        "This verification link is invalid. Please sign in and resend it from your profile.",
        400
      );
    if (record.usedAt)
      return fail(
        "This verification link was already used. Please sign in and resend it from your profile.",
        400
      );
    if (record.expiresAt.getTime() <= Date.now())
      return fail(
        "This verification link expired. Please sign in and resend it from your profile.",
        400
      );

    const result = await db.$transaction(async (tx) => {
      // atomic single-use claim: only the FIRST concurrent request flips
      // usedAt under the re-checked WHERE — a twin request sees count 0
      const claimed = await tx.emailVerificationToken.updateMany({
        where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (claimed.count === 0) return { spent: true };

      // verification stamp + no other pending tokens, same transaction
      await tx.user.update({
        where: { id: record.userId },
        data: { emailVerifiedAt: new Date() },
      });
      await tx.emailVerificationToken.deleteMany({
        where: { userId: record.userId, id: { not: record.id } },
      });
      return { spent: false };
    });
    if (result.spent)
      // [R26 review W6] copy pattern from reset-password: count=0 means
      // "used or expired between the check and the claim" — the copy covers
      // both without over-claiming
      return fail(
        "This verification link was just used or expired. Please sign in and resend it from your profile.",
        409
      );

    return ok({
      message: "Email verified. You can close this page — sign in to keep vibing.",
    });
  } catch (e) {
    return handleError(e);
  }
}
