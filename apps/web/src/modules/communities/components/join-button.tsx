"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui-web/dropdown-menu";
import { Icons } from "@workspace/ui-web/icons";
import { Spinner } from "@workspace/ui-web/spinner";
import { toast } from "@workspace/ui-web/toast";

import { communityMutations } from "../lib/api";
import { useSignIn } from "../lib/use-sign-in";

interface JoinButtonProps {
  readonly slug: string;
  readonly name: string;
  readonly isMember: boolean;
  readonly isOwner: boolean;
}

/**
 * Join, or (once joined) a "Joined" menu with Leave. Signed out, it sends the visitor to
 * sign in and back. The owner stays in their community, so they only see their badge.
 */
export const JoinButton = ({
  slug,
  name,
  isMember,
  isOwner,
}: JoinButtonProps) => {
  const { t } = useTranslation("communities");
  const router = useRouter();
  const { requireSignIn } = useSignIn();

  const join = useMutation({
    ...communityMutations.join,
    onSuccess: () => {
      toast.add({ type: "success", title: t("detail.joinedToast", { name }) });
      router.refresh();
    },
  });
  const leave = useMutation({
    ...communityMutations.leave,
    onSuccess: () => {
      toast.add({ type: "success", title: t("detail.leftToast", { name }) });
      router.refresh();
    },
  });

  if (isOwner) {
    return (
      <span className="bg-accent text-accent-foreground type-small inline-flex h-11 items-center gap-2 rounded-full px-5 font-medium">
        <Icons.BadgeCheck aria-hidden className="size-4" />
        {t("detail.owner")}
      </span>
    );
  }

  if (isMember) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              className="h-11 rounded-full px-5"
              disabled={leave.isPending}
            />
          }
        >
          {leave.isPending ? (
            <Spinner className="size-4" />
          ) : (
            <Icons.Check aria-hidden className="size-4" />
          )}
          {t("detail.joined")}
          <Icons.ChevronDown aria-hidden className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuItem
            className="min-h-11"
            onClick={() => leave.mutate(slug)}
          >
            <Icons.LogOut aria-hidden className="size-4 rtl:rotate-180" />
            {t("detail.leave")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <Button
      className="h-11 rounded-full px-6"
      disabled={join.isPending}
      onClick={() => requireSignIn() && join.mutate(slug)}
    >
      {join.isPending ? (
        <Spinner className="size-4" />
      ) : (
        <Icons.UserRoundPlus aria-hidden className="size-4" />
      )}
      {t("detail.join")}
    </Button>
  );
};
