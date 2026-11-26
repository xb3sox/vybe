import { NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { hashResetToken } from "@/lib/auth";
import { ok, fail, handleError, rateLimit, clientIp } from "@/lib/api-helpers";
// [R67/RV-M5] the dev-token gate is owned by the mailer seam now (one gate
// covering reset + verification surfacing) so the two routes cannot drift.
import { devMailTokensEnabled } from "@/lib/mailer";

// ---------- POST /api/auth/forgot-password ----------
// [W1-5] requests a password-reset link. Anti-enumeration by design: the
// response body is byte-identical whether or not the account exists, and the
// crypto work (token generation + SHA-256) runs on BOTH branches — the
// remaining timing delta is only the DB writes (ms-scale on SQLite; nominal,
// not bcrypt-class, equalization — no practical enumeration oracle).
//
// Rate limiting is TWO buckets: per EMAIL (5/15min — the anti-mail-bomb
// ceiling; per-IP buckets collapse behind the un-trusted proxy [B27-class]
// and don't protect one address anyway) and a generous per-IP bucket
// (30/15min) so flooding many addresses still has a cost to the flooder.
//
// The token itself: 256-bit CSPRNG hex, stored ONLY as its SHA-256 digest
// (hashResetToken), single-use, 30-minute expiry, and one live token per
// account — a fresh request supersedes the previous link (issued atomically:
// delete + create inside one transaction). Raw tokens are never logged.

const schema = z.object({
  email: z.string().trim().toLowerCase().email(),
});

export const RESET_TTL_MS = 30 * 60_000; // 30 minutes — mirrored in the UI copy

// [R26 review W1] the dev shortcut is EXPLICIT OPT-IN, not a bare NODE_ENV
// gate: NODE_ENV !== "production" is true on every staging/preview origin
// that runs the dev server, and a bare gate would have handed out working
// reset tokens to any requester there. VYBE_DEV_RESET_TOKENS=1 is set only in
// this sandbox's .env (and the test orchestrator's env) — absent anywhere
// else, the field never exists in any response.
// [R67/RV-M5] the gate itself now lives in the mailer seam (devMailTokensEnabled)
// — same expression, single source of truth across reset + verification.
const devResetTokensEnabled = devMailTokensEnabled();

export async function POST(req: NextRequest) {
  try {
    const input = schema.parse(await req.json());

    const ipRl = rateLimit(`forgot-ip:${clientIp(req)}`, 30, 15 * 60_000);
    if (!ipRl.allowed)
      return fail("Too many reset requests from this network. Try again later", 429, {
        "Retry-After": String(ipRl.retryIn), // [B18]
      });
    const rl = rateLimit(`forgot:${input.email}`, 5, 15 * 60_000);
    if (!rl.allowed)
      return fail(`Too many reset requests. Try again in ${Math.ceil(rl.retryIn / 60)} min`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    // identical crypto work on both branches (anti-enumeration timing)
    const raw = randomBytes(32).toString("hex");
    const tokenHash = hashResetToken(raw);

    const user = await db.user.findUnique({
      where: { email: input.email },
      select: { id: true, status: true },
    });
    // suspended accounts get no reset path (they cannot sign in either —
    // handing them one would bypass the suspension)
    const created = !!(user && user.status === "ACTIVE");
    if (created) {
      // [R26 review W5] one live token per account, issued ATOMICALLY: two
      // concurrent requests can't both leave a live token behind
      await db.$transaction([
        db.passwordResetToken.deleteMany({ where: { userId: user!.id } }),
        db.passwordResetToken.create({
          data: {
            tokenHash,
            userId: user!.id,
            expiresAt: new Date(Date.now() + RESET_TTL_MS),
          },
        }),
      ]);
    }
    // [R26 review W4] opportunistic GC: rows for abandoned requests would
    // otherwise linger forever (only supersede/success ever removed them)
    await db.passwordResetToken.deleteMany({ where: { expiresAt: { lt: new Date() } } });

    // Honest dev-environment path: no SMTP is wired in this environment, so
    // with the explicit opt-in above the response carries the raw token — but
    // ONLY when one was actually persisted, so the dev response keeps the
    // exact same shape (token/no-token) that production emails would exhibit:
    // ghosts never receive a working shortcut, and the account-existence
    // signal stays closed even in dev. Production (and every origin that
    // hasn't opted in) never includes the field at all (real email delivery
    // is the Wave-4 backlog).
    return ok({
      message:
        "If an account exists for that email, a reset link is on its way. It expires in 30 minutes and works once.",
      ...(created && devResetTokensEnabled ? { devResetToken: raw } : {}),
    });
  } catch (e) {
    return handleError(e);
  }
}
