"use client";

import { formatTime, useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";
import { Spinner } from "@workspace/ui-web/spinner";

import type { PendingMessage, ThreadMessage } from "./lib/use-thread";

interface BubbleBase {
  readonly mine: boolean;
  readonly locale: string;
  readonly timeZone: string;
}

/**
 * One message. Text is rendered as text (React escapes it), keeps its line breaks, and gets
 * `dir="auto"` so Arabic, English or a mix each read in their own direction inside the bubble.
 * Mine sit at the end edge and theirs at the start edge, so RTL mirrors by itself.
 */
export const MessageBubble = ({
  message,
  mine,
  locale,
  timeZone,
  onReport,
}: BubbleBase & {
  readonly message: ThreadMessage;
  readonly onReport?: (id: string) => void;
}) => {
  const { t } = useTranslation("messages");

  return (
    <li
      className={cn("flex max-w-[85%] flex-col gap-1 md:max-w-[70%]", {
        "items-end self-end": mine,
        "items-start self-start": !mine,
      })}
    >
      <div className="flex items-center gap-1">
        <p
          dir="auto"
          className={cn(
            "type-body min-w-0 rounded-2xl px-3.5 py-2 text-start break-words whitespace-pre-wrap",
            mine
              ? "bg-primary text-primary-foreground rounded-ee-md"
              : "bg-secondary text-secondary-foreground rounded-es-md",
          )}
        >
          {message.body}
        </p>
        {!mine && onReport && (
          <button
            type="button"
            onClick={() => onReport(message.id)}
            aria-label={t("menu.report")}
            className="text-muted-foreground hover:text-foreground hover:bg-secondary focus-visible:ring-ring grid size-9 shrink-0 place-items-center rounded-full opacity-70 transition-colors outline-none hover:opacity-100 focus-visible:ring-2"
          >
            <Icons.Ellipsis className="size-4" aria-hidden />
          </button>
        )}
      </div>
      <span className="type-caption text-muted-foreground type-numeric px-1">
        <span className="sr-only">{mine ? t("thread.fromYou") : ""} </span>
        {formatTime(message.createdAt, { locale, timeZone })}
      </span>
    </li>
  );
};

/** A message of mine on its way, or one the server refused (with retry and remove). */
export const PendingBubble = ({
  message,
  locale,
  timeZone,
  onRetry,
  onDiscard,
}: Omit<BubbleBase, "mine"> & {
  readonly message: PendingMessage;
  readonly onRetry: (clientId: string) => void;
  readonly onDiscard: (clientId: string) => void;
}) => {
  const { t } = useTranslation("messages");
  const failed = message.status === "failed";

  return (
    <li className="flex max-w-[85%] flex-col items-end gap-1 self-end md:max-w-[70%]">
      <p
        dir="auto"
        className={cn(
          "type-body bg-primary text-primary-foreground min-w-0 rounded-2xl rounded-ee-md px-3.5 py-2 text-start break-words whitespace-pre-wrap",
          { "opacity-60": !failed },
        )}
      >
        {message.body}
      </p>
      {failed ? (
        <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 px-1">
          <span
            role="alert"
            className="type-caption text-destructive flex items-center gap-1"
          >
            <Icons.AlertTriangle className="size-3.5" aria-hidden />
            {t("thread.failed")}
            {message.error ? `: ${message.error}` : ""}
          </span>
          <button
            type="button"
            onClick={() => onRetry(message.clientId)}
            className="type-caption text-primary min-h-11 font-medium"
          >
            {t("thread.retry")}
          </button>
          <button
            type="button"
            onClick={() => onDiscard(message.clientId)}
            className="type-caption text-muted-foreground min-h-11"
          >
            {t("thread.discard")}
          </button>
        </span>
      ) : (
        <span className="type-caption text-muted-foreground flex items-center gap-1 px-1">
          <Spinner className="size-3" />
          {t("thread.sending")}
        </span>
      )}
      <span className="sr-only">
        {formatTime(message.createdAt, { locale, timeZone })}
      </span>
    </li>
  );
};
