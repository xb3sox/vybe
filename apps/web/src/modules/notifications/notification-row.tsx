"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { formatDateTime, useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import { TurboLink } from "~/modules/common/turbo-link";

import { notificationKeys, notificationMutations } from "./lib/api";
import { describeNotification } from "./lib/describe";

import type { NotificationDto } from "@workspace/api/lib/notifications";

const ICONS = {
  bell: Icons.Bell,
  ticket: Icons.Ticket,
  star: Icons.Star,
  wallet: Icons.Wallet,
  message: Icons.MessageCircle,
  users: Icons.UsersRound,
  shield: Icons.ShieldUser,
} as const;

interface NotificationRowProps {
  readonly notification: NotificationDto;
  /** Called after the row is opened (the bell closes its panel). */
  readonly onOpen?: () => void;
  readonly className?: string;
}

/** One notification, rendered from `type` + `data` in the reader's language. */
export const NotificationRow = ({
  notification,
  onOpen,
  className,
}: NotificationRowProps) => {
  const { t, i18n } = useTranslation("notifications");
  const queryClient = useQueryClient();
  const locale = i18n.language;
  const view = describeNotification(notification, t, locale);
  const Icon = ICONS[view.icon];

  const markRead = useMutation({
    ...notificationMutations.markRead,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });

  const handleOpen = () => {
    if (!notification.isRead) markRead.mutate(notification.id);
    onOpen?.();
  };

  const content = (
    <>
      <span
        aria-hidden
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-full",
          notification.isRead
            ? "bg-secondary text-muted-foreground"
            : "bg-accent text-accent-foreground",
        )}
      >
        <Icon className="size-5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={cn(
            "type-body text-foreground text-pretty",
            !notification.isRead && "font-medium",
          )}
        >
          {view.title}
        </span>
        <span className="type-small text-muted-foreground text-pretty">
          <bdi>{view.body}</bdi>
        </span>
        {view.reason && (
          <span className="type-small text-muted-foreground text-pretty">
            <bdi>{t("item.reason", { reason: view.reason })}</bdi>
          </span>
        )}
        <time
          dateTime={notification.createdAt}
          className="type-caption text-muted-foreground type-numeric"
        >
          {formatDateTime(notification.createdAt, { locale })}
        </time>
      </span>
      {!notification.isRead && (
        <span className="bg-primary mt-2 size-2.5 shrink-0 rounded-full">
          <span className="sr-only">{t("item.unreadDot")}</span>
        </span>
      )}
    </>
  );

  const rowClass = cn(
    "hover:bg-accent/50 flex min-h-14 w-full items-start gap-3 px-4 py-3 text-start transition-colors duration-150",
    className,
  );

  return view.href ? (
    <TurboLink href={view.href} onClick={handleOpen} className={rowClass}>
      {content}
    </TurboLink>
  ) : (
    <button type="button" onClick={handleOpen} className={rowClass}>
      {content}
    </button>
  );
};
