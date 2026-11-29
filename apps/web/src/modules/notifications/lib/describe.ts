import { formatMoney, formatNumber } from "@workspace/i18n";
import { NotificationType } from "@workspace/shared/constants";

import type { NotificationDto } from "@workspace/api/lib/notifications";
import type { TFunction } from "@workspace/i18n";

/**
 * Moderation and reviews write these `data.event` values; each has copy in both languages.
 * The value is the translation key under `events.`.
 */
const EVENT_KEYS = {
  "review.received": "review_received",
  "review.reply": "review_reply",
  "listing.approve": "listing_approve",
  "listing.reject": "listing_reject",
  "listing.suspend": "listing_suspend",
  "listing.restore": "listing_restore",
  "payout.paid": "payout_paid",
  "payout.rejected": "payout_rejected",
  "report.warn": "report_warn",
  "content.hidden": "content_hidden",
  "content.restored": "content_restored",
  "report.resolved": "report_resolved",
  "report.dismissed": "report_dismissed",
  "post.like": "post_like",
  "post.comment": "post_comment",
  "post.removed": "post_removed",
} as const;

type EventName = keyof typeof EVENT_KEYS;

const isKnownEvent = (value: string | null): value is EventName =>
  value !== null && Object.hasOwn(EVENT_KEYS, value);

type IconKey =
  | "bell"
  | "ticket"
  | "star"
  | "wallet"
  | "message"
  | "users"
  | "shield";

export interface NotificationView {
  readonly title: string;
  readonly body: string;
  /** The reason the moderator gave, when the notification carries one. */
  readonly reason: string | null;
  readonly href: string | null;
  readonly icon: IconKey;
}

const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const ICONS: Record<NotificationType, IconKey> = {
  BOOKING_CONFIRMED: "ticket",
  BOOKING_CANCELLED: "ticket",
  BOOKING_AMENDED: "ticket",
  NEW_BOOKING: "ticket",
  REVIEW_RECEIVED: "star",
  COMPLETION: "star",
  REMINDER: "bell",
  MESSAGE: "message",
  COMMUNITY: "users",
  PAYOUT: "wallet",
  ADMIN: "shield",
};

/** Only in-app paths are ever followed. */
const safeLink = (link: string | null) =>
  link && /^\/(?!\/)/.test(link) ? link : null;

/**
 * Words are never stored: the notification carries `type` + `data`, and this
 * turns them into the reader's language (Arabic or English) at display time.
 */
export const describeNotification = (
  notification: NotificationDto,
  t: TFunction<"notifications">,
  locale: string,
): NotificationView => {
  const { type, data } = notification;
  const event = text(data.event);
  const isAr = locale === "ar";
  const titleAr = text(data.titleAr);
  const titleEn = text(data.titleEn);
  const amount =
    typeof data.amountHalalas === "number"
      ? formatMoney(data.amountHalalas, {
          locale,
          currency: text(data.currency) ?? "SAR",
        })
      : "";

  const params = {
    title: (isAr ? (titleAr ?? titleEn) : (titleEn ?? titleAr)) ?? "",
    code: text(data.code) ?? "",
    rating: typeof data.rating === "number" ? data.rating : "",
    count:
      typeof data.count === "number"
        ? formatNumber(data.count, { locale })
        : "",
    amount,
  };
  const link = safeLink(notification.link);

  const copy = isKnownEvent(event)
    ? {
        title: t(`events.${EVENT_KEYS[event]}.title`, params),
        body: t(`events.${EVENT_KEYS[event]}.body`, params),
      }
    : {
        title: t(`types.${type}.title`, params),
        body: t(`types.${type}.body`, params),
      };

  return {
    ...copy,
    reason: text(data.reason),
    href:
      link && type === NotificationType.COMPLETION ? `${link}#review` : link,
    icon: ICONS[type],
  };
};
