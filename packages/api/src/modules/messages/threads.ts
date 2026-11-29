import { and, desc, eq, exists, or, sql } from "@workspace/db";
import {
  blockedUser,
  booking,
  conversation,
  experience,
  message,
  notification,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  BookingStatus,
  ExperienceStatus,
  NotificationType,
} from "@workspace/shared/constants";

import {
  blockStateBetween,
  canWriteTo,
  ghost,
  isReachable,
  loadPeople,
  otherOf,
  participantThread,
} from "./access";
import { contextFor, loadContext } from "./context";
import { messageError } from "./errors";
import { PREVIEW_MAX, THREADS_PAGE } from "./schema";

import type { StartThreadInput } from "./schema";

/** Booking states in which a host may open a conversation: the guest really booked. */
const HOST_MAY_WRITE = new Set<BookingStatus>([
  BookingStatus.CONFIRMED,
  BookingStatus.COMPLETED,
  BookingStatus.CANCELLED,
]);

const sortPair = (a: string, b: string): [string, string] =>
  a < b ? [a, b] : [b, a];

const pairWhere = (a: string, b: string, experienceId: string) => {
  const [userAId, userBId] = sortPair(a, b);
  return and(
    eq(conversation.userAId, userAId),
    eq(conversation.userBId, userBId),
    eq(conversation.experienceId, experienceId),
  );
};

/**
 * Start (or get) the thread between a guest and a host about one listing.
 *  - `experienceId`: a guest writes to the listing's host (the host cannot cold-message
 *    their own guests this way, there is no booking to point at);
 *  - `bookingId`: either side of a real booking writes to the other.
 * One thread per pair + listing: the unique index decides parallel starts, losers read the winner.
 */
export const startThread = async (me: string, input: StartThreadInput) => {
  let partnerId: string;
  let experienceId: string;

  if (input.bookingId) {
    const [row] = await db
      .select({
        guestId: booking.guestId,
        hostId: booking.hostId,
        experienceId: booking.experienceId,
        status: booking.status,
      })
      .from(booking)
      .where(eq(booking.id, input.bookingId));

    if (!row || (row.guestId !== me && row.hostId !== me)) {
      throw messageError("notFound");
    }
    if (row.hostId === me && !HOST_MAY_WRITE.has(row.status)) {
      throw messageError("notAllowed");
    }
    partnerId = row.guestId === me ? row.hostId : row.guestId;
    experienceId = row.experienceId;
  } else {
    const [row] = await db
      .select({
        id: experience.id,
        hostId: experience.hostId,
        status: experience.status,
        suspendedByAdmin: experience.suspendedByAdmin,
      })
      .from(experience)
      .where(eq(experience.id, input.experienceId ?? ""));

    if (!row) throw messageError("notFound");
    if (row.hostId === me) throw messageError("ownListing");
    partnerId = row.hostId;
    experienceId = row.id;

    /* A listing that is not public cannot start new conversations (old ones stay reachable). */
    const visible =
      row.status === ExperienceStatus.APPROVED && !row.suspendedByAdmin;
    if (!visible) {
      const [known] = await db
        .select({ id: conversation.id })
        .from(conversation)
        .where(pairWhere(me, partnerId, experienceId));
      if (!known) throw messageError("notFound");
    }
  }

  const [blocks, reachable] = await Promise.all([
    blockStateBetween(me, partnerId),
    isReachable(partnerId),
  ]);
  if (blocks.byMe || blocks.byThem || !reachable) {
    throw messageError("unavailable");
  }

  const [userAId, userBId] = sortPair(me, partnerId);
  const [created] = await db
    .insert(conversation)
    .values({ userAId, userBId, experienceId })
    .onConflictDoNothing()
    .returning({ id: conversation.id });
  if (created) return { id: created.id, created: true };

  const [existing] = await db
    .select({ id: conversation.id })
    .from(conversation)
    .where(pairWhere(me, partnerId, experienceId));
  if (!existing) throw messageError("notFound");

  return { id: existing.id, created: false };
};

/**
 * SQL: messages from the other side that `me` has not read in this thread.
 * Column names are written out: inside a one-table select Drizzle leaves them unqualified,
 * and the inner `message` would then shadow the thread's `id`.
 */
const unreadOf = (me: string) =>
  sql<number>`(
    select count(*)::int from ${message} m
    where m.conversation_id = conversation.id
      and m.sender_id <> ${me}
      and m.created_at > coalesce(
        case when conversation.user_a_id = ${me}
          then conversation.last_read_a_at else conversation.last_read_b_at end,
        '-infinity'::timestamptz)
  )`;

const preview = (body: string) =>
  body.length > PREVIEW_MAX ? `${body.slice(0, PREVIEW_MAX - 1)}…` : body;

