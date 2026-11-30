"use client";

import { useTranslation } from "@workspace/i18n";

import { useUnreadLabel } from "~/modules/messages/unread-badge";

/**
 * The unread count on the Messages tab: the dot on the icon, or the screen-reader text.
 * Loaded only for members (see `BottomTabBar`), so guests never ship the auth client.
 */
export default function TabUnreadBadge({
  part,
}: {
  readonly part: "dot" | "label";
}) {
  const { t } = useTranslation("messages");
  const unread = useUnreadLabel();

  if (unread.count <= 0) return null;

  if (part === "label") {
    return (
      <span className="sr-only">
        {t("badge.unread", { count: unread.shown })}
      </span>
    );
  }

  return (
    <span
      aria-hidden
      className="bg-primary text-primary-foreground type-numeric absolute start-1/2 -top-0.5 ms-1.5 grid min-w-4 place-items-center rounded-full px-1 text-[0.6875rem] leading-4 font-semibold"
    >
      {unread.shown}
    </span>
  );
}
