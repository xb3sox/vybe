"use client";

import { formatNumber, useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { TurboLink } from "~/modules/common/turbo-link";

import { useUnreadThreads } from "./lib/use-unread";

/** The count on a badge: `99+` past two digits. */
export const useUnreadLabel = () => {
  const { i18n } = useTranslation("messages");
  const count = useUnreadThreads();

  return {
    count,
    shown: count > 99 ? "99+" : formatNumber(count, { locale: i18n.language }),
  };
};

/**
 * Header link to the inbox with the number of conversations that have something new.
 * Desktop only: on a phone the bottom tab bar carries the same badge.
 */
export const MessagesLink = () => {
  const { t } = useTranslation("messages");
  const { count, shown } = useUnreadLabel();

  return (
    <TurboLink
      href={pathsConfig.messages}
      aria-label={
        count > 0 ? t("badge.unread", { count: shown }) : t("badge.label")
      }
      className={cn(
        buttonVariants({ variant: "ghost", size: "icon" }),
        "relative hidden size-11 rounded-full md:inline-flex",
      )}
    >
      <Icons.MessageCircle aria-hidden className="size-5" />
      {count > 0 && (
        <span
          aria-hidden
          className="bg-primary text-primary-foreground type-numeric absolute end-1 top-1 grid min-w-5 place-items-center rounded-full px-1 text-[0.6875rem] leading-5 font-semibold"
        >
          {shown}
        </span>
      )}
    </TurboLink>
  );
};
