"use client";

import { useMutation } from "@tanstack/react-query";

import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import { Spinner } from "@workspace/ui-web/spinner";

import { payoutActions } from "../lib/mutations";

/**
 * Shows the full IBAN of a payout to the operator who claimed it. Each reveal
 * is audited by the API (`payout.reveal`). The value lives in this component
 * only: it is gone on reload and is never cached or logged.
 */
export const RevealIban = ({ id }: { readonly id: string }) => {
  const { t } = useTranslation("moderation");
  const reveal = useMutation({
    mutationKey: ["moderation", "payout", "reveal", id],
    mutationFn: () => payoutActions.reveal(id),
    gcTime: 0,
  });

  if (reveal.data) {
    return (
      <span className="type-small text-foreground flex flex-col">
        <span>{reveal.data.holderName}</span>
        <bdi dir="ltr" className="type-numeric select-all">
          {reveal.data.iban}
        </bdi>
      </span>
    );
  }

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={reveal.isPending}
      onClick={() => reveal.mutate()}
    >
      {reveal.isPending ? (
        <Spinner className="size-4" />
      ) : (
        <Icons.Eye aria-hidden />
      )}
      {t("payouts.actions.reveal")}
    </Button>
  );
};
