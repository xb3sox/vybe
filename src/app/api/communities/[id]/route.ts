import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit, parseJsonArray } from "@/lib/api-helpers";
import { requireUser, getSessionUser } from "@/lib/auth";
import { serializeHost, HOST_SELECT, serializeExperienceCard } from "@/lib/serializers";

// ---------- GET community detail + posts (public read) ----------
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    // public read; membership + liked state only for a signed-in viewer
    const user = await getSessionUser();
    const community = await db.community.findUnique({
      where: { id },
      include: {
        posts: {
          include: {
            author: { select: HOST_SELECT },
            // [B-1/R31] attached experience card on community feed posts
            experience: {
              select: {
                id: true,
                title: true,
                city: true,
                country: true,
                priceCents: true,
                durationMins: true,
                images: true,
                rating: true,
                reviewCount: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
        },
        memberships: user
          ? { where: { userId: user.id }, select: { mutedAt: true } }
          : false,
      },
    });
    if (!community) return fail("Community not found", 404);

    // posts the session user liked (empty for anonymous viewers)
    const postIds = community.posts.map((p) => p.id);
    const likedIds =
      user && postIds.length > 0
        ? (
            await db.postLike.findMany({
              where: { userId: user.id, postId: { in: postIds } },
              select: { postId: true },
            })
          ).map((l) => l.postId)
        : [];

    return ok({
      id: community.id,
      name: community.name,
      slug: community.slug,
      description: community.description,
      icon: community.icon,
      tags: parseJsonArray(community.tags),
      memberCount: community.memberCount,
      joined: (community.memberships?.length ?? 0) > 0,
      // [B-4/R41] the caller's post-notification mute (drives the detail-header
      // toggle; false for guests/non-members — there is nothing to mute)
      muted: (community.memberships?.[0]?.mutedAt ?? null) !== null,
      likedIds,
      posts: community.posts.map((p) => ({
        id: p.id,
        body: p.body,
        likes: p.likes,
        createdAt: p.createdAt.toISOString(),
        author: serializeHost(p.author),
        communityId: p.communityId,
        experience: p.experience ? serializeExperienceCard(p.experience) : null,
      })),
    });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- POST join/leave ----------
// [B-4/R41] the notification mute is deliberately NOT an action here: a POST
// {action:"mute"} would fall through the join/leave branches as a silent
// no-op, so it lives on the PATCH handler below (membership mutations vs.
// preference mutations stay separate).
const actionSchema = z.object({ action: z.enum(["join", "leave"]) });

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    // Round-4 audit [B-F7]: join/leave churn was unthrottled; 60/min covers
    // any real browsing cadence.
    const rl = rateLimit(`cmember:${user.id}`, 60, 60_000);
    if (!rl.allowed)
      return fail(`Too many actions. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const { id } = await params;
    const { action } = actionSchema.parse(await req.json());

    const community = await db.community.findUnique({ where: { id } });
    if (!community) return fail("Community not found", 404);

    const key = { userId_communityId: { userId: user.id, communityId: id } };
    const membership = await db.communityMembership.findUnique({ where: key });

    if (action === "join" && !membership) {
      // membership + counter move atomically; a concurrent join loses gracefully
      try {
        await db.$transaction(async (tx) => {
          await tx.communityMembership.create({
            data: { userId: user.id, communityId: id },
          });
          await tx.community.update({
            where: { id },
            data: { memberCount: { increment: 1 } },
          });
        });
        return ok({ joined: true });
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2002"
        )
          return ok({ joined: true }); // already a member — current state
        throw err;
      }
    }
    if (action === "leave" && membership) {
      await db.$transaction(async (tx) => {
        const del = await tx.communityMembership.deleteMany({
          where: { userId: user.id, communityId: id },
        });
        // only decrement when we actually deleted exactly one row
        if (del.count === 1) {
          await tx.community.update({
            where: { id },
            data: { memberCount: { decrement: 1 } },
          });
        }
      });
      return ok({ joined: false });
    }
    return ok({ joined: action === "join" });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- PATCH mute/unmute post notifications [B-4/R41] ----------
const muteSchema = z.object({ muted: z.boolean() });

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    // [R41-R W1] the mute PATCH is throttled like its join/leave sibling and
    // the notifications read-marker (same cadence budget: 60/min)
    const rl = rateLimit(`cmember:${user.id}`, 60, 60_000);
    if (!rl.allowed)
      return fail(`Too many actions. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const { id } = await params;
    const { muted } = muteSchema.parse(await req.json());

    // community first (same 404 wording as join/leave — no membership oracle
    // for a bogus id), then the membership row the preference lives on
    const community = await db.community.findUnique({ where: { id } });
    if (!community) return fail("Community not found", 404);

    const membership = await db.communityMembership.findUnique({
      where: { userId_communityId: { userId: user.id, communityId: id } },
    });
    // the mute is a membership preference: there is nothing to silence for a
    // non-member (and no row to write it on) — mirror the join/leave 404 shape
    if (!membership) return fail("Join the community before managing updates", 404);

    await db.communityMembership.update({
      where: { userId_communityId: { userId: user.id, communityId: id } },
      data: { mutedAt: muted ? new Date() : null },
    });
    return ok({ muted });
  } catch (e) {
    return handleError(e);
  }
}
