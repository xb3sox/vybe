"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";

import { notificationKeys, notificationMutations } from "./lib/api";

/** "Mark all as read" on the full page. */
export const MarkAllButton = ({ disabled }: { readonly disabled: boolean }) => {
  const { t } = useTranslation("notifications");
  const router = useRouter();
  const queryClient = useQueryClient();

  const markAll = useMutation({
    ...notificationMutations.markAllRead,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: notificationKeys.all });
      router.refresh();
    },
  });

  return (
    <Button
      variant="outline"
      className="min-h-11 rounded-full"
      disabled={disabled || markAll.isPending}
      onClick={() => markAll.mutate()}
    >
      {t("page.markAll")}
    </Button>
  );
};
