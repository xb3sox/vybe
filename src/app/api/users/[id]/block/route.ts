import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";

// ---------- POST block / DELETE unblock a user ----------
// [A4-M3/R64] the directional block wall (BlockedUser: blocker -> blocked).
// POST is idempotent (already-blocked -> 200 ok, same `{ blocked: true }`), a
// self-block is rejected 400, and a missing OR non-ACTIVE target (SUSPENDED /
// the R62-E DELETED tombstone) reads as "User not found" — the house
// [R62-D2] 404 mask, so no account-status leak (identical body for both).
// DELETE mirrors the cadence: 200 ok even when nothing was blocked
// (idempotent), 404 ONLY when the target user row itself is missing — an
// unblock of a suspended/tombstoned account stays possible because their
// BlockedUser row still exists and remains cleanable.
// Enforced effects live in POST /api/conversations (403 on new threads), the
// socket message:send handler and the HTTP fallback POST (403 on sends) —
// all three share ONE message per surface so the blocked party cannot learn
// which side raised the wall.

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    // [A4-M3/R64] mutating sibling of the users family — throttled like the
    // other social writes (favorites 60/min cadence class; blocks are rarer,
    // 20/min is far above any real UI cadence).
    const rl = rateLimit(`user-block:${user.id}`, 20, 60_000);
    if (!rl.allowed)
      return fail(`Too many requests. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });
    const { id } = await params;
    if (id === user.id) return fail("You cannot block yourself", 400);

    // [R62-D2] 404 mask: a missing row and a non-ACTIVE row behave identically
    // here — blocking a suspended/tombstoned account is a no-op that must not
    // leak which of the two it was.
    const target = await db.user.findUnique({
      where: { id },
      select: { id: true, status: true },
    });
    if (!target || target.status !== "ACTIVE")
      return fail("User not found", 404);

    // idempotent create — the (blockerId, blockedId) unique pair means a
    // concurrent repeat POST is the favorites-route pattern: P2002 race
    // resolves to "already blocked", never a second row
    const existing = await db.blockedUser.findUnique({
      where: { blockerId_blockedId: { blockerId: user.id, blockedId: id } },
    });
    if (existing) return ok({ blocked: true });
    try {
      await db.blockedUser.create({ data: { blockerId: user.id, blockedId: id } });
    } catch (err) {
      // concurrent block — the row now exists, treat as blocked
      if (!((err as { code?: string })?.code === "P2002")) throw err;
    }
    return ok({ blocked: true });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const rl = rateLimit(`user-block:${user.id}`, 20, 60_000);
    if (!rl.allowed)
      return fail(`Too many requests. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });
    const { id } = await params;
    // 404 only for a row that is gone entirely — no status gate on unblock
    // (see the header note): a SUSPENDED/DELETED target stays unblockable.
    const target = await db.user.findUnique({ where: { id }, select: { id: true } });
    if (!target) return fail("User not found", 404);

    // idempotent: deleteMany never throws when no row existed
    await db.blockedUser.deleteMany({
      where: { blockerId: user.id, blockedId: id },
    });
    return ok({ blocked: false });
  } catch (e) {
    return handleError(e);
  }
}
