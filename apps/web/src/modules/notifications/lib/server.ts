import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/server";

export const NOTIFICATIONS_PAGE_SIZE = 20;

export const getNotifications = (page: number, unread: boolean) =>
  handle(api.notifications.$get)({
    query: {
      page: String(page),
      pageSize: String(NOTIFICATIONS_PAGE_SIZE),
      unread: unread ? "true" : "false",
    },
  });

export type NotificationsData = Awaited<ReturnType<typeof getNotifications>>;
