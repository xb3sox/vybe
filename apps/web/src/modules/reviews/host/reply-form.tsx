"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { REVIEW_REPLY_MAX, REVIEW_REPLY_MIN } from "@workspace/api/lib/reviews";
import { formatNumber, useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import { Label } from "@workspace/ui-web/label";
import { Spinner } from "@workspace/ui-web/spinner";
import { Textarea } from "@workspace/ui-web/textarea";
import { toast } from "@workspace/ui-web/toast";

import { reviewMutations } from "../lib/api";

/** One public reply per review. Opens on demand so the list stays quiet. */
export const ReplyForm = ({ reviewId }: { readonly reviewId: string }) => {
  const { t, i18n } = useTranslation("reviews");
  const router = useRouter();
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [reply, setReply] = useState("");
  const number = (value: number) =>
    formatNumber(value, { locale: i18n.language });

  const send = useMutation({
    ...reviewMutations.reply,
    onSuccess: () => {
      toast.add({ type: "success", title: t("host.reply.posted") });
      setIsOpen(false);
      router.refresh();
    },
  });

  if (!isOpen) {
    return (
      <Button
        variant="outline"
        className="min-h-11 w-fit gap-1.5 rounded-full"
        onClick={() => setIsOpen(true)}
      >
        <Icons.MessageCircle aria-hidden className="size-4" />
        {t("host.reply.action")}
      </Button>
    );
  }

  const trimmed = reply.trim();
  const isValid = Array.from(trimmed).length >= REVIEW_REPLY_MIN;

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate({ id: reviewId, reply: trimmed });
      }}
    >
      <Label htmlFor={id}>{t("host.reply.label")}</Label>
      <Textarea
        id={id}
        value={reply}
        rows={4}
        maxLength={REVIEW_REPLY_MAX}
        placeholder={t("host.reply.placeholder")}
        onChange={(event) => setReply(event.target.value)}
      />
      <p className="type-caption text-muted-foreground">
        {t("host.reply.hint", {
          min: number(REVIEW_REPLY_MIN),
          max: number(REVIEW_REPLY_MAX),
        })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          className="min-h-11 rounded-full px-6"
          disabled={!isValid || send.isPending}
        >
          {send.isPending ? (
            <Spinner className="size-4" />
          ) : (
            t("host.reply.submit")
          )}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="min-h-11"
          onClick={() => setIsOpen(false)}
        >
          {t("host.reply.cancel")}
        </Button>
      </div>
    </form>
  );
};
