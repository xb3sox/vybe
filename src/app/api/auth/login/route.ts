import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { verifyPassword, createSession, hashPassword } from "@/lib/auth";
import { ok, fail, handleError, rateLimit, clientIp } from "@/lib/api-helpers";

const schema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(72),
});

// [C-28] Precomputed bcrypt hash of "dummy-password-for-timing". Compared against
// when the account does not exist so the 401 response time matches the
// "user exists but wrong password" path (defeats account enumeration by timing).
// Round-4 audit [D-F4]: cost must match hashPassword (12) — a cost-10 dummy
// compare is measurably faster and re-opens the timing side-channel.
const DUMMY_HASH = "$2b$12$G1uE212iS11DNip1gk.pa.r850WZu6MooEkQGkXUzese0KRQcYzdm";

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(`login:${clientIp(req)}`, 12, 60_000);
    if (!rl.allowed)
      return fail(`Too many attempts. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const { email, password } = schema.parse(await req.json());

    // [A3-4] per-account limiter alongside the IP limiter — blocks password
    // spraying that rotates IPs against one email
    const rlEmail = rateLimit(`login:email:${email}`, 10, 60_000);
    if (!rlEmail.allowed)
      return fail(`Too many attempts. Try again in ${rlEmail.retryIn}s`, 429, {
        "Retry-After": String(rlEmail.retryIn), // [B18]
      });

    const user = await db.user.findUnique({ where: { email } });
    if (!user) {
      // [C-28] timing equalization — same bcrypt work as the invalid-password path
      await verifyPassword(password, DUMMY_HASH);
      return fail("Invalid email or password", 401);
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) return fail("Invalid email or password", 401);

    // [R67/RV-M1] transparent cost upgrade: pre-R67 seed data was hashed at
    // bcrypt cost 10 (~88ms) while the unknown-email dummy compare runs at
    // cost 12 (~300ms) — a measured 3.4x account-existence timing oracle on
    // the seeded cohort (the D-F4 note claimed parity but never held for
    // seed rows). The plaintext password is in hand exactly here, so re-hash
    // legacy sub-12 hashes on successful login; best-effort — a failed
    // upgrade never blocks the sign-in (the next login retries).
    if (user.passwordHash.startsWith("$2b$10$")) {
      try {
        await db.user.update({
          where: { id: user.id },
          data: { passwordHash: await hashPassword(password) },
        });
      } catch {
        /* swallowed: parity fix retries on the next successful login */
      }
    }

    if (user.status === "SUSPENDED")
      return fail("Your account has been suspended. Contact support@vybe.io", 403);

    // [R62-E] self-served account deletion (DELETE /api/profile) anonymizes the
    // row and sets status DELETED — such an account can never sign back in
    // (the original email no longer exists on the row, but a replayed cookie
    // or the anonymized address must still hit a hard wall here)
    if (user.status === "DELETED")
      return fail("This account no longer exists. Create a new account to continue.", 403);

    // [B-4] embed tokenVersion so this session can be revoked later
    await createSession(user.id, user.tokenVersion);
    return ok({ id: user.id, name: user.name, role: user.role });
  } catch (e) {
    return handleError(e);
  }
}
