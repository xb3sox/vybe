import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ok, fail, handleError, parseJsonArray, rateLimit, intParam } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";
import { serializeHost, HOST_SELECT } from "@/lib/serializers";

function ensureParticipant(
  convo: { userAId: string; userBId: string },
  userId: string
) {
  return convo.userAId === userId || convo.userBId === userId;
}

// [R64/RV-F4] sentinel thrown INSIDE the persist transaction when a block
// landed after the pre-tx wall check — caught by the POST handler to return
// the exact block 403 (same words as the pre-tx wall) instead of a generic 500
class BlockRacedSendError extends Error {
  constructor() {
    super("blocked mid-send");
    this.name = "BlockRacedSendError";
  }
}

// ---------- GET conversation + message history ----------
// [B2][A1-2] cursor pagination: `before` (ISO date or message id) reaches older
// pages; `take` defaults to 100 and is capped at 200. The response keeps the
// `messages` field the client already reads, adding `hasMore` + `oldestCursor`
// for the load-more UI (additive, non-breaking).
// [R62-D3] the cursor is now a composite "<createdAtISO>|<messageId>" keyset —
// the notifications route's [W6/R51] fix mirrored here: createdAt alone is not
// unique (sequential inserts share milliseconds), so a bare createdAt order
// could skip or duplicate same-ms rows at page boundaries. Legacy cursor forms
// (bare ISO date, bare message id) still parse for older clients.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    // [R62-D7] GET parity with the mutating routes in this family (POST is
    // limited at 30/min): the history read carries a mark-read write plus a
    // take+1 fan-out, so it gets the same treatment. 120/min matches the
    // sibling GET budget.
    const rl = rateLimit(`conv-thread-get:${user.id}`, 120, 60_000);
    if (!rl.allowed)
      return fail(`Too many requests. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });
    const { id } = await params;
    const convo = await db.conversation.findUnique({
      where: { id },
      include: {
        userA: { select: HOST_SELECT },
        userB: { select: HOST_SELECT },
        experience: true,
      },
    });
    if (!convo) return fail("Conversation not found", 404);
    if (!ensureParticipant(convo, user.id)) return fail("Not allowed", 403);

    // [A4-M3/R64] block state for the banner/composer UI — additive envelope
    // fields, one cheap read each: my-side archive flag (from the row already
    // fetched) and whether I blocked the partner. The REVERSE direction
    // (partner blocked me) is deliberately NOT computed — it never ships, so
    // the wire cannot leak it (the send path enforces it server-side).
    const partnerId = convo.userAId === user.id ? convo.userBId : convo.userAId;
    const blockedByMe = !!(
      await db.blockedUser.findUnique({
        where: { blockerId_blockedId: { blockerId: user.id, blockedId: partnerId } },
        select: { id: true },
      })
    );

    // ---- cursor params (validated AFTER the participant gate so a non-member
    // cannot probe message ids of conversations they are not in) ----
    const sp = req.nextUrl.searchParams;
    const take = intParam(sp, "take", 100, 1, 200);
    const beforeRaw = sp.get("before");
    let before: { createdAt: Date; id: string | null } | null = null;
    if (beforeRaw) {
      const sep = beforeRaw.indexOf("|");
      if (sep > 0) {
        // [R62-D3] composite keyset cursor "<createdAtISO>|<messageId>" — the
        // exact form oldestCursor hands back. The id must belong to this
        // conversation (participant-gate parity with the legacy id cursor);
        // anything else is garbage → 422. The row's stored createdAt is the
        // authoritative half of the pair.
        const cursorId = beforeRaw.slice(sep + 1);
        const asDate = new Date(beforeRaw.slice(0, sep));
        if (Number.isNaN(asDate.getTime()) || !/^[A-Za-z0-9_-]{8,64}$/.test(cursorId))
          return fail("Invalid before cursor", 422);
        const cursorMsg = await db.message.findUnique({
          where: { id: cursorId },
          select: { conversationId: true, createdAt: true },
        });
        if (!cursorMsg || cursorMsg.conversationId !== id)
          return fail("Invalid before cursor", 422);
        before = { createdAt: cursorMsg.createdAt, id: cursorId };
      } else {
        const asDate = new Date(beforeRaw);
        if (!Number.isNaN(asDate.getTime())) {
          // legacy bare ISO-date cursor: strictly older than this instant
          before = { createdAt: asDate, id: null };
        } else if (/^[A-Za-z0-9_-]{8,64}$/.test(beforeRaw)) {
          // legacy bare message-id cursor → resolve to that message's createdAt
          // (must belong to this conversation; anything else is garbage → 422)
          const cursorMsg = await db.message.findUnique({
            where: { id: beforeRaw },
            select: { conversationId: true, createdAt: true },
          });
          if (!cursorMsg || cursorMsg.conversationId !== id)
            return fail("Invalid before cursor", 422);
          before = { createdAt: cursorMsg.createdAt, id: beforeRaw };
        } else {
          return fail("Invalid before cursor", 422);
        }
      }
    }

    // fetch take+1 newest-first so we can detect "more exist" without a second
    // query, then reverse into the client-facing ascending order
    const fetched = await db.message.findMany({
      where: {
        conversationId: id,
        // [R62-D3] strict keyset where — mirrors the orderBy pair below
        // exactly, so same-millisecond rows are neither skipped nor
        // duplicated across pages (notifications route pattern). The legacy
        // date-only cursor keeps the old createdAt-only predicate.
        ...(before
          ? before.id
            ? {
                OR: [
                  { createdAt: { lt: before.createdAt } },
                  { createdAt: before.createdAt, id: { lt: before.id } },
                ],
              }
            : { createdAt: { lt: before.createdAt } }
          : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: take + 1,
    });
    const hasMore = fetched.length > take;
    if (hasMore) fetched.pop();
    const messages = fetched.reverse(); // ascending

    // [A1-9] mark as read for this participant, but only up to the newest
    // message actually fetched — never past it (clears the unread badge while
    // keeping messages that arrive mid-request unread). History pages loaded
    // via `before` can only move the marker forward thanks to the guard below.
    const newest = messages.length > 0 ? messages[messages.length - 1] : null;
    const currentMarker = convo.userAId === user.id ? convo.lastReadAAt : convo.lastReadBAt;
    if (newest && (!currentMarker || newest.createdAt > currentMarker)) {
      await db.conversation.update({
        where: { id },
        data:
          convo.userAId === user.id
            ? { lastReadAAt: newest.createdAt }
            : { lastReadBAt: newest.createdAt },
      });
    }

    const partner = convo.userAId === user.id ? convo.userB : convo.userA;

    return ok({
      id: convo.id,
      partner: serializeHost(partner),
      experience: convo.experience
        ? {
            id: convo.experience.id,
            title: convo.experience.title,
            images: parseJsonArray(convo.experience.images),
          }
        : null,
      // [A4-15] the partner's read marker so the client can render "seen"
      partnerLastReadAt: (
        convo.userAId === user.id ? convo.lastReadBAt : convo.lastReadAAt
      )?.toISOString() ?? null,
      // [A4-M3/R64] additive envelope fields (optional-tolerant clients): my
      // archive state + my block state toward the partner. Never the reverse
      // direction (partner-blocked-me stays server-private).
      archived: (convo.userAId === user.id ? convo.archivedAAt : convo.archivedBAt) !== null,
      blockedByMe,
      messages: messages.map((m) => ({
        id: m.id,
        conversationId: m.conversationId,
        senderId: m.senderId,
        body: m.body,
        createdAt: m.createdAt.toISOString(),
      })),
      // [B2][R62-D3] pagination metadata for the load-more UI (additive fields):
      // the composite keyset cursor mirrors the orderBy pair (createdAt,id), so
      // same-ms rows stay gapless across pages
      hasMore,
      oldestCursor:
        messages.length > 0
          ? `${messages[0].createdAt.toISOString()}|${messages[0].id}`
          : null,
    });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- POST message (HTTP fallback — also persisted by chat service) ----------
const msgSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  clientId: z.string().max(64).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();

    // [A1-23/A3-2][A4-D12/R65] cap message spam on the HTTP fallback send
    // path: 10 sends per user per minute. Budgets are now SPLIT per path —
    // the socket path (mini-services/chat-service) keeps its own 30/min;
    // this HTTP fallback gets 10/min. Disclosed residual: a client
    // alternating both paths gets 40/min until cross-process shared state
    // exists (the Redis/Later register item). This was the R63-reverted
    // mitigation, now un-pinned by the [E-F2] test update (14 → 9 sends).
    const rl = rateLimit(`msg:${user.id}`, 10, 60_000);
    if (!rl.allowed)
      return fail(`Too many messages. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const { id } = await params;
    const { body, clientId } = msgSchema.parse(await req.json());

    const convo = await db.conversation.findUnique({ where: { id } });
    if (!convo) return fail("Conversation not found", 404);
    if (!ensureParticipant(convo, user.id)) return fail("Not allowed", 403);

    // [A4-M3/R64] block wall — same check the chat-service socket path performs
    // BEFORE persisting: either direction of block between sender and partner
    // stops the send. The message is shared with the socket path verbatim and
    // never says which side blocked (privacy: the blocked party must not learn
    // whether they were blocked or the partner blocked themselves off).
    const partnerId = convo.userAId === user.id ? convo.userBId : convo.userAId;
    const blockRow = await db.blockedUser.findFirst({
      where: {
        OR: [
          { blockerId: user.id, blockedId: partnerId },
          { blockerId: partnerId, blockedId: user.id },
        ],
      },
      select: { id: true },
    });
    if (blockRow) return fail("You can no longer message this user", 403);

    // client-side dedupe: the same clientId in this conversation returns the
    // existing message (200) instead of creating a duplicate
    if (clientId) {
      const dupe = await db.message.findUnique({ where: { clientId } });
      if (dupe && dupe.conversationId === id) {
        return ok({
          id: dupe.id,
          conversationId: dupe.conversationId,
          senderId: dupe.senderId,
          body: dupe.body,
          createdAt: dupe.createdAt.toISOString(),
        });
      }
    }

    let message;
    try {
      // [A2-8] persist atomically: message + lastMessageAt + recipient badge.
      // [B27][A1-5] Single-process in-memory coordination — move to a shared
      // store before horizontal scale-out (audit A1-5); SQLite's single-writer
      // lock is what serializes this read-modify-write today.
      message = await db.$transaction(async (tx) => {
        // [R64/RV-F4] in-tx re-run of the block wall — a BlockedUser row minted
        // between the pre-tx check and this write must not let the message +
        // recipient notification land (SQLite's single-writer lock makes this
        // read-then-write the atomic verdict; the pre-tx check stays as the
        // cheap early-out, mirroring the socket path's identical hardening)
        const racedBlock = await tx.blockedUser.findFirst({
          where: {
            OR: [
              { blockerId: user.id, blockedId: partnerId },
              { blockerId: partnerId, blockedId: user.id },
            ],
          },
          select: { id: true },
        });
        if (racedBlock) throw new BlockRacedSendError();
        const m = await tx.message.create({
          data: { conversationId: id, senderId: user.id, body, clientId: clientId ?? null },
        });
        // [A4-M3/R64] the same atomic statement now also clears the
        // RECIPIENT-side archive marker — a new incoming message unarchives
        // the thread for the recipient (the sender's own archive state is
        // untouched; per-side markers, same grain as lastReadAAt/BAt).
        await tx.conversation.update({
          where: { id },
          data: {
            lastMessageAt: new Date(),
            ...(partnerId === convo.userAId
              ? { archivedAAt: null }
              : { archivedBAt: null }),
          },
        });
        // notify recipient for the unread badge
        const recipientId = convo.userAId === user.id ? convo.userBId : convo.userAId;
        await tx.notification.create({
          data: {
            userId: recipientId,
            type: "MESSAGE",
            title: `New message from ${user.name}`,
            body: body.slice(0, 100),
            link: `/conversations/${id}`, // [A4-8]
          },
        });
        return m;
      });
    } catch (err) {
      // [R64/RV-F4] block raced the send inside the transaction — the same
      // 403 + message as the pre-tx wall (the tx rolled back: no message row,
      // no notification)
      if (err instanceof BlockRacedSendError)
        return fail("You can no longer message this user", 403);
      // lost a create race on the same clientId — return the winner
      if (
        clientId &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002" &&
        String(err.meta?.target ?? "").includes("clientId")
      ) {
        const winner = await db.message.findUnique({ where: { clientId } });
        if (winner && winner.conversationId === id) {
          return ok({
            id: winner.id,
            conversationId: winner.conversationId,
            senderId: winner.senderId,
            body: winner.body,
            createdAt: winner.createdAt.toISOString(),
          });
        }
        // [A1-9] winner belongs to a different conversation → explicit conflict
        if (winner)
          return fail("That message was already sent in another conversation", 409);
      }
      throw err;
    }

    return ok({
      id: message.id,
      conversationId: message.conversationId,
      senderId: message.senderId,
      body: message.body,
      createdAt: message.createdAt.toISOString(),
    }, 201);
  } catch (e) {
    return handleError(e);
  }
}
