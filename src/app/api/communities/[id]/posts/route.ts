import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";
import { serializeHost, HOST_SELECT, serializeExperienceCard } from "@/lib/serializers";
import {
  buildCommunityPostNotification,
  communityUnreadScanBase,
} from "@/lib/community-notifications";

// ---------- GET posts of a community ----------
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    // [B5][S1-5/A1-8] parent lookup first — a bogus community id must 404 like
    // the community detail route, not silently return an empty post list
    const community = await db.community.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!community) return fail("Community not found", 404);

    const posts = await db.communityPost.findMany({
      where: { communityId: id },
      include: {
        author: { select: HOST_SELECT },
        // [B-1/R31] attached experience card (only APPROVED listings can be
        // attached at create time; a listing deleted later drops the card)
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
    });
    return ok(
      posts.map((p) => ({
        id: p.id,
        body: p.body,
        likes: p.likes,
        createdAt: p.createdAt.toISOString(),
        author: serializeHost(p.author),
        communityId: p.communityId,
        experience: p.experience ? serializeExperienceCard(p.experience) : null,
      }))
    );
  } catch (e) {
    return handleError(e);
  }
}

// ---------- POST create post ----------
// [B-1/R31] optional experienceId attaches a public-listing card to the post
const postSchema = z.object({
  body: z.string().trim().min(2).max(1000),
  experienceId: z.string().trim().min(1).max(64).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();

    // [A1-23/A3-2] cap post spam: 10 posts per user per minute
    const rl = rateLimit(`post:${user.id}`, 10, 60_000);
    if (!rl.allowed)
      return fail(`Too many posts. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const { id } = await params;
    const { body, experienceId } = postSchema.parse(await req.json());

    const community = await db.community.findUnique({ where: { id } });
    if (!community) return fail("Community not found", 404);

    // membership gates FIRST (403) — validating the experience before the
    // membership check would give non-members an APPROVED/PENDING status
    // oracle on listings they cannot see [R31-R L3]
    const membership = await db.communityMembership.findUnique({
      where: { userId_communityId: { userId: user.id, communityId: id } },
    });
    if (!membership)
      return fail("Join the community before posting", 403);

    // [B-1/R31] only a PUBLICLY LISTED experience may be shared — attaching a
    // PENDING/REJECTED/PAUSED row would leak an unapproved listing into feeds
    let sharedExperience: { id: string } | null = null;
    if (experienceId) {
      const exp = await db.experience.findUnique({
        where: { id: experienceId },
        select: { id: true, status: true },
      });
      if (!exp || exp.status !== "APPROVED")
        return fail("That experience isn't publicly listed", 422);
      sharedExperience = { id: exp.id };
    }

    // [B-4/R41] post create + member fanout move atomically: a notification
    // must never exist for a post that failed to persist (and vice versa —
    // the exact $transaction shape conversations/[id]/route.ts established)
    const post = await db.$transaction(async (tx) => {
      const created = await tx.communityPost.create({
        data: {
          communityId: id,
          authorId: user.id,
          body,
          ...(sharedExperience ? { experienceId: sharedExperience.id } : {}),
        },
      });

      // [B-4/R41] COMMUNITY fanout — notify every unmuted ACTIVE member except
      // the author. Fanout is bounded like every other scan in the codebase
      // (take: 200, the jobs.ts convention); oldest-members-first ordering
      // [R41-R W2] makes WHICH members a >200 community drops deterministic
      // (and honest: members since the earliest join get the feed first) —
      // full delivery at product scale wants the B-16 pagination round.
      const recipients = await tx.communityMembership.findMany({
        where: {
          communityId: id,
          mutedAt: null, // [B-4] the mute lives on the membership row itself
          userId: { not: user.id },
          user: { status: "ACTIVE" }, // same gate the members grid uses
        },
        select: { userId: true },
        orderBy: { joinedAt: "asc" },
        take: 200,
      });

      // unread-dedupe: a member whose last COMMUNITY row is still unread gets
      // no second row — reading the bell re-arms the channel (self-throttling,
      // the R33 dedupe isomorph with `read: false` added; the key is spread
      // from the pure module so the tested predicate and this scan can't drift)
      if (recipients.length > 0) {
        const alreadyNotified = await tx.notification.findMany({
          where: {
            userId: { in: recipients.map((r) => r.userId) },
            ...communityUnreadScanBase(id),
          },
          select: { userId: true },
        });
        const notified = new Set(alreadyNotified.map((r) => r.userId));
        const rows = recipients
          .filter((r) => !notified.has(r.userId))
          .map((r) =>
            buildCommunityPostNotification({
              userId: r.userId,
              communityId: id,
              communityName: community.name,
              authorName: user.name,
              postBody: body,
            })
          );
        if (rows.length > 0) await tx.notification.createMany({ data: rows });
      }

      return created;
    });
    return ok({ id: post.id }, 201);
  } catch (e) {
    return handleError(e);
  }
}
