import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireRole } from "@/lib/auth";
import { notifyReportersOfOutcome } from "@/lib/moderation";

// ---------- PATCH /api/admin/reports/:id — resolve / dismiss ----------
const schema = z.object({ action: z.enum(["resolve", "dismiss"]) });

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireRole("ADMIN");
    // [R5-D-4] shared admin-op budget (mirrors admin/users)
    const rl = rateLimit(`admin-op:${admin.id}`, 60, 60_000);
    if (!rl.allowed)
      return fail(`Too many admin operations. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const { id } = await params;
    const { action } = schema.parse(await req.json());

    const report = await db.report.findUnique({ where: { id } });
    if (!report) return fail("Report not found", 404);

    // Conditional state transition: only a PATCH that flips OPEN → terminal
    // state wins; concurrent/duplicate PATCHes on an already-closed report get
    // a 409 instead of silently overwriting it.
    // [A3-M5/R63] audit trail stamps ride the SAME conditional updateMany —
    // a 409 race can never leave a half-stamped row (snapshot fields:
    // resolvedByName is immutable history, resolvedById is relation-free).
    const res = await db.report.updateMany({
      where: { id, status: "OPEN" },
      data: {
        status: action === "resolve" ? "RESOLVED" : "DISMISSED",
        resolvedById: admin.id,
        resolvedByName: admin.name,
        resolvedAt: new Date(),
      },
    });
    if (res.count === 0) return fail("Report already processed", 409);

    // [R5-A-9] every DISTINCT reporter with a pending report on this target
    // learns the outcome — including this report's own reporter, whose row is
    // no longer OPEN at this point and is therefore passed explicitly.
    // Best-effort (isolated try/catch, same isolation as moderation.ts's
    // host-summary notice): the committed state transition above must never
    // regress to a 500 because a notification write hiccupped.
    try {
      await notifyReportersOfOutcome({
        targetType: report.targetType,
        targetId: report.targetId,
        outcome: action === "resolve" ? "RESOLVED" : "DISMISSED",
        extraReporterIds: [report.reporterId],
      });
    } catch (err) {
      console.error("[admin/reports] reporter notification failed", err);
    }

    return ok({ done: true });
  } catch (e) {
    return handleError(e);
  }
}
