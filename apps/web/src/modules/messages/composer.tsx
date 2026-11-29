"use client";

import { useEffect, useRef, useState } from "react";

import { MESSAGE_MAX } from "@workspace/api/lib/messages";
import { formatNumber, useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import { Textarea } from "@workspace/ui-web/textarea";

/**
 * Message box. Enter sends, Shift+Enter adds a line (never while an IME is composing), the
 * button is always there for touch. Focus stays in the box after sending. On devices with a
 * keyboard the box takes focus when a conversation opens; on phones it does not, so the
 * on-screen keyboard does not cover the messages.
 */
export const Composer = ({ onSend }: { onSend: (body: string) => void }) => {
  const { t, i18n } = useTranslation("messages");
  const [value, setValue] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const trimmed = value.trim();
  const tooLong = value.length > MESSAGE_MAX;
  const canSubmit = trimmed.length > 0 && !tooLong;
  const nearLimit = value.length > MESSAGE_MAX * 0.8;

  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) ref.current?.focus();
  }, []);

  const submit = () => {
    if (!canSubmit) return;
    onSend(trimmed);
    setValue("");
    ref.current?.focus();
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="bg-background flex flex-col gap-1.5 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="flex items-end gap-2">
        <label htmlFor="message-box" className="sr-only">
          {t("composer.label")}
        </label>
        <Textarea
          id="message-box"
          ref={ref}
          dir="auto"
          rows={1}
          value={value}
          placeholder={t("composer.placeholder")}
          aria-describedby="message-hint"
          aria-invalid={tooLong || undefined}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              submit();
            }
          }}
          className="max-h-40 min-h-11 flex-1 resize-none rounded-xl px-3.5 py-2.5 text-base"
        />
        <Button
          type="submit"
          size="icon"
          disabled={!canSubmit}
          aria-label={t("composer.send")}
          className="size-11 shrink-0 rounded-full"
        >
          <Icons.SendHorizontal className="size-5 rtl:rotate-180" aria-hidden />
        </Button>
      </div>
      <p
        id="message-hint"
        className={cn(
          "type-caption text-muted-foreground flex justify-between gap-3",
          {
            "text-destructive": tooLong,
          },
        )}
      >
        <span className="hidden md:inline">{t("composer.hint")}</span>
        {tooLong && (
          <span role="alert">
            {t("composer.tooLong", {
              max: formatNumber(MESSAGE_MAX, { locale: i18n.language }),
            })}
          </span>
        )}
        {nearLimit && (
          <span className="type-numeric ms-auto">
            {t("composer.count", {
              used: formatNumber(value.length, { locale: i18n.language }),
              max: formatNumber(MESSAGE_MAX, { locale: i18n.language }),
            })}
          </span>
        )}
      </p>
    </form>
  );
};
