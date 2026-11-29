"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useState } from "react";

import {
  formatDate,
  formatNumber,
  formatTime,
  useTranslation,
} from "@workspace/i18n";
import { DEFAULT_TIMEZONE } from "@workspace/shared/constants";
import { cn } from "@workspace/ui";
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui-web/avatar";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import { toast } from "@workspace/ui-web/toast";

import { pathsConfig } from "~/config/paths";
import { EmptyState } from "~/modules/common/components/empty-state";
import { TurboLink } from "~/modules/common/turbo-link";

import { fetchThreads, messagesKeys } from "./lib/client";
import { dayKind } from "./lib/days";
import { useVisibleInterval } from "./lib/use-visible-interval";

import type { ThreadItem, ThreadsData } from "./lib/server";

/** How often the list of conversations refreshes while the tab is visible. */
const LIST_POLL_MS = 15_000;

const initials = (name: string) =>
  Array.from(name.trim())[0]?.toUpperCase() ?? "";

const stamp = (item: ThreadItem, locale: string) => {
  const timeZone = item.listing?.timezone ?? DEFAULT_TIMEZONE;
  const kind = dayKind(item.lastMessageAt, timeZone);

  return kind === "today"
    ? formatTime(item.lastMessageAt, { locale, timeZone })
    : formatDate(item.lastMessageAt, {
        locale,
        timeZone,
        dateStyle: "medium",
      });
};

const ThreadRow = ({
  item,
  active,
  locale,
}: {
  item: ThreadItem;
  active: boolean;
  locale: string;
}) => {
  const { t } = useTranslation("messages");
  const title = item.listing
    ? locale === "ar"
      ? item.listing.titleAr
      : item.listing.titleEn
    : "";
  const unread = item.unread > 0;

  return (
    <TurboLink
      href={pathsConfig.thread(item.id)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "hover:bg-accent/40 flex min-h-[4.5rem] items-center gap-3 px-4 py-3 transition-colors duration-150",
        { "bg-accent/60": active },
      )}
    >
      <Avatar className="size-12 shrink-0">
        <AvatarImage src={item.other.image ?? undefined} alt="" />
        <AvatarFallback className="bg-accent text-accent-foreground font-heading font-medium">
          {initials(item.other.name) || <Icons.UserRound className="size-5" />}
        </AvatarFallback>
      </Avatar>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline justify-between gap-2">
          <span
            dir="auto"
            className={cn("type-body text-foreground truncate", {
              "font-semibold": unread,
              "font-medium": !unread,
            })}
          >
            {item.other.name || t("inbox.anonymous")}
          </span>
          <span className="type-caption text-muted-foreground type-numeric shrink-0">
            {stamp(item, locale)}
          </span>
        </span>
        {title && (
          <span
            dir="auto"
            className="type-caption text-muted-foreground truncate"
          >
            {title}
          </span>
        )}
        <span className="flex items-center justify-between gap-2">
          <span
            dir="auto"
            className={cn("type-small truncate", {
              "text-foreground": unread,
              "text-muted-foreground": !unread,
            })}
          >
            {item.blockedByMe
              ? t("inbox.blocked")
              : item.lastMessage
                ? `${item.lastMessage.fromMe ? t("inbox.you") : ""}${item.lastMessage.preview}`
                : t("inbox.noMessages")}
          </span>
          {unread && (
            <span
              role="img"
              aria-label={t("inbox.unread", {
                count: formatNumber(item.unread, { locale }),
              })}
              className="bg-primary text-primary-foreground type-numeric grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[0.75rem] leading-5 font-semibold"
            >
              {item.unread > 99 ? "99+" : formatNumber(item.unread, { locale })}
            </span>
          )}
        </span>
      </span>
    </TurboLink>
  );
};

/**
 * My conversations, newest first. Refreshes every 15 s while the tab is visible and again when
 * the window gets focus. The server renders the first page so nothing flashes on load.
 */
export const ThreadList = ({
  initial,
  userId,
  visible,
}: {
  initial: ThreadsData | null;
  /** The signed-in account: the cache key, so one account never sees another's inbox. */
  userId: string;
  /** False while this pane is hidden (a conversation is open on a phone): no polling then. */
  visible: boolean;
}) => {
  const { t, i18n } = useTranslation("messages");
  const params = useParams<{ id?: string }>();
  const locale = i18n.language;

  const query = useQuery({
    queryKey: messagesKeys.threadsFor(userId),
    queryFn: () => fetchThreads(),
    initialData: initial ?? undefined,
    staleTime: 5_000,
    refetchOnWindowFocus: visible,
  });
  useVisibleInterval(
    () => query.refetch().then(() => undefined),
    LIST_POLL_MS,
    visible,
  );

  /* Older pages, loaded on request; the live first page is merged over them by id. */
  const [older, setOlder] = useState<ThreadItem[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const firstPage = query.data?.items ?? [];
  const hasMore = olderHasMore ?? query.data?.hasMore ?? false;

  const loadMore = async () => {
    const last = older.at(-1) ?? firstPage.at(-1);
    if (!last || loadingMore) return;

    setLoadingMore(true);
    try {
      const page = await fetchThreads(last.id);
      setOlder((list) => [...list, ...page.items]);
      setOlderHasMore(page.hasMore);
    } catch (error) {
      toast.add({
        type: "error",
        title: error instanceof Error ? error.message : t("inbox.loadFailed"),
      });
    } finally {
      setLoadingMore(false);
    }
  };

  const shown = new Set(firstPage.map((item) => item.id));
  const items = [...firstPage, ...older.filter((item) => !shown.has(item.id))];

  return (
    <nav
      aria-label={t("inbox.listLabel")}
      className="flex min-h-0 flex-1 flex-col"
    >
      <h1 className="type-title text-foreground border-b px-4 py-3.5 md:py-4">
        {t("title")}
      </h1>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {query.isError && items.length === 0 && (
          <div className="flex flex-col items-start gap-3 p-4">
            <p className="type-small text-muted-foreground">
              {t("inbox.loadFailed")}
            </p>
            <button
              type="button"
              onClick={() => void query.refetch()}
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "min-h-11",
              )}
            >
              {t("inbox.retry")}
            </button>
          </div>
        )}
        {!query.isError && items.length === 0 && (
          <EmptyState
            headingLevel="h2"
            icon={<Icons.MessageCircle className="size-8" aria-hidden />}
            title={t("inbox.empty.title")}
            description={t("inbox.empty.body")}
            action={
              <TurboLink
                href={pathsConfig.experiences.index}
                className={cn(buttonVariants({ size: "sm" }), "min-h-11")}
              >
                {t("inbox.empty.action")}
              </TurboLink>
            }
          />
        )}
        <ul className="divide-border divide-y">
          {items.map((item) => (
            <li key={item.id}>
              <ThreadRow
                item={item}
                active={params.id === item.id}
                locale={locale}
              />
            </li>
          ))}
        </ul>
        {hasMore && (
          <div className="flex justify-center p-3">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadMore()}
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "min-h-11",
              )}
            >
              {loadingMore ? t("inbox.loadingMore") : t("inbox.loadMore")}
            </button>
          </div>
        )}
      </div>
    </nav>
  );
};
