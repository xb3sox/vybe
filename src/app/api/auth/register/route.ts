import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { hashPassword, hashResetToken, verifyPassword } from "@/lib/auth";
import { ok, fail, handleError, rateLimit, clientIp } from "@/lib/api-helpers";
import { AVATAR_COLORS } from "@/lib/avatar-palette";
import {
  VERIFY_TTL_MS,
  buildVerificationEmail,
  sendMail,
  devMailTokensEnabled,
} from "@/lib/mailer";

const schema = z.object({
  name: z.string().trim().min(2).max(50),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
  city: z.string().trim().max(60).optional(),
  interests: z.array(z.string().max(30)).max(12).optional(),
  // [R62-E] `role` was dropped from the schema: the register-time host toggle
  // is long gone from the UI (AuthModal sends name/email/password only) and
  // hosting is self-service via PATCH /api/profile { becomeHost: true }.
  // A payload that still carries a role key is silently stripped by zod —
  // unknown keys never fail validation — so every new account is a GUEST.
});

// [A3-5] Precomputed bcrypt hash (same constant as login/route.ts) compared
// against when the email is already taken so the taken-email branch matches
// the create path's response time (defeats account enumeration by timing).
// Round-4 audit [D-F4]: cost matches hashPassword (12).
const DUMMY_HASH = "$2b$12$G1uE212iS11DNip1gk.pa.r850WZu6MooEkQGkXUzese0KRQcYzdm";

// ---------- POST /api/auth/register ----------
// [R67/B1] register NEVER mints a session and NEVER reveals account
// existence. The old wire had TWO enumeration oracles: the 409 on a taken
// email, and the session cookie minted only on success — an attacker could
// diff either (response body/status, or just whether a session cookie
// appeared) to enumerate registered addresses. The fix is the
// forgot-password shape: a strictly shape-identical generic 201 response on
// BOTH branches (body byte-identical modulo the dev field below), with the
// DUMMY_HASH bcrypt compare keeping timing parity. The caller always sees
// "verification link sent" and must sign in afterwards — which also moves the
// one-time welcome step to first login (welcomeSeenAt via PATCH /api/profile).
//
// Dev surfacing follows the [R26] forgot-password precedent exactly: the raw
// verify URL appears in the response ONLY when a token was actually persisted
// AND the VYBE_DEV_RESET_TOKENS dev opt-in is active — so the dev response
// mirrors what production email delivery would reveal (an email went out),
// never an API oracle beyond that inherent signal. Ghost requests (taken
// email) never receive a working link even in dev.
export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(`register:${clientIp(req)}`, 8, 60_000);
    if (!rl.allowed)
      return fail(`Too many attempts. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const body = await req.json();
    const input = schema.parse(body);

    let created = false;
    let verifyUrl = "";

    const existing = await db.user.findUnique({
      where: { email: input.email },
      select: { id: true }, // any status: existence itself is the secret [R67/B1]
    });
    if (existing) {
      // [A3-5] timing equalization — same bcrypt work as the create path
      await verifyPassword(input.password, DUMMY_HASH);
    } else {
      try {
        const user = await db.user.create({
          data: {
            name: input.name,
            email: input.email,
            passwordHash: await hashPassword(input.password),
            role: "GUEST",
            isHost: false,
            city: input.city || null,
            interests: JSON.stringify(input.interests || []),
            avatarColor: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
            // emailVerifiedAt / welcomeSeenAt stay null — schema defaults
            // (unverified nudge banner + first-login welcome step)
          },
        });
        created = true;

        await db.notification.create({
          data: {
            userId: user.id,
            type: "ADMIN",
            title: "Welcome to VYBE",
            body: "Your account is ready. Discover experiences, meet people, and make your city unforgettable.",
          },
        });

        // [R67/A5-H1] one live verification token per account, issued
        // ATOMICALLY (deleteMany + create in one transaction — a concurrent
        // double-register can never leave two live tokens). Same storage rule
        // as PasswordResetToken: only the SHA-256 digest is persisted.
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

        verifyUrl = `${process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"}/?verify=${raw}`;
        await sendMail({ to: user.email, ...buildVerificationEmail(verifyUrl) });
      } catch (err) {
        // Race on the unique email constraint: the account appeared between
        // our findUnique and the create. That is exactly the existing-email
        // branch — generic response, created=false, NOT an error (hashPassword
        // already ran inside the create data, so this branch keeps its
        // bcrypt-class timing parity for free). The only other unique column
        // touched in this block is tokenHash (256-bit CSPRNG — no collisions),
        // so P2002 here always means the email race.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"))
          throw err;
      }
    }

    // [R67/RV-M3] opportunistic GC — [R26 review W4] class: rows for
    // abandoned signups would linger forever (only supersede/claim ever
    // removed them). Runs on BOTH branches (the forgot-password precedent):
    // the taken-email branch performs no other writes, so branch-dependent
    // DB work would be a (ms-scale, SQLite-local) timing residual on top of
    // the bcrypt parity — disclosed here rather than hidden in one branch.
    await db.emailVerificationToken.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });

    // [R67/B1] the generic response — byte-identical on both branches except
    // the dev-only field, which itself appears only when a token was
    // actually minted AND the dev opt-in is on ([R26] precedent).
    return ok(
      {
        verificationSent: true,
        ...(created && devMailTokensEnabled() ? { devVerifyUrl: verifyUrl } : {}),
      },
      201
    );
  } catch (e) {
    return handleError(e);
  }
}
