import { cookies } from "next/headers";
import { getSessionUser, maybeSlideSession, SESSION_COOKIE } from "@/lib/auth";
import { ok, fail } from "@/lib/api-helpers";
import { parseJsonArray } from "@/lib/api-helpers";

// ---------- GET /api/auth/me ----------
// [B13] three distinct outcomes:
//  - no/invalid session or suspended account → ok(null)  (client: logged out)
//  - valid session                           → ok(user)
//  - unexpected DB failure                   → fail(..., 503) so the client can
//    tell "service down" apart from "signed out" instead of silently logging out
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user || user.status === "SUSPENDED") return ok(null);
    // [A5-L9/R65] silent sliding renewal — runs ONLY on this authenticated
    // success branch (never on the signed-out ok(null) or the 503 catch):
    // once the current token is past half-life (< 3.5d left), re-mint the
    // full 7d session so weekly-active users never hit the 7d wall.
    // Belt-and-braces try/catch — maybeSlideSession already swallows its own
    // errors, and a renewal failure must never break the boot response.
    try {
      const rawToken = (await cookies()).get(SESSION_COOKIE)?.value;
      if (rawToken) await maybeSlideSession(user.id, user.tokenVersion, rawToken);
    } catch {
      // swallowed: current token stays valid until its own exp
    }
    return ok({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      avatarColor: user.avatarColor,
      bio: user.bio,
      city: user.city,
      country: user.country,
      interests: parseJsonArray(user.interests),
      languages: parseJsonArray(user.languages),
      isHost: user.isHost,
      accountType: user.accountType,
      status: user.status,
      // [R67] soft email verification + first-login welcome step (both null
      // until set; Dates serialize to ISO strings automatically)
      emailVerifiedAt: user.emailVerifiedAt,
      welcomeSeenAt: user.welcomeSeenAt,
      rating: user.rating,
      reviewCount: user.reviewCount,
      responseRate: user.responseRate,
      createdAt: user.createdAt,
    });
  } catch (e) {
    // getSessionUser only throws on session-store (DB) failures [B13]
    console.error("[auth/me] session lookup failed", e);
    return fail("Service temporarily unavailable", 503);
  }
}
