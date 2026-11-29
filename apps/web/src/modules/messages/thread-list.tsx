"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";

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
            {item.other.name}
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
export const ThreadList = ({ initial }: { initial: ThreadsData | null }) => {
  const { t, i18n } = useTranslation("messages");
  const params = useParams<{ id?: string }>();
  const locale = i18n.language;

  const query = useQuery({
    queryKey: messagesKeys.threads,
    queryFn: fetchThreads,
    initialData: initial ?? undefined,
    staleTime: 5_000,
    refetchOnWindowFocus: true,
  });
  useVisibleInterval(() => query.refetch().then(() => undefined), LIST_POLL_MS);

  const items = query.data?.items ?? [];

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
      </div>
    </nav>
  );
};
