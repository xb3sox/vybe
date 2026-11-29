"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { formatNumber, useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui-web/popover";
import { Spinner } from "@workspace/ui-web/spinner";

import { pathsConfig } from "~/config/paths";
import { authClient } from "~/lib/auth/client";
import { TurboLink } from "~/modules/common/turbo-link";

import {
  notificationKeys,
  notificationMutations,
  recentQuery,
  unreadCountQuery,
} from "./lib/api";
import { NotificationRow } from "./notification-row";

/**
 * Header bell: unread count (refetched every minute and on focus), a short list
 * in a popover, "mark all read" and a link to the full page.
 */
export const NotificationBell = () => {
  const { t, i18n } = useTranslation("notifications");
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? "";
  const unread = useQuery({ ...unreadCountQuery(userId), enabled: !!userId });
  const recent = useQuery({
    ...recentQuery(userId),
    enabled: open && !!userId,
  });
  const count = unread.data?.count ?? 0;

  const markAll = useMutation({
    ...notificationMutations.markAllRead,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });

  const shown = formatNumber(count, { locale: i18n.language });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={
          count > 0 ? t("bell.unread", { count: shown }) : t("bell.label")
        }
        className={cn(
          buttonVariants({ variant: "ghost", size: "icon" }),
          "relative size-11 rounded-full",
        )}
      >
        <Icons.Bell aria-hidden className="size-5" />
        {count > 0 && (
          <span
            aria-hidden
            className="bg-primary text-primary-foreground type-numeric absolute end-1 top-1 grid min-w-5 place-items-center rounded-full px-1 text-[0.6875rem] leading-5 font-semibold"
          >
            {count > 99 ? "99+" : shown}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[min(24rem,calc(100vw-1.5rem))] gap-0 p-0"
      >
        <div className="flex items-center justify-between gap-2 border-b px-4 py-1">
          <h2 className="type-title text-foreground">{t("bell.label")}</h2>
          <button
            type="button"
            disabled={count === 0 || markAll.isPending}
            onClick={() => markAll.mutate()}
            className="type-small text-primary min-h-11 px-1 disabled:opacity-50"
          >
            {t("bell.markAll")}
          </button>
        </div>
        <div className="max-h-[min(26rem,60dvh)] overflow-y-auto">
          {recent.isPending && (
            <p className="type-small text-muted-foreground flex items-center gap-2 p-4">
              <Spinner className="size-4" />
              {t("bell.loading")}
            </p>
          )}
          {recent.isError && (
            <p className="type-small text-destructive p-4">
              {t("bell.failed")}
            </p>
          )}
          {recent.data && recent.data.items.length === 0 && (
            <p className="type-small text-muted-foreground p-4">
              {t("bell.empty")}
            </p>
          )}
          {recent.data && recent.data.items.length > 0 && (
            <ul className="divide-border divide-y">
              {recent.data.items.map((item) => (
                <li key={item.id}>
                  <NotificationRow
                    notification={item}
                    onOpen={() => setOpen(false)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
        <TurboLink
          href={pathsConfig.notifications}
          onClick={() => setOpen(false)}
          className="type-small text-primary flex min-h-11 items-center justify-center border-t font-medium"
        >
          {t("bell.viewAll")}
        </TurboLink>
      </PopoverContent>
    </Popover>
  );
};
