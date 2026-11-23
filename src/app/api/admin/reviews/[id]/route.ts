import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireRole } from "@/lib/auth";
import { notifyReportersOfOutcome } from "@/lib/moderation";

// ---------- DELETE /api/admin/reviews/:id — remove a reported review ----------
// [R5-D-7] Review has no status column, and hard delete IS the established
// convention for reported content of this kind — the admin overview already
// renders "Deleted review" previews for missing rows. Deleting a reported
// review atomically recomputes the experience + host rating aggregates
// (the invariant the review-create path maintains), closes every pending
// (OPEN) report on it as RESOLVED (the Report model's actioned terminal
// state), and notifies each DISTINCT reporter — all-or-nothing.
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

    const review = await db.review.findUnique({
      where: { id },
      include: { experience: { select: { hostId: true } } },
    });
    if (!review) return fail("Review not found", 404);

    await db.$transaction(async (tx) => {
      // capture the pending reporters INSIDE the tx
      const pending = await tx.report.findMany({
        where: { targetType: "REVIEW", targetId: id, status: "OPEN" },
        select: { reporterId: true },
      });
      await notifyReportersOfOutcome(
        {
          targetType: "REVIEW",
          targetId: id,
          outcome: "REMOVED",
          extraReporterIds: pending.map((r) => r.reporterId),
        },
        tx
      );
      await tx.review.delete({ where: { id } });

      // recompute the two rating aggregates exactly like the review-create
      // path (src/app/api/experiences/[id]/reviews/route.ts) — a removed
      // review must not keep inflating listing/host ratings. NOTE: freeing
      // the unique bookingId lets the guest review that booking again.
      const expAgg = await tx.review.aggregate({
        where: { experienceId: review.experienceId },
        _avg: { rating: true },
        _count: true,
      });
      await tx.experience.update({
        where: { id: review.experienceId },
        data: {
          rating: Math.round((expAgg._avg.rating || 0) * 10) / 10,
          reviewCount: expAgg._count,
        },
      });
      const hostAgg = await tx.review.aggregate({
        where: { experience: { hostId: review.experience.hostId } },
        _avg: { rating: true },
        _count: true,
      });
      await tx.user.update({
        where: { id: review.experience.hostId },
        data: {
          rating: Math.round((hostAgg._avg.rating || 0) * 10) / 10,
          reviewCount: hostAgg._count,
        },
      });

      await tx.report.updateMany({
        where: { targetType: "REVIEW", targetId: id, status: "OPEN" },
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
