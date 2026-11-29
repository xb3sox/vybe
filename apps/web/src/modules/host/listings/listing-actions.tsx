"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { useTranslation } from "@workspace/i18n";
import { ExperienceStatus } from "@workspace/shared/constants";
import { Button } from "@workspace/ui-web/button";
import { toast } from "@workspace/ui-web/toast";

import { hostMutations } from "../lib/api";

interface ListingActionsProps {
  readonly id: string;
  readonly version: number;
  readonly status: string;
  readonly isLocked: boolean;
}

/** Pause / resume a live listing, or throw away a draft. */
export const ListingActions = ({
  id,
  version,
  status,
  isLocked,
}: ListingActionsProps) => {
  const { t } = useTranslation("host");
  const router = useRouter();

  const pause = useMutation({
    ...hostMutations.pauseListing,
    onSuccess: (listing) => {
      toast.add({
        type: "success",
        title:
          listing.status === ExperienceStatus.PAUSED
            ? t("listings.paused")
            : t("listings.resumed"),
      });
      router.refresh();
    },
  });
  const remove = useMutation({
    ...hostMutations.deleteListing,
    onSuccess: () => {
      toast.add({ type: "success", title: t("listings.deleted") });
      router.refresh();
    },
  });
  const isBusy = pause.isPending || remove.isPending;

  if (status === ExperienceStatus.APPROVED) {
    return (
      <Button
        variant="ghost"
        className="min-h-11"
        disabled={isBusy}
        onClick={() => pause.mutate({ id, version, paused: true })}
      >
        {t("listings.pause")}
      </Button>
    );
  }
  if (status === ExperienceStatus.PAUSED && !isLocked) {
    return (
      <Button
        variant="ghost"
        className="min-h-11"
        disabled={isBusy}
        onClick={() => pause.mutate({ id, version, paused: false })}
      >
        {t("listings.resume")}
      </Button>
    );
  }
  if (status === ExperienceStatus.DRAFT) {
    return (
      <Button
        variant="ghost"
        className="text-destructive min-h-11"
        disabled={isBusy}
        onClick={() => {
          if (window.confirm(t("listings.deleteConfirm"))) remove.mutate(id);
        }}
      >
        {t("listings.delete")}
      </Button>
    );
  }

  return null;
};
