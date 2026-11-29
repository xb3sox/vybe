import * as z from "zod";

import type { NotificationType } from "@workspace/shared/constants";

export const NOTIFICATIONS_PAGE_SIZE = 20;

export const notificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(NOTIFICATIONS_PAGE_SIZE),
  unread: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

export const notificationIdSchema = z.object({
  id: z.string().min(1).max(64),
});

export interface NotificationDto {
  id: string;
  type: NotificationType;
  /** Facts only (`event`, titles, amounts): the client renders the words per language. */
  data: Record<string, unknown>;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationPageDto {
  items: NotificationDto[];
  page: number;
  pageSize: number;
  total: number;
  unreadCount: number;
}
