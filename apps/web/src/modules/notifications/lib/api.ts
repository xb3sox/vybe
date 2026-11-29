import { mutationOptions, queryOptions } from "@tanstack/react-query";

import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/client";

const KEY = "notifications";

export const BELL_PAGE_SIZE = 8;
/** Refetch cadence while the tab is visible; also refetched on focus. No websockets. */
const POLL_MS = 60_000;

export const notificationKeys = {
  all: [KEY] as const,
  unread: [KEY, "unread"] as const,
  recent: [KEY, "recent"] as const,
};

export const unreadCountQuery = queryOptions({
  queryKey: notificationKeys.unread,
  queryFn: () => handle(api.notifications["unread-count"].$get)(),
  refetchInterval: POLL_MS,
  refetchOnWindowFocus: true,
  staleTime: 20_000,
});

export const recentQuery = queryOptions({
  queryKey: notificationKeys.recent,
  queryFn: () =>
    handle(api.notifications.$get)({
      query: { page: "1", pageSize: String(BELL_PAGE_SIZE) },
    }),
  staleTime: 10_000,
});

export const notificationMutations = {
  markRead: mutationOptions({
    mutationKey: [KEY, "read"],
    mutationFn: (id: string) =>
      handle(api.notifications[":id"].read.$post)({ param: { id } }),
  }),
  markAllRead: mutationOptions({
    mutationKey: [KEY, "read-all"],
    mutationFn: () => handle(api.notifications["read-all"].$post)(),
  }),
};
