import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit, parseJsonArray } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";
import { serializeHost, HOST_SELECT } from "@/lib/serializers";

// ---------- GET my conversations ----------
// [A4-M3/R64] the default list is now MY-side-unarchived only (my
// archivedAAt/archivedBAt marker null — per-side, like lastReadAAt/BAt);
// `?archived=true` swaps the source to MY-side-archived rows (the archive
// drawer). Each row additionally carries `archived` (my side) and
// `blockedByMe` (I blocked the partner — ONE set-lookup query for the whole
// page, no N+1). Whether the PARTNER blocked me is never exposed (privacy).
export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    // [R62-D7] GET parity: every sibling mutating route in this family carries
    // a limiter while the list read (two fan-out queries incl. a groupBy) was
    // unthrottled — a misbehaving client could hammer single-writer SQLite.
    // 120/min matches the sibling GET budget (communities pub GET).
    const rl = rateLimit(`conv-get:${user.id}`, 120, 60_000);
    if (!rl.allowed)
      return fail(`Too many requests. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });
    const archivedOnly = req.nextUrl.searchParams.get("archived") === "true";
    const convos = await db.conversation.findMany({
      where: {
        AND: [
          { OR: [{ userAId: user.id }, { userBId: user.id }] },
          // my-side archive filter: userA rows -> archivedAAt, userB rows ->
          // archivedBAt (the OR of the two conjunctions is exactly "MY marker
          // is null / not null" — the partner's marker is never consulted)
          archivedOnly
            ? {
                OR: [
                  { userAId: user.id, archivedAAt: { not: null } },
                  { userBId: user.id, archivedBAt: { not: null } },
                ],
              }
            : {
                OR: [
                  { userAId: user.id, archivedAAt: null },
                  { userBId: user.id, archivedBAt: null },
                ],
              },
        ],
      },
      include: {
        userA: { select: HOST_SELECT },
        userB: { select: HOST_SELECT },
        experience: true,
        messages: { orderBy: { createdAt: "desc" }, take: 1 },
      },
      orderBy: { lastMessageAt: "desc" },
      take: 50,
    });

    // [A4-M3/R64] blockedByMe for the whole page in ONE query — the set of
    // ids I have blocked, converted to a Set for per-row membership. This is
    // deliberately ONE findMany on blockerId (no per-row lookups): the list
    // stay put at two fan-out queries + this single read.
    const blockedByMeSet = new Set(
      (
        await db.blockedUser.findMany({
          where: { blockerId: user.id },
          select: { blockedId: true },
        })
      ).map((b) => b.blockedId)
    );

    // unread counts for all conversations in ONE grouped query (no N+1):
    // per conversation, messages from the partner newer than my read marker
    const unreadMap = new Map<string, number>();
    if (convos.length > 0) {
      const unreadGroups = await db.message.groupBy({
        by: ["conversationId"],
        _count: { _all: true },
        where: {
          OR: convos.map((c) => ({
            conversationId: c.id,
            createdAt: {
              gt: (c.userAId === user.id ? c.lastReadAAt : c.lastReadBAt) ?? new Date(0),
            },
          })),
          senderId: { not: user.id },
        },
      });
      for (const g of unreadGroups) unreadMap.set(g.conversationId, g._count._all);
    }

    return ok(
      convos.map((c) => {
        const partner = c.userAId === user.id ? c.userB : c.userA;
        return {
          id: c.id,
          partner: serializeHost(partner),
          experience: c.experience
            ? {
                id: c.experience.id,
                title: c.experience.title,
                images: parseJsonArray(c.experience.images),
              }
            : null,
          lastMessage: c.messages[0]?.body ?? null,
          lastMessageAt: c.lastMessageAt.toISOString(),
          unread: unreadMap.get(c.id) ?? 0,
          // [A4-M3/R64] additive envelope fields (optional-tolerant clients):
          // my-side archive state + whether I blocked the partner. Never
          // the reverse direction (partner-blocked-me stays server-private).
          archived: (c.userAId === user.id ? c.archivedAAt : c.archivedBAt) !== null,
          blockedByMe: blockedByMeSet.has(partner.id),
        };
      })
    );
  } catch (e) {
    return handleError(e);
  }
}

// ---------- POST start (or get) a conversation ----------
const postSchema = z.object({
  partnerId: z.string().min(1),
  experienceId: z.string().min(1).optional(),
  firstMessage: z.string().trim().max(2000).optional(),
  clientId: z.string().max(64).optional(), // [A1-6] dedupe key for the first message
});

// [A1-5] in-process mutex closes the duplicate-conversation race: concurrent
// POSTs for the same pair+experience serialize on this key. The P2002 catch
// inside the transaction remains as the cross-process backstop.
const conversationLocks = new Map<string, Promise<unknown>>();

async function runExclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = conversationLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const chained = prev.then(
    () => gate,
    () => gate
  );
  conversationLocks.set(key, chained);
  try {
    await prev;
    return await fn();
  } finally {
    release();
    if (conversationLocks.get(key) === chained) conversationLocks.delete(key);
  }
}

type StartConvoResult = {
  ok: boolean;
  conversationId?: string;
  conflict?: boolean;
};

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    // Round-4 audit [A-F3]: every other mutating route carries a limiter; this
    // one let a single account mint unlimited conversations AND bypass the
    // 30/min message budget to spam the partner with first-message
    // notifications. 10/min matches the sibling social-write cadence.
    const rl = rateLimit(`conv:${user.id}`, 10, 60_000);
    if (!rl.allowed)
      return fail(`Too many conversations started. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });
    const { partnerId, experienceId, firstMessage, clientId } = postSchema.parse(
      await req.json()
    );
    if (partnerId === user.id)
      return fail("You cannot message yourself", 400);

    const partner = await db.user.findUnique({ where: { id: partnerId } });
    if (!partner) return fail("User not found", 404);
    // [R62-D2/RV-M6] any non-ACTIVE partner is unreachable — SUSPENDED or the
    // R62-E DELETED tombstone (anonymized row that can never sign in again):
    // the row behaves exactly like a missing one on this surface (404 mask, no
    // status leak), so no fresh conversation or notification mints into an
    // inbox that can never be opened.
    if (partner.status !== "ACTIVE")
      return fail("This account is unavailable", 404);

    // [A4-M3/R64] block wall: ANY direction of block between me and the
    // partner (I blocked them OR they blocked me) stops a NEW conversation —
    // the single shared 403 message is deliberate (no leak of WHO blocked,
    // the R62-D2 no-status-leak discipline) and it guards both sides
    // symmetrically, since a thread neither party can message is worthless.
    const blockRow = await db.blockedUser.findFirst({
      where: {
        OR: [
          { blockerId: user.id, blockedId: partnerId },
          { blockerId: partnerId, blockedId: user.id },
        ],
      },
      select: { id: true },
    });
    if (blockRow) return fail("This conversation is unavailable", 403);

    if (experienceId) {
      const experience = await db.experience.findUnique({
        where: { id: experienceId },
        select: { id: true, status: true },
      });
      if (!experience) return fail("Experience not found", 404);
      // [R62-D2] PENDING/REJECTED listings must not anchor NEW conversations —
      // bookings/suggest pattern (non-approved → the same 404 mask, so no
      // listing-state information leaks). PAUSED stays reachable: hosts pause
      // approved listings seasonally and still message their booked guests
      // (HostDashboard flow), mirroring the experiences/[id] booking-holder
      // carve-out for self-paused rows.
      if (experience.status === "PENDING" || experience.status === "REJECTED")
        return fail("Experience not found", 404);
    }

    const [userAId, userBId] = [user.id, partnerId].sort();
    const convoWhere = {
      userAId,
      userBId,
      experienceId: experienceId ?? null,
    };
    const lockKey = `${[user.id, partnerId].sort().join("|")}:${experienceId ?? "dm"}`;

    const result = await runExclusive(lockKey, async (): Promise<StartConvoResult> => {
      // find-or-create inside one transaction closes the duplicate race
      // even for NULL experienceId rows (SQLite unique indexes treat NULLs
      // as distinct, so the P2002 fallback is only a second line of defense).
      // [R62-D2] the transaction now reports whether it CREATED the row — the
      // firstMessage block below is gated on it: a repeat "Message host" click
      // that resolves to the EXISTING conversation returns it as-is instead of
      // appending another canned message + notification.
      const found = await db.$transaction(async (tx) => {
        const existing = await tx.conversation.findFirst({ where: convoWhere });
        if (existing) return { convo: existing, created: false };
        try {
          const convo = await tx.conversation.create({ data: convoWhere });
          // [A4-D8/R65] bare-create recipient badge — the real in-app DM flow:
          // HostDashboard "Message guest" posts {partnerId, experienceId} with
          // NO firstMessage, then the host navigates to the thread and types
          // there, so a bare create minted NOTHING and the recipient never
          // learned the conversation existed (only the firstMessage branch
          // below notified). Mint the "New conversation from ..." mirror of
          // the [A1-6] "New message from ..." grammar: body null (no message
          // to preview yet), link straight to the thread. MINTED INSIDE THE
          // CREATE TRANSACTION (R65-M1): the badge and the row land or vanish
          // together — a mid-insert failure can never strand a conversation
          // the recipient was never notified about (a client retry would hit
          // created:false and silently skip the badge — the exact pre-R65
          // defect). Placement here also gives the dedupe for free: the
          // existing/P2002-winner paths below return created:false and mint
          // nothing (the [R62-D] repeat-CTA discipline). The block wall and
          // partner-ACTIVE gates above already stopped unreachable recipients.
          if (!firstMessage) {
            const recipientId = convo.userAId === user.id ? convo.userBId : convo.userAId;
            await tx.notification.create({
              data: {
                userId: recipientId,
                type: "MESSAGE",
                title: `New conversation from ${user.name}`,
                body: null,
                link: `/conversations/${convo.id}`,
              },
            });
          }
          return { convo, created: true };
        } catch (err) {
          // unique race — refetch
          if ((err as { code?: string })?.code === "P2002") {
            const winner = await tx.conversation.findFirst({ where: convoWhere });
            return winner ? { convo: winner, created: false } : null;
          }
          throw err;
        }
      });
      if (!found) return { ok: false };
      const { convo, created } = found;

      if (firstMessage && created) {
        try {
          // [A2-8] persist atomically: message + lastMessageAt + recipient badge
          await db.$transaction(async (tx) => {
            await tx.message.create({
              data: {
                conversationId: convo.id,
                senderId: user.id,
                body: firstMessage,
                clientId: clientId ?? null,
              },
            });
            await tx.conversation.update({
              where: { id: convo.id },
              data: { lastMessageAt: new Date() },
            });
            // [A1-6] unread badge for the partner — mirrors the [id] route block
            const recipientId = convo.userAId === user.id ? convo.userBId : convo.userAId;
            await tx.notification.create({
              data: {
                userId: recipientId,
                type: "MESSAGE",
                title: `New message from ${user.name}`,
                body: firstMessage.slice(0, 100),
                link: `/conversations/${convo.id}`,
              },
            });
          });
        } catch (err) {
          // [A1-6] clientId duplicate — mirror the [id] route: winner in this
          // conversation → return the existing conversation; winner elsewhere → conflict
          if (
            clientId &&
            err instanceof Prisma.PrismaClientKnownRequestError &&
            err.code === "P2002" &&
            String(err.meta?.target ?? "").includes("clientId")
          ) {
            const winner = await db.message.findUnique({ where: { clientId } });
            if (winner && winner.conversationId === convo.id)
              return { ok: true, conversationId: convo.id };
            if (winner) return { ok: false, conflict: true };
          }
          throw err;
        }
      }

      return { ok: true, conversationId: convo.id };
    });

    if (result.conflict)
      return fail("That message was already sent in another conversation", 409);
    // [A3-13] the only way to land here is the find-or-create race resolving
    // to null (row vanished mid-transaction) — transient by definition, so it
    // reads as a retryable service condition, not a permanent server error.
    if (!result.ok || !result.conversationId)
      return fail("Could not start the conversation. Try again in a moment.", 503);
    return ok({ conversationId: result.conversationId });
  } catch (e) {
    return handleError(e);
  }
}
