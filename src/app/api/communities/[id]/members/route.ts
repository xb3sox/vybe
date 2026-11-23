import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit, clientIp } from "@/lib/api-helpers";

// ---------- GET community members (public read, paginated) ----------
// [B-2/R32] the CONNECT stage had no way to see who's in a community (the
// detail feed exposed only post authors) — this endpoint serves the member
// grid in the community detail view.

const querySchema = z.object({
  // page numbers start at 1; limit capped so a feed-sized payload never
  // exceeds ~48 avatars per fetch
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(24),
});

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // [A1-23/B-F7 lineage] public read, standard rate limit — cheap but a
    // scraper would still hammer the membership table page by page. Keyed via
    // clientIp() per the D-F2 trust model (raw x-forwarded-for would let a
    // spoofed header mint a fresh bucket per request — R32-R F-1)
    const rl = rateLimit(`cmembers:${clientIp(req)}`, 60, 60_000);
    if (!rl.allowed)
      return fail(`Too many requests. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });

    const { id } = await params;
    const { page, limit } = querySchema.parse(Object.fromEntries(req.nextUrl.searchParams));

    const community = await db.community.findUnique({ where: { id }, select: { id: true } });
    if (!community) return fail("Community not found", 404);

    // joinedAt asc with a userId tiebreaker: fully deterministic order even
    // for memberships created in the same millisecond (seed loops), so skip/
    // take can never duplicate or omit a row across page boundaries [R32-R F-3]
    // [R33-R] user.status ACTIVE gate on BOTH queries: suspended (admin-banned)
    // users read as nonexistent on every public user-directory surface (the
    // users/[id] rule) — without the gate their cards render here and their
    // profile links 404 (session review agent-A finding 1), and total/hasMore
    // count ghosts
    const activeGate = { communityId: id, user: { status: "ACTIVE" } } as const;
    const [memberships, total] = await Promise.all([
      db.communityMembership.findMany({
        where: activeGate,
        orderBy: [{ joinedAt: "asc" }, { userId: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          userId: true,
          joinedAt: true,
          user: { select: { id: true, name: true, avatarColor: true } },
        },
      }),
      db.communityMembership.count({ where: activeGate }),
    ]);

    return ok({
      members: memberships.map((m) => ({
        id: m.user.id,
        name: m.user.name,
        avatarColor: m.user.avatarColor,
        joinedAt: m.joinedAt.toISOString(),
      })),
      total,
      page,
      hasMore: page * limit < total,
    });
  } catch (e) {
    return handleError(e);
  }
}
