import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { hashPassword, createSession, verifyPassword } from "@/lib/auth";
import { ok, fail, handleError, rateLimit, clientIp } from "@/lib/api-helpers";
import { AVATAR_COLORS } from "@/lib/avatar-palette";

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
// against when the email is already taken so the 409 response time matches
// the "new account" path (defeats account enumeration by timing).
// Round-4 audit [D-F4]: cost matches hashPassword (12).
const DUMMY_HASH = "$2b$12$G1uE212iS11DNip1gk.pa.r850WZu6MooEkQGkXUzese0KRQcYzdm";

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(`register:${clientIp(req)}`, 8, 60_000);
    if (!rl.allowed)
      return fail(`Too many attempts. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const body = await req.json();
    const input = schema.parse(body);

    const existing = await db.user.findUnique({ where: { email: input.email } });
    if (existing) {
      // [A3-5] timing equalization — same bcrypt work as the success path
      await verifyPassword(input.password, DUMMY_HASH);
      return fail("An account with this email already exists", 409);
    }

    let user;
    try {
      user = await db.user.create({
        data: {
          name: input.name,
          email: input.email,
          passwordHash: await hashPassword(input.password),
          role: "GUEST",
          isHost: false,
          city: input.city || null,
          interests: JSON.stringify(input.interests || []),
          avatarColor: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
        },
      });
    } catch (err) {
      // race: unique email constraint — return a clean 409 instead of a 500
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
        return fail("An account with this email already exists", 409);
      throw err;
    }

    await db.notification.create({
      data: {
        userId: user.id,
        type: "ADMIN",
        title: "Welcome to VYBE",
        body: "Your account is ready. Discover experiences, meet people, and make your city unforgettable.",
      },
    });

    await createSession(user.id, user.tokenVersion);
    return ok({ id: user.id, name: user.name }, 201);
  } catch (e) {
    return handleError(e);
  }
}
