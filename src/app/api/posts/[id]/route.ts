import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";

// ---------- PATCH /api/posts/:id: toggle like (one per user) ----------
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();

    // [B6][S1-6] cap like-toggle spam: 60 toggles per user per minute
    const rl = rateLimit(`like:${user.id}`, 60, 60_000);
    if (!rl.allowed)
      return fail(`Too many like actions. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const { id } = await params;
    const post = await db.communityPost.findUnique({ where: { id } });
    if (!post) return fail("Post not found", 404);

    const existing = await db.postLike.findUnique({
      where: { postId_userId: { postId: id, userId: user.id } },
    });

    if (existing) {
      // unlike: deleteMany never throws P2025 if a concurrent unlike won the
      // race; delete + counter decrement run atomically [A2-7]
      await db.$transaction(async (tx) => {
        const removed = await tx.postLike.deleteMany({ where: { postId: id, userId: user.id } });
        if (removed.count > 0) {
          await tx.communityPost.updateMany({
            where: { id, likes: { gt: 0 } }, // never let the counter go negative
            data: { likes: { decrement: 1 } },
          });
        }
      });
    } else {
      // like (guard against a concurrent double-like)
      try {
        await db.$transaction([
          db.postLike.create({ data: { postId: id, userId: user.id } }),
          db.communityPost.update({ where: { id }, data: { likes: { increment: 1 } } }),
        ]);
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"))
          throw err;
        // already liked concurrently: treat as a no-op
      }
    }

    const updated = await db.communityPost.findUnique({
      where: { id },
      select: { likes: true },
    });
    return ok({ likes: updated?.likes ?? post.likes, liked: !existing });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- DELETE /api/posts/:id: author (or admin) removes a post ----------
// [B1] Mirrors the admin remove flow in src/app/api/admin/posts/[id]/route.ts:
// PostLike rows cascade on delete (schema onDelete: Cascade) and every OPEN
// report targeting the post is closed as RESOLVED in the same transaction.
// Unlike the admin path we do NOT notify reporters: this is the author's own
// removal, so the "removed by our moderation team" copy would be untrue.
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();

    // [B6][S1-6] cap delete spam: 10 deletes per user per minute
    const rl = rateLimit(`post-delete:${user.id}`, 10, 60_000);
    if (!rl.allowed)
      return fail(`Too many delete actions. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const { id } = await params;
    const post = await db.communityPost.findUnique({
      where: { id },
      select: { id: true, authorId: true },
    });
    if (!post) return fail("Post not found", 404);

    // author-or-admin gate: the role check is the authority for admins, the
    // row's authorId for everyone else
    if (post.authorId !== user.id && user.role !== "ADMIN")
      return fail("You can only delete your own posts", 403);

    await db.$transaction(async (tx) => {
      await tx.communityPost.delete({ where: { id } }); // likes cascade
      await tx.report.updateMany({
        where: { targetType: "POST", targetId: id, status: "OPEN" },
        data: { status: "RESOLVED" },
      });
    });

    return ok({ deleted: true });
  } catch (e) {
    return handleError(e);
  }
}
