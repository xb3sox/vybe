"use client";

import { useQuery } from "@tanstack/react-query";

import { authClient } from "~/lib/auth/client";

import { fetchUnread, messagesKeys } from "./client";

/** How often the badge refreshes while the tab is visible. */
export const UNREAD_POLL_MS = 15_000;

/**
 * Number of conversations with something new for me, for the header and tab-bar badge.
 * React Query pauses the interval in hidden tabs and refetches on focus, so a closed laptop
 * costs nothing. Signed-out visitors never call the API.
 */
export const useUnreadThreads = () => {
  const { data: session } = authClient.useSession();
  const signedIn = !!session?.user.id;

  const { data } = useQuery({
    queryKey: [...messagesKeys.unread, session?.user.id ?? ""],
    queryFn: fetchUnread,
    enabled: signedIn,
    staleTime: 5_000,
    refetchInterval: UNREAD_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
  });

  return signedIn ? (data?.threads ?? 0) : 0;
};
