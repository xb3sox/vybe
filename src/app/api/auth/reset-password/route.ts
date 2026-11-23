import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { hashPassword, hashResetToken } from "@/lib/auth";
import { ok, fail, handleError, rateLimit, clientIp } from "@/lib/api-helpers";

// ---------- POST /api/auth/reset-password ----------
// [W1-5] consumes a single-use reset token and rotates the password.
//
// Single-use is claimed ATOMICALLY: the transaction's first statement is an
// updateMany whose WHERE re-checks usedAt + expiry, so two concurrent replays
// of the same token cannot both pass (updateMany's match count is the lock —
// read-then-write would double-spend).
//
// Session revocation rides the [B-4] tokenVersion bump: every JWT issued
// before the reset fails verify immediately, so a thief who was signed in when
// the real owner resets is kicked out too.
//
// Rate limit keyed per IP for consistency with login/register (clientIp);
// the 256-bit token itself can't be brute-forced — the bucket only stops a
// scripted flood hammering the lookup.

const schema = z.object({
  token: z.string().trim().regex(/^[0-9a-f]{64}$/, "Malformed reset token"),
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
});

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(`reset-pwd:${clientIp(req)}`, 30, 60_000);
    if (!rl.allowed)
      return fail(`Too many attempts. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const input = schema.parse(await req.json());
    const tokenHash = hashResetToken(input.token);

    // friendly early-outs (the atomic claim below re-checks all of this)
    const record = await db.passwordResetToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, usedAt: true, expiresAt: true },
    });
    if (!record) return fail("This reset link is invalid. Please request a new one.", 400);
    if (record.usedAt)
      return fail("This reset link was already used. Please request a new one.", 400);
    if (record.expiresAt.getTime() <= Date.now())
      return fail("This reset link expired. Please request a new one.", 400);

    const newHash = await hashPassword(input.password);

    const result = await db.$transaction(async (tx) => {
      // atomic single-use claim: only the FIRST concurrent request flips
      // usedAt under the re-checked WHERE — a twin request sees count 0
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (claimed.count === 0) return { spent: true };

      // password rotation + [B-4] session revocation in the same transaction
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash: newHash, tokenVersion: { increment: 1 } },
      });
      // belt & braces: no other pending tokens survive for this account
      await tx.passwordResetToken.deleteMany({
        where: { userId: record.userId, id: { not: record.id } },
      });
      return { spent: false };
    });
    if (result.spent)
      // [R26 review W6] count=0 means "used or expired between the check and
      // the claim" — the copy covers both without over-claiming
      return fail(
        "This reset link was just used or expired. Please request a new one if you still need one.",
        409
      );

    return ok({
      message:
        "Password updated. All previous sign-ins were signed out — use your new password to sign in.",
    });
  } catch (e) {
    return handleError(e);
  }
}
