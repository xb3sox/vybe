"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  Fragment,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { formatDate, useTranslation } from "@workspace/i18n";
import { DEFAULT_TIMEZONE } from "@workspace/shared/constants";
import { cn } from "@workspace/ui";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import { Spinner } from "@workspace/ui-web/spinner";
import { toast } from "@workspace/ui-web/toast";

import { Composer } from "./composer";
import { messagesKeys, unblockUser } from "./lib/client";
import { dayKey, dayKind } from "./lib/days";
import { useThread } from "./lib/use-thread";
import { MessageBubble, PendingBubble } from "./message-bubble";
import { ReportDialog } from "./report-dialog";
import { ThreadHeader } from "./thread-header";

import type { MessagesPage, ThreadData } from "./lib/server";

/** Distance from the bottom (px) within which the view keeps following new messages. */
const FOLLOW_PX = 120;

/**
 * An open conversation: header, the messages (oldest at the top, newest at the bottom), and the
 * composer. New messages arrive by polling; the view follows them only while the reader is
 * already at the bottom, and offers a jump button otherwise.
 */
export const ThreadView = ({
  thread,
  initial,
  me,
}: {
  thread: ThreadData;
  initial: MessagesPage;
  me: string;
}) => {
  const { t, i18n } = useTranslation("messages");
  const queryClient = useQueryClient();
  const locale = i18n.language;
  const otherName = thread.other.name || t("inbox.anonymous");
  const timeZone = thread.listing?.timezone ?? DEFAULT_TIMEZONE;

  const state = useThread({
    threadId: thread.id,
    initial,
    me,
    fallbackError: t("error.sendFailed"),
  });
  const { items, pending, hasMore, canSend, blockedByMe, loadingOlder } = state;

  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const shown = useRef({ lastId: "", pending: 0 });
  const [atBottom, setAtBottom] = useState(true);
  const [seen, setSeen] = useState(0);
  const [reporting, setReporting] = useState<string | null>(null);

  /* New messages from the other person that arrived while I was reading higher up. */
  const { incoming } = state;
  const unseen = atBottom ? 0 : Math.max(0, incoming - seen);
  /* Screen readers hear one short line per batch of incoming messages. */
  const announcement =
    incoming === 0
      ? ""
      : `${t("thread.newMessage", { name: otherName })}${incoming % 2 ? "" : "​"}`;

  const toBottom = useCallback((smooth = false) => {
    scroller.current?.scrollTo({
      top: scroller.current.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
  }, []);

  /* After every render: hold still when older messages were added above, stay at the bottom
     when something new arrived and the reader is there. */
  const lastId = items.at(-1)?.id ?? "";
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;

    if (anchor.current) {
      el.scrollTop =
        el.scrollHeight - anchor.current.height + anchor.current.top;
      anchor.current = null;
      return;
    }

    const changed =
      shown.current.lastId !== lastId ||
      shown.current.pending !== pending.length;
    shown.current = { lastId, pending: pending.length };
    if (changed && following.current) toBottom();
  });

  const loadOlder = async () => {
    const el = scroller.current;
    if (el) anchor.current = { height: el.scrollHeight, top: el.scrollTop };
    try {
      await state.loadOlder();
    } catch {
      anchor.current = null;
      toast.add({ type: "error", title: t("thread.loadFailed") });
    }
  };

  const handleScroll = () => {
    const el = scroller.current;
    if (!el) return;

    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = gap < FOLLOW_PX;
    following.current = near;
    if (near !== atBottom) {
      setAtBottom(near);
      /* Count only what arrives from now on, while the reader is away from the bottom. */
      if (!near) setSeen(incoming);
    }
    if (el.scrollTop < 80 && hasMore && !loadingOlder) void loadOlder();
  };

  const handleUnblock = async () => {
    try {
      await unblockUser(thread.other.id);
      toast.add({
        type: "success",
        title: t("block.undone", { name: otherName }),
      });
      void queryClient.invalidateQueries({ queryKey: messagesKeys.threads });
      await state.refresh();
    } catch (error) {
      toast.add({
        type: "error",
        title: error instanceof Error ? error.message : t("error.unavailable"),
      });
    }
  };

  const today = (value: string) => dayKind(value, timeZone);
  const label = (value: string) => {
    const kind = today(value);
    return kind === "today"
      ? t("thread.today")
      : kind === "yesterday"
        ? t("thread.yesterday")
        : formatDate(value, { locale, timeZone, dateStyle: "full" });
  };

  const rows = [
    ...items.map((message) => ({ message, pending: null })),
    ...pending.map((message) => ({ message: null, pending: message })),
  ];
  let previousDay = "";

  return (
    <>
      <ThreadHeader
        thread={thread}
        blockedByMe={blockedByMe}
        onUnblock={() => void handleUnblock()}
        onBlocked={() => void state.refresh()}
      />

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroller}
          onScroll={handleScroll}
          role="region"
          aria-label={t("thread.messagesLabel", { name: otherName })}
          className="focus-visible:ring-ring flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-4 outline-none focus-visible:ring-2 focus-visible:ring-inset md:px-5"
        >
          {hasMore && (
            <Button
              variant="ghost"
              size="sm"
              disabled={loadingOlder}
              onClick={() => void loadOlder()}
              className="mb-3 min-h-11 self-center"
            >
              {loadingOlder ? (
                <>
                  <Spinner className="size-4" />
                  {t("thread.loadingOlder")}
                </>
              ) : (
                t("thread.older")
              )}
            </Button>
          )}

          {rows.length === 0 && (
            <p className="type-body text-muted-foreground m-auto text-center">
              {t("thread.empty", { name: otherName })}
            </p>
          )}

          <ol className="mt-auto flex flex-col gap-2">
            {rows.map(({ message, pending: wait }) => {
              const stamp = (message ?? wait)?.createdAt ?? "";
              const day = dayKey(stamp, timeZone);
              const showDay = day !== previousDay;
              previousDay = day;

              return (
                <Fragment key={message?.id ?? wait?.clientId}>
                  {showDay && (
                    <li className="type-caption text-muted-foreground bg-secondary my-2 self-center rounded-full px-3 py-1">
                      {label(stamp)}
                    </li>
                  )}
                  {message && (
                    <MessageBubble
                      message={message}
                      mine={message.senderId === me}
                      locale={locale}
                      timeZone={timeZone}
                      onReport={setReporting}
                    />
                  )}
                  {wait && (
                    <PendingBubble
                      message={wait}
                      locale={locale}
                      timeZone={timeZone}
                      onRetry={(id) => void state.retry(id)}
                      onDiscard={state.discard}
                    />
                  )}
                </Fragment>
              );
            })}
          </ol>
        </div>

        {unseen > 0 && (
          <Button
            size="sm"
            onClick={() => {
              following.current = true;
              setAtBottom(true);
              toBottom(true);
            }}
            className={cn(
              "absolute end-4 bottom-3 min-h-11 rounded-full shadow-md",
            )}
          >
            <Icons.ArrowDown className="size-4" aria-hidden />
            {t("thread.jump")}
          </Button>
        )}
        <div role="status" aria-live="polite" className="sr-only">
          {announcement}
        </div>
      </div>

      {canSend ? (
        <Composer
          onSend={(body) => {
            following.current = true;
            void state.send(body);
          }}
        />
      ) : (
        <div className="bg-muted/50 flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
          <p className="type-small text-muted-foreground">
            {blockedByMe
              ? t("thread.youBlocked", { name: otherName })
              : t("thread.readOnly")}
          </p>
          {blockedByMe && (
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() => void handleUnblock()}
            >
              {t("thread.unblock")}
            </Button>
          )}
        </div>
      )}

      <ReportDialog messageId={reporting} onClose={() => setReporting(null)} />
    </>
  );
};
