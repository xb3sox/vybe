"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  fetchMessages,
  messagesKeys,
  MessagesRequestError,
  postMessage,
  postRead,
} from "./client";
import { useVisibleInterval } from "./use-visible-interval";

import type { MessagesPage } from "./server";

export type ThreadMessage = MessagesPage["items"][number];

/** A message of mine that the server has not confirmed yet (sending) or refused (failed). */
export interface PendingMessage {
  readonly clientId: string;
  readonly body: string;
  readonly createdAt: string;
  readonly status: "sending" | "failed";
  /** Translated reason from the server, when it gave one. */
  readonly error?: string;
}

/** How often the open conversation asks for news. */
export const THREAD_POLL_MS = 3_000;

const newClientId = () => `c-${crypto.randomUUID()}`;

const order = (a: ThreadMessage, b: ThreadMessage) =>
  a.createdAt === b.createdAt
    ? a.id.localeCompare(b.id)
    : a.createdAt.localeCompare(b.createdAt);

/** Merges what is new by id (a send and a poll can both return it), keeping time order. */
const append = (list: ThreadMessage[], incoming: ThreadMessage[]) => {
  const known = new Set(list.map((m) => m.id));
  const fresh = incoming.filter((m) => !known.has(m.id));
  return fresh.length > 0 ? [...list, ...fresh].sort(order) : list;
};

const prepend = (list: ThreadMessage[], incoming: ThreadMessage[]) => {
  const known = new Set(list.map((m) => m.id));
  const fresh = incoming.filter((m) => !known.has(m.id));
  return fresh.length > 0 ? [...fresh, ...list] : list;
};

/**
 * State of one open conversation: the messages, optimistic sends, polling and read marking.
 *  - polls `since=<last message id>` every 3 s while the tab is visible (nothing when hidden);
 *  - a send appears at once as "sending"; on failure it stays with a retry that reuses the same
 *    `clientId`, so the server can never store it twice;
 *  - marks the thread read whenever the newest message is from the other person and the tab is
 *    visible, then refreshes the unread badge and the thread list.
 */
