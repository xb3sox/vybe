import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ok, fail, handleError, parseJsonArray, rateLimit, clientIp } from "@/lib/api-helpers";
import { requireUser, getSessionUser } from "@/lib/auth";

// ---------- GET /api/communities — list with membership (public read) ----------
export async function GET(req: NextRequest) {
  try {
    // [B7][A1-6] generous per-IP throttle for this public GET (the homepage
    // fires ~4 GETs on mount — 120/min per IP is deliberately generous)
    const pubRl = rateLimit(`pub:${clientIp(req)}`, 120, 60_000);
    if (!pubRl.allowed)
      return fail("Too many requests. Try again shortly", 429, {
        "Retry-After": String(pubRl.retryIn), // [B18]
      });

    // public read; `joined` is only meaningful for a signed-in viewer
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
      include: { _count: { select: { posts: true } } },
      orderBy: { memberCount: "desc" },
      take: 200, // [B10][D1-9] bound the unbounded list query
    });
    return ok(
      communities.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        description: c.description,
        icon: c.icon,
        tags: parseJsonArray(c.tags),
        memberCount: c.memberCount,
        postCount: c._count.posts,
        joined: joinedIds.has(c.id),
      }))
    );
  } catch (e) {
    return handleError(e);
  }
}

// ---------- POST create community ----------
const createSchema = z.object({
  name: z.string().trim().min(4).max(60),
  description: z.string().trim().min(20).max(600),
  // [DS-4] clients now send icon KEYS ("flame", "landmark", …) instead of emoji
  // glyphs — the old max(4) sized for emojis rejected 11 of 16 keys. Render-time
  // CommunityGlyph resolves both keys and any legacy emoji rows (fallback Compass).
  icon: z.string().trim().min(1).max(24).default("compass"),
  tags: z.array(z.string().max(30)).max(6).default([]),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();

    // [A1-23/A3-2] cap community-creation spam: 3 per user per minute
    const rl = rateLimit(`comm:${user.id}`, 3, 60_000);
    if (!rl.allowed)
      return fail(`Too many communities created. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const input = createSchema.parse(await req.json());
    const slug =
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "") +
      "-" +
      Math.random().toString(36).slice(2, 6);

    let community;
    try {
      community = await db.community.create({
        data: {
          name: input.name,
          slug,
          description: input.description,
          icon: input.icon,
          tags: JSON.stringify(input.tags),
          memberCount: 1,
          memberships: { create: { userId: user.id } },
        },
      });
    } catch (err) {
      // name (or slug) already taken
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
        return fail("A community with that name already exists", 409);
      throw err;
    }
    return ok({ id: community.id }, 201);
  } catch (e) {
    return handleError(e);
  }
}
