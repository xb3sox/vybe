import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireRole } from "@/lib/auth";
import { notifyReportersOfOutcome } from "@/lib/moderation";

// ---------- DELETE /api/admin/posts/:id — remove a reported community post ----------
// [R5-D-7] CommunityPost has no status column, and hard delete IS the
// established convention for reported content of this kind — the admin
// overview already renders "Deleted post" previews for missing rows, and
// PostLike rows cascade on delete (schema onDelete: Cascade). Deleting a
// reported post atomically closes every pending (OPEN) report on it as
// RESOLVED (the Report model's actioned terminal state) and notifies each
// DISTINCT reporter, so content can never vanish while its reporters stay
// unsatisfied or unnotified.
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireRole("ADMIN");
    // [R5-D-4] shared admin-op budget (mirrors admin/users + admin/reports)
    const rl = rateLimit(`admin-op:${admin.id}`, 60, 60_000);
    if (!rl.allowed)
      return fail(`Too many admin operations. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const { id } = await params;

    const post = await db.communityPost.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!post) return fail("Post not found", 404);

    await db.$transaction(async (tx) => {
      // capture the pending reporters INSIDE the tx, then remove the content
      // (likes cascade), action every OPEN report on it as RESOLVED, and
      // notify each DISTINCT reporter — all-or-nothing
      const pending = await tx.report.findMany({
        where: { targetType: "POST", targetId: id, status: "OPEN" },
        select: { reporterId: true },
      });
      await notifyReportersOfOutcome(
        {
          targetType: "POST",
          targetId: id,
          outcome: "REMOVED",
          extraReporterIds: pending.map((r) => r.reporterId),
        },
        tx
      );
      await tx.communityPost.delete({ where: { id } });
      await tx.report.updateMany({
        where: { targetType: "POST", targetId: id, status: "OPEN" },
        // [A3-M5/R63-RV-M1] deletion-closed reports carry the audit trail too —
        // the actor who removed the content, not a bare status flip
        data: {
          status: "RESOLVED",
          resolvedById: admin.id,
          resolvedByName: admin.name,
          resolvedAt: new Date(),
        },
      });
    });

    return ok({ deleted: true });
  } catch (e) {
    return handleError(e);
  }
}