export const useThread = ({
  threadId,
  initial,
  me,
  fallbackError,
}: {
  threadId: string;
  initial: MessagesPage;
  me: string;
  fallbackError: string;
}) => {
  const queryClient = useQueryClient();
  const [items, setItems] = useState<ThreadMessage[]>(initial.items);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [hasMore, setHasMore] = useState(initial.hasMore);
  const [canSend, setCanSend] = useState(initial.canSend);
  const [blockedByMe, setBlockedByMe] = useState(initial.blockedByMe);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [incoming, setIncoming] = useState(0);

  /* The polling cursor: the newest message the server has returned to a poll (or the first page).
     A send acknowledgement never moves it, or a message that landed before my own would be skipped. */
  const cursorRef = useRef(initial.items.at(-1)?.id ?? null);
  const itemsRef = useRef(items);
  const loadingRef = useRef(false);
  useEffect(() => {
    itemsRef.current = items;
  });
  const markedRef = useRef<string | null>(null);
  const markingRef = useRef(false);

  const refreshBadges = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: messagesKeys.unread });
    void queryClient.invalidateQueries({ queryKey: messagesKeys.threads });
  }, [queryClient]);

  /** Takes what the server returned: new messages, my own confirmed sends, and the state. */
  const apply = useCallback(
    (page: MessagesPage, { announce }: { announce: boolean }) => {
      setCanSend(page.canSend);
      setBlockedByMe(page.blockedByMe);
      if (page.items.length === 0) return;

      const known = new Set(itemsRef.current.map((m) => m.id));
      const fresh = page.items.filter((m) => !known.has(m.id));
      if (fresh.length === 0) return;

      const confirmed = new Set(
        fresh.flatMap((m) => (m.clientId ? [m.clientId] : [])),
      );
      setItems((list) => append(list, page.items));
      setPending((list) => list.filter((p) => !confirmed.has(p.clientId)));
      if (announce) {
        const others = fresh.filter((m) => m.senderId !== me).length;
        if (others > 0) setIncoming((n) => n + others);
      }
    },
    [me],
  );

  const poll = useCallback(async () => {
    const since = cursorRef.current;
    const page = await fetchMessages(threadId, since ? { since } : {});
    const newest = page.items.at(-1);
    if (newest) cursorRef.current = newest.id;
    apply(page, { announce: true });
  }, [threadId, apply]);

  useVisibleInterval(poll, THREAD_POLL_MS);

  const loadOlder = async () => {
    const first = itemsRef.current[0];
    if (!first || loadingRef.current) return;

    loadingRef.current = true;
    setLoadingOlder(true);
    try {
      const page = await fetchMessages(threadId, { before: first.id });
      setItems((list) => prepend(list, page.items));
      setHasMore(page.hasMore);
    } finally {
      loadingRef.current = false;
      setLoadingOlder(false);
    }
  };

  const deliver = useCallback(
    async (clientId: string, body: string) => {
      try {
        const { message } = await postMessage(threadId, { body, clientId });
        setItems((list) => append(list, [message]));
        setPending((list) => list.filter((p) => p.clientId !== clientId));
        void queryClient.invalidateQueries({ queryKey: messagesKeys.threads });
      } catch (error) {
        const status = error instanceof MessagesRequestError ? error.status : 0;
        const text =
          error instanceof MessagesRequestError && error.message
            ? error.message
            : fallbackError;
        setPending((list) =>
          list.map((p) =>
            p.clientId === clientId
              ? { ...p, status: "failed", error: text }
              : p,
          ),
        );
        /* A refusal because of a block or a suspension also changes what the composer shows. */
        if (status === 403) void poll().catch(() => undefined);
      }
    },
    [threadId, queryClient, fallbackError, poll],
  );

  const send = useCallback(
    (body: string) => {
      const clientId = newClientId();
      setPending((list) => [
        ...list,
        {
          clientId,
          body,
          createdAt: new Date().toISOString(),
          status: "sending",
        },
      ]);
      return deliver(clientId, body);
    },
    [deliver],
  );

  const retry = useCallback(
    (clientId: string) => {
      const target = pending.find((p) => p.clientId === clientId);
      if (!target) return Promise.resolve();

      setPending((list) =>
        list.map((p) =>
          p.clientId === clientId
            ? { ...p, status: "sending", error: undefined }
            : p,
        ),
      );
      return deliver(clientId, target.body);
    },
    [pending, deliver],
  );

  const discard = useCallback((clientId: string) => {
    setPending((list) => list.filter((p) => p.clientId !== clientId));
  }, []);

  /* Mark read: the newest message is theirs, I can see it, and I have not marked it yet. */
  const newestFromThem = items.findLast((m) => m.senderId !== me)?.id ?? null;
  const markRead = useCallback(async () => {
    if (
      !newestFromThem ||
      markedRef.current === newestFromThem ||
      markingRef.current ||
      document.visibilityState !== "visible"
    ) {
      return;
    }

    markingRef.current = true;
    try {
      await postRead(threadId, newestFromThem);
      markedRef.current = newestFromThem;
      refreshBadges();
    } catch {
      /* The next poll or focus retries it. */
    } finally {
      markingRef.current = false;
    }
  }, [newestFromThem, threadId, refreshBadges]);

  useEffect(() => {
    void markRead();
    document.addEventListener("visibilitychange", markRead);
    return () => document.removeEventListener("visibilitychange", markRead);
  }, [markRead]);

  return {
    items,
    pending,
    hasMore,
    canSend,
    blockedByMe,
    loadingOlder,
    /** Counts messages that arrived from the other person after the page opened. */
    incoming,
    loadOlder,
    send,
    retry,
    discard,
    refresh: poll,
  };
};
