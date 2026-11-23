import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit, clientIp, parseJsonArray } from "@/lib/api-helpers";
import { getSessionUser } from "@/lib/auth";

// ---------- [B-1/R31] GET /api/communities/suggest?experienceId=… ----------
// Booking-success "find your crew": score communities against the booked
// experience. Scoring is HONEST and derivable from stored data only:
//   +2  community name/slug/description mentions the experience city
//   +1  per community tag that overlaps the experience tags (capped at 3)
// Communities with score 0 are never suggested — no random "you might like".
// Public read; `joined` reflects the signed-in viewer only.
export async function GET(req: NextRequest) {
  try {
    const pubRl = rateLimit(`csg:${clientIp(req)}`, 60, 60_000);
    if (!pubRl.allowed)
      return fail("Too many requests. Try again shortly", 429, {
        "Retry-After": String(pubRl.retryIn),
      });

    const experienceId = req.nextUrl.searchParams.get("experienceId")?.trim() || "";
    if (!experienceId) return fail("experienceId is required", 400);

    const exp = await db.experience.findUnique({
      where: { id: experienceId },
      select: { id: true, city: true, tags: true, status: true },
    });
    // [R31-R L2] non-public listings are masked like the detail route — the
    // suggest endpoint must not score against (and thereby disclose city/tags
    // of) a PENDING/PAUSED row
    if (!exp || exp.status !== "APPROVED") return fail("Experience not found", 404);

    const user = await getSessionUser();
    const joinedIds = user
      ? new Set(
          (
            await db.communityMembership.findMany({
              where: { userId: user.id },
              select: { communityId: true },
            })
          ).map((m) => m.communityId)
        )
      : new Set<string>();

    const communities = await db.community.findMany({
      select: { id: true, name: true, slug: true, description: true, icon: true, tags: true, memberCount: true },
      orderBy: { memberCount: "desc" },
      take: 200, // [B10][D1-9] same bound as the list route
    });

    const city = exp.city.toLowerCase();
    const expTags = parseJsonArray(exp.tags).map((t) => t.toLowerCase());

    const scored = communities
      .map((c) => {
        const cTags = parseJsonArray(c.tags);
        const matchedTags = cTags.filter((t) => expTags.includes(t.toLowerCase()));
        const mentionsCity =
          c.name.toLowerCase().includes(city) ||
          c.slug.toLowerCase().includes(city) ||
          c.description.toLowerCase().includes(city);
        const score = (mentionsCity ? 2 : 0) + Math.min(matchedTags.length, 3);
        return { community: c, score, matchedTags, mentionsCity };
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score || b.community.memberCount - a.community.memberCount)
      .slice(0, 3);

    return ok(
      scored.map((s) => ({
        id: s.community.id,
        name: s.community.name,
        slug: s.community.slug,
        description: s.community.description,
        icon: s.community.icon,
        tags: parseJsonArray(s.community.tags),
        memberCount: s.community.memberCount,
        joined: joinedIds.has(s.community.id),
        matchedTags: s.matchedTags,
        mentionsCity: s.mentionsCity,
        score: s.score,
      }))
    );
  } catch (e) {
    return handleError(e);
  }
}
