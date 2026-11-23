import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";
import { findOpenReport } from "@/lib/moderation";

// ---------- POST /api/reports — flag content ----------
const schema = z.object({
  // validated against the registry below (unknown → 404, not 422)
  targetType: z.string().min(1),
  targetId: z.string().min(1),
  reason: z.enum(["inappropriate", "scam", "misleading", "safety", "spam", "other"]),
  details: z.string().trim().max(500).optional(),
});

const TARGET_LOOKUPS: Record<
  string,
  (id: string) => Promise<{ id: string } | null>
> = {
  EXPERIENCE: (id) => db.experience.findUnique({ where: { id }, select: { id: true } }),
  USER: (id) => db.user.findUnique({ where: { id }, select: { id: true } }),
  POST: (id) => db.communityPost.findUnique({ where: { id }, select: { id: true } }),
  REVIEW: (id) => db.review.findUnique({ where: { id }, select: { id: true } }),
  // [A3-M4/R63] communities are reportable
  COMMUNITY: (id) => db.community.findUnique({ where: { id }, select: { id: true } }),
};

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const rl = rateLimit(`report:${user.id}`, 5, 60_000);
    if (!rl.allowed)
      return fail(`Too many reports submitted. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const input = schema.parse(await req.json());

    // the reported target must actually exist
    const lookup = TARGET_LOOKUPS[input.targetType];
    if (!lookup) return fail("Reported content not found", 404);
    const target = await lookup(input.targetId);
    if (!target) return fail("Reported content not found", 404);

    // [R5-A-9] service-level dedupe: a still-OPEN ("pending") report by the
    // same reporter on the same target is returned instead of creating a
    // duplicate row. Response contract: 200 + { id, duplicate: true } — the
    // wire envelope and the `id` field stay identical to the create response
    // (201 remains create-only), so existing clients keep working.
    // Distinct targets are never blocked; a RESOLVED/DISMISSED report can be
    // re-reported (dedupe is among pending reports only).
    const open = await findOpenReport(user.id, input.targetType, input.targetId);
    if (open) return ok({ id: open.id, duplicate: true });

    const report = await db.report.create({
      data: {
        reporterId: user.id,
        targetType: input.targetType,
        targetId: input.targetId,
        reason: input.reason,
        details: input.details || null,
      },
    });
    return ok({ id: report.id }, 201);
  } catch (e) {
    return handleError(e);
  }
}
