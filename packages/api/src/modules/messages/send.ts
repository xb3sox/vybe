import { and, asc, count, desc, eq, sql } from "@workspace/db";
import {
  conversation,
  experience,
  message,
  notification,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { NotificationType } from "@workspace/shared/constants";

import { notify } from "../notifications/notify";
import {
  canWriteTo,
  loadPeople,
  lockPair,
  otherOf,
  participantThread,
} from "./access";
import { messageError } from "./errors";
import { MESSAGES_PAGE, MESSAGES_PER_MINUTE } from "./schema";

import type { Tx } from "./access";
import type { ListMessagesQuery, SendMessageInput } from "./schema";

type MessageRow = typeof message.$inferSelect;

/** What the client sees of a message. `clientId` only comes back to its own sender. */
const toDto = (row: MessageRow, me: string) => ({
  id: row.id,
  senderId: row.senderId,
  body: row.body,
  createdAt: row.createdAt.toISOString(),
  clientId: row.senderId === me ? row.clientId : null,
});

export type MessageDto = ReturnType<typeof toDto>;

/**
 * Collapses "new message" notifications per thread while unread: the first message inserts a
 * row, later ones bump its count and time instead of adding rows. Same shape the notifications
 * feature writes (`type` + facts in `data`, copy rendered by the client per language).
 */
const notifyNewMessage = async (
  tx: Tx,
  input: {
    recipientId: string;
    conversationId: string;
    senderId: string;
    senderName: string;
    titleAr: string | null;
    titleEn: string | null;
  },
) => {
  /* Only an unread row may be bumped: if the reader cleared it meanwhile, a fresh one is made. */
  const [open] = await tx
    .select({ id: notification.id, data: notification.data })
    .from(notification)
    .where(
      and(
        eq(notification.userId, input.recipientId),
        eq(notification.type, NotificationType.MESSAGE),
        sql`${notification.readAt} is null`,
        sql`${notification.data}->>'conversationId' = ${input.conversationId}`,
      ),
    )
    .limit(1)
    .for("update");

  if (open) {
    const seen = typeof open.data.count === "number" ? open.data.count : 1;
    const bumped = await tx
      .update(notification)
      .set({
        data: { ...open.data, count: seen + 1, senderName: input.senderName },
        createdAt: new Date(),
      })
      .where(
        and(eq(notification.id, open.id), sql`${notification.readAt} is null`),
      )
      .returning({ id: notification.id });
    if (bumped.length > 0) return;
  }

  await notify(tx, {
    userId: input.recipientId,
    type: NotificationType.MESSAGE,
    data: {
      event: "message.new",
      conversationId: input.conversationId,
      senderId: input.senderId,
      senderName: input.senderName,
      titleAr: input.titleAr,
      titleEn: input.titleEn,
      count: 1,
    },
    link: `/messages/${input.conversationId}`,
  });
};

/**
 * Sends one plain-text message.
 *  - participants only (404 otherwise), and the other side must be reachable and not blocked;
 *  - the thread row is locked, so sends in one thread are strictly ordered;
 *  - `clientId` makes a retry return the first message instead of adding a second one;
 *  - at most `MESSAGES_PER_MINUTE` per sender in any rolling minute, counted here in the
 *    database under a per-sender lock, so parallel requests cannot slip past it.
 * The body is stored exactly as typed (after trimming): it is text, never markup.
 */
export const sendMessage = ({
  me,
  threadId,
  input,
}: {
  me: string;
  threadId: string;
  input: SendMessageInput;
}) =>
  db.transaction(async (tx) => {
    const thread = await participantThread(me, threadId, { lock: true, tx });

    /* One sender at a time: the duplicate-key lookup and the rate count are both under it. */
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`message:${me}`}))`,
    );

    /* A retry of the same send: answer with the first one, whatever happened since. */
    const [again] = await tx
      .select()
      .from(message)
      .where(
        and(eq(message.senderId, me), eq(message.clientId, input.clientId)),
      );
    if (again) {
      if (again.conversationId !== threadId || again.body !== input.body) {
        throw messageError("clientIdReused");
      }
      return { message: toDto(again, me), duplicate: true };
    }

    /* The pair lock is shared with block/unblock: a block that finished before this point is
       seen here, and one that starts later waits for this send to commit. */
    const otherId = otherOf(thread, me);
    await lockPair(tx, me, otherId);
    const access = await canWriteTo(me, otherId, tx);
    if (!access.canSend) throw messageError("unavailable");

    const [recent] = await tx
      .select({ value: count() })
      .from(message)
      .where(
        and(
          eq(message.senderId, me),
          sql`${message.createdAt} >= clock_timestamp() - interval '1 minute'`,
        ),
      );
    if ((recent?.value ?? 0) >= MESSAGES_PER_MINUTE) {
      throw messageError("rateLimited");
    }

    /* The database clock, taken after the lock: createdAt order is the thread's true order. */
    const [row] = await tx
      .insert(message)
      .values({
        conversationId: threadId,
        senderId: me,
        body: input.body,
        clientId: input.clientId,
        createdAt: sql`clock_timestamp()`,
      })
      .returning();
    if (!row) throw messageError("notFound");

    await tx
      .update(conversation)
      .set({ lastMessageAt: row.createdAt })
      .where(eq(conversation.id, threadId));

    const [listing] = await tx
      .select({ titleAr: experience.titleAr, titleEn: experience.titleEn })
      .from(experience)
      .where(eq(experience.id, thread.experienceId ?? ""));

    await notifyNewMessage(tx, {
      recipientId: otherId,
      conversationId: threadId,
      senderId: me,
      senderName: (await loadPeople([me], tx)).get(me)?.name ?? "",
      titleAr: listing?.titleAr ?? null,
      titleEn: listing?.titleEn ?? null,
    });

    return { message: toDto(row, me), duplicate: false };
  });

/**
 * A page of messages, always oldest → newest.
 *  - no cursor: the newest page;
 *  - `before=<id>`: the page of older messages above that one (scroll up);
 *  - `since=<id>`: everything newer than that message (polling).
 * Cursors are message ids compared in SQL on (created_at, id), never JS dates, so microsecond
 * ties and clock rounding cannot skip or repeat a message.
 */
export const listMessages = async (
  me: string,
  threadId: string,
  query: ListMessagesQuery,
) => {
  const thread = await participantThread(me, threadId);
  const limit = query.limit ?? MESSAGES_PAGE;
  const position = (id: string) =>
    sql`(select m.created_at, m.id from ${message} m where m.id = ${id} and m.conversation_id = ${threadId})`;
  const key = sql`(${message.createdAt}, ${message.id})`;
  const inThread = eq(message.conversationId, threadId);

  let rows: MessageRow[];
  let hasMore = false;

  if (query.since) {
    rows = await db
      .select()
      .from(message)
      .where(and(inThread, sql`${key} > ${position(query.since)}`))
      .orderBy(asc(message.createdAt), asc(message.id))
      .limit(200);
  } else {
    const found = await db
      .select()
      .from(message)
      .where(
        query.before
          ? and(inThread, sql`${key} < ${position(query.before)}`)
          : inThread,
      )
      .orderBy(desc(message.createdAt), desc(message.id))
      .limit(limit + 1);
    hasMore = found.length > limit;
    rows = found.slice(0, limit).reverse();
  }

  const access = await canWriteTo(me, otherOf(thread, me));

  return {
    items: rows.map((row) => toDto(row, me)),
    hasMore,
    canSend: access.canSend,
    blockedByMe: access.blockedByMe,
  };
};
