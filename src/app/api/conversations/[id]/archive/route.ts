import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";

// ---------- PATCH archive / unarchive (caller's side only) ----------
// [A4-M3/R64] per-side archive, same semantics as lastReadAAt/lastReadBAt:
// only the CALLER's marker moves (archivedAAt when the caller is userA, else
// archivedBAt) — the partner's list is never touched. Archived rows leave the
// default GET /api/conversations list (my-side marker null) and surface under
// ?archived=true (the archive drawer source); a NEW incoming message clears
// the recipient-side marker again (chat service + HTTP fallback POST), so
// archive is reversible and self-healing, never a delete.

const patchSchema = z.object({ archived: z.boolean() });

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    // [A4-M3/R64] mutating sibling of the conversation family — every write
    // path in this family carries a limiter (single-writer SQLite). 20/min
    // covers row archive + unarchive + drawer round-trips with headroom.
    const rl = rateLimit(`conv-archive:${user.id}`, 20, 60_000);
    if (!rl.allowed)
      return fail(`Too many updates. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });
    const { id } = await params;
    const { archived } = patchSchema.parse(await req.json());

    const convo = await db.conversation.findUnique({ where: { id } });
    if (!convo) return fail("Conversation not found", 404);
    // participant gate — same shape as the [id] route's ensureParticipant
    if (convo.userAId !== user.id && convo.userBId !== user.id)
      return fail("Not allowed", 403);

    await db.conversation.update({
      where: { id },
      data:
        convo.userAId === user.id
          ? { archivedAAt: archived ? new Date() : null }
          : { archivedBAt: archived ? new Date() : null },
    });
    return ok({ archived });
  } catch (e) {
    return handleError(e);
  }
}
