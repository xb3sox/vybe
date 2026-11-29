import { and, count, desc, eq, isNull, sql } from "@workspace/db";
import { notification } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import type { NotificationDto, NotificationPageDto } from "./schema";

const toDto = (row: typeof notification.$inferSelect): NotificationDto => ({
  id: row.id,
  type: row.type,
  data: row.data,
  link: row.link,
  isRead: row.readAt !== null,
  createdAt: row.createdAt.toISOString(),
});

export const countUnread = async (userId: string) => {
  const [row] = await db
    .select({ value: count() })
    .from(notification)
    .where(and(eq(notification.userId, userId), isNull(notification.readAt)));

  return row?.value ?? 0;
};

/** The caller's own notifications, newest first. Nobody else's row is ever selectable. */
export const listNotifications = async (
  userId: string,
  {
    page,
    pageSize,
    unread,
  }: { page: number; pageSize: number; unread: boolean },
): Promise<NotificationPageDto> => {
  const where = and(
    eq(notification.userId, userId),
    unread ? isNull(notification.readAt) : undefined,
  );

  const [rows, totals, unreadCount] = await Promise.all([
    db
      .select()
      .from(notification)
      .where(where)
      .orderBy(desc(notification.createdAt), desc(notification.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ value: count() }).from(notification).where(where),
    countUnread(userId),
  ]);

  return {
    items: rows.map(toDto),
    page,
    pageSize,
    total: totals[0]?.value ?? 0,
    unreadCount,
  };
};

/** Marks one of the caller's notifications read (idempotent). Someone else's id is a 404. */
export const markRead = async (userId: string, id: string) => {
  const [row] = await db
    .update(notification)
    .set({ readAt: sql`coalesce(${notification.readAt}, now())` })
    .where(and(eq(notification.id, id), eq(notification.userId, userId)))
    .returning({ id: notification.id });

  if (!row) {
    throw new HttpException(HttpStatusCode.NOT_FOUND, {
      code: "error.notFound",
    });
  }

  return { id: row.id, unreadCount: await countUnread(userId) };
};

export const markAllRead = async (userId: string) => {
  const rows = await db
    .update(notification)
    .set({ readAt: sql`now()` })
    .where(and(eq(notification.userId, userId), isNull(notification.readAt)))
    .returning({ id: notification.id });

  return { updated: rows.length, unreadCount: 0 };
};