/** My threads, newest activity first, one page at a time. A thread with no message yet stays out. */
export const listThreads = async (me: string, before?: string) => {
  const mine = or(eq(conversation.userAId, me), eq(conversation.userBId, me));
  const found = await db
    .select({
      id: conversation.id,
      userAId: conversation.userAId,
      userBId: conversation.userBId,
      experienceId: conversation.experienceId,
      lastMessageAt: conversation.lastMessageAt,
      unread: unreadOf(me),
    })
    .from(conversation)
    .where(
      and(
        mine,
        exists(
          db
            .select({ one: sql`1` })
            .from(message)
            .where(eq(message.conversationId, conversation.id)),
        ),
        before
          ? sql`(conversation.last_message_at, conversation.id) < (
              select c.last_message_at, c.id from ${conversation} c
              where c.id = ${before} and (c.user_a_id = ${me} or c.user_b_id = ${me}))`
          : undefined,
      ),
    )
    .orderBy(desc(conversation.lastMessageAt), desc(conversation.id))
    .limit(THREADS_PAGE + 1);

  const hasMore = found.length > THREADS_PAGE;
  const rows = found.slice(0, THREADS_PAGE);
  if (rows.length === 0) return { items: [], hasMore: false };

  const [people, context, last, blocked] = await Promise.all([
    loadPeople(rows.map((row) => otherOf(row, me))),
    loadContext(rows),
    /* One latest row per thread, each an indexed ORDER BY … LIMIT 1 on (conversation_id, created_at). */
    db.execute<{
      conversation_id: string;
      id: string;
      sender_id: string;
      body: string;
      created_at: Date;
    }>(sql`
      select l.conversation_id, l.id, l.sender_id, l.body, l.created_at
      from (values ${sql.join(
        rows.map((row) => sql`(${row.id}::text)`),
        sql`, `,
      )}) as t(id)
      cross join lateral (
        select m.conversation_id, m.id, m.sender_id, m.body, m.created_at
        from ${message} m
        where m.conversation_id = t.id
        order by m.created_at desc, m.id desc
        limit 1
      ) l`),
    db
      .select({ id: blockedUser.blockedId })
      .from(blockedUser)
      .where(eq(blockedUser.blockerId, me)),
  ]);
  const lastOf = new Map(last.map((item) => [item.conversation_id, item]));
  const blockedIds = new Set(blocked.map((item) => item.id));

  return {
    hasMore,
    items: rows.map((row) => {
      const otherId = otherOf(row, me);
      const latest = lastOf.get(row.id);

      return {
        id: row.id,
        other: people.get(otherId) ?? ghost(otherId),
        ...contextFor(row, context, me),
        lastMessage: latest
          ? {
              id: latest.id,
              fromMe: latest.sender_id === me,
              preview: preview(latest.body),
              createdAt: new Date(latest.created_at).toISOString(),
            }
          : null,
        lastMessageAt: row.lastMessageAt.toISOString(),
        unread: row.unread,
        blockedByMe: blockedIds.has(otherId),
      };
    }),
  };
};

/** One thread I take part in: who and what it is about, and whether I can write right now. */
export const getThread = async (me: string, id: string) => {
  const row = await participantThread(me, id);
  const otherId = otherOf(row, me);
  const [people, context, access] = await Promise.all([
    loadPeople([otherId]),
    loadContext([row]),
    canWriteTo(me, otherId),
  ]);

  return {
    id: row.id,
    other: people.get(otherId) ?? ghost(otherId),
    ...contextFor(row, context, me),
    canSend: access.canSend,
    blockedByMe: access.blockedByMe,
  };
};

/** Threads with something new for me: the number on the header and tab-bar badge. */
export const unreadCount = async (me: string) => {
  const [row] = await db.execute<{ threads: number }>(sql`
    select count(*)::int as threads from ${conversation} c
    where (c.user_a_id = ${me} or c.user_b_id = ${me})
      and exists (
        select 1 from ${message} m
        where m.conversation_id = c.id
          and m.sender_id <> ${me}
          and m.created_at > coalesce(
            case when c.user_a_id = ${me} then c.last_read_a_at else c.last_read_b_at end,
            '-infinity'::timestamptz))
  `);

  return { threads: row?.threads ?? 0 };
};

/**
 * Marks the thread read up to one message the reader has on screen: the position only moves
 * forward, only to that message (so something that arrived after it stays unread), and the
 * collapsed "new message" notification is cleared only when nothing unread is left.
 */
export const markRead = async (me: string, id: string, upTo: string) => {
  const thread = await participantThread(me, id);
  const mine = thread.userAId === me;
  const column = mine ? conversation.lastReadAAt : conversation.lastReadBAt;

  const [target] = await db
    .select({ createdAt: message.createdAt })
    .from(message)
    .where(and(eq(message.id, upTo), eq(message.conversationId, id)));
  if (!target) throw messageError("notFound");

  /* Taken from the row itself (full precision), never from a JS date. */
  const at = sql`(select m.created_at from ${message} m where m.id = ${upTo})`;
  const next = sql`greatest(coalesce(${column}, '-infinity'::timestamptz), ${at})`;

  await db.transaction(async (tx) => {
    await tx
      .update(conversation)
      .set(mine ? { lastReadAAt: next } : { lastReadBAt: next })
      .where(eq(conversation.id, id));

    const [left] = await tx
      .select({ value: sql<number>`count(*)::int` })
      .from(message)
      .where(
        and(
          eq(message.conversationId, id),
          sql`${message.senderId} <> ${me}`,
          sql`${message.createdAt} > (select case when c.user_a_id = ${me}
            then c.last_read_a_at else c.last_read_b_at end
            from ${conversation} c where c.id = ${id})`,
        ),
      );
    if ((left?.value ?? 0) > 0) return;

    await tx
      .update(notification)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(notification.userId, me),
          eq(notification.type, NotificationType.MESSAGE),
          sql`${notification.readAt} is null`,
          sql`${notification.data}->>'conversationId' = ${id}`,
        ),
      );
  });

  return { ok: true as const };
};
