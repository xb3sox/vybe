"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Button } from "@workspace/ui-web/button";
import { MessageCircle } from "@workspace/ui-web/icon-set";
import { Spinner } from "@workspace/ui-web/spinner";

import { pathsConfig } from "~/config/paths";

import { MessagesRequestError, startThread } from "./lib/client";

type Target = { experienceId: string } | { bookingId: string };

/**
 * "Message host" / "Message guest": starts (or reopens) the one thread for this listing or
 * booking and opens it. Safe to click twice: the server returns the same thread.
 * Signed-out visitors are sent to sign in and brought back here.
 */
export const MessageButton = ({
  target,
  as = "host",
  variant = "outline",
  className,
  returnTo,
}: {
  target: Target;
  /** Who the message goes to: sets the label. */
  as?: "host" | "guest";
  variant?: "outline" | "default" | "secondary" | "ghost";
  className?: string;
  /** Path to come back to after signing in. */
  returnTo?: string;
}) => {
  const { t } = useTranslation("messages");
  const router = useRouter();

  const open = useMutation({
    mutationFn: () => startThread(target),
    onSuccess: ({ id }) => router.push(pathsConfig.thread(id)),
    onError: (error) => {
      if (error instanceof MessagesRequestError && error.status === 401) {
        router.push(
          `${pathsConfig.auth.login}?redirectTo=${encodeURIComponent(returnTo ?? pathsConfig.messages)}`,
        );
      }
    },
  });

  return (
    <Button
      type="button"
      variant={variant}
      disabled={open.isPending}
      onClick={() => open.mutate()}
      className={cn("min-h-11", className)}
    >
      {open.isPending ? (
        <Spinner className="size-4" aria-hidden />
      ) : (
        <MessageCircle className="size-4" aria-hidden />
      )}
      {open.isPending
        ? t("entry.opening")
        : as === "host"
          ? t("entry.messageHost")
          : t("entry.messageGuest")}
    </Button>
  );
};
