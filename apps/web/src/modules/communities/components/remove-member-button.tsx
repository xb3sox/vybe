"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { useTranslation } from "@workspace/i18n";
import { Icons } from "@workspace/ui-web/icons";
import { Spinner } from "@workspace/ui-web/spinner";
import { toast } from "@workspace/ui-web/toast";

import { communityMutations } from "../lib/api";

interface RemoveMemberButtonProps {
  readonly slug: string;
  readonly userId: string;
  readonly name: string;
}

/** Owner only: takes one member out of the community. */
export const RemoveMemberButton = ({
  slug,
  userId,
  name,
}: RemoveMemberButtonProps) => {
  const { t } = useTranslation("communities");
  const router = useRouter();
  const remove = useMutation({
    ...communityMutations.removeMember,
    onSuccess: () => {
      toast.add({ type: "success", title: t("about.memberRemoved") });
      router.refresh();
    },
  });

  return (
    <button
      type="button"
      disabled={remove.isPending}
      aria-label={t("about.removeMember", { name })}
      onClick={() => remove.mutate({ slug, userId })}
      className="text-muted-foreground hover:text-destructive hover:bg-accent grid size-11 shrink-0 place-items-center rounded-full"
    >
      {remove.isPending ? (
        <Spinner className="size-4" />
      ) : (
        <Icons.X aria-hidden className="size-4" />
      )}
    </button>
  );
};
