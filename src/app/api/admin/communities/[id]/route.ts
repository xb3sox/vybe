import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireRole } from "@/lib/auth";

// ---------- DELETE /api/admin/communities/:id — remove a community ----------
// [A3-M4/R63] admin power over communities — previously communities were the
// only content an admin could neither see reported nor act on. Irreversible
// (cascades memberships + posts): the client MUST confirm (AlertDialog guard,
// AdminDashboard lane). Open COMMUNITY reports are NOT auto-resolved — a
// DELIBERATE divergence from the post/review deleteContent flow (which
// auto-resolves + notifies): the community itself was the reported target,
// so the admin who saw the report resolves it explicitly for the audit trail
// ([A3-M5/R63] the moderation queue stamps them on PATCH).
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

    // Conditional delete: only a DELETE on a row that still exists wins;
    // a concurrent/duplicate DELETE sees count 0 → 404 instead of erroring.
    // FK cascades remove the community's memberships and posts (schema
    // onDelete: Cascade) — no orphaned rows, no manual cleanup.
    const res = await db.community.deleteMany({ where: { id } });
    if (res.count === 0) return fail("Community not found", 404);

    return ok({ done: true });
  } catch (e) {
    return handleError(e);
  }
}
