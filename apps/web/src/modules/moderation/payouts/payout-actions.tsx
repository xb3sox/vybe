"use client";

import { useState } from "react";

import { useTranslation } from "@workspace/i18n";
import { Icons } from "@workspace/ui-web/icons";
import { Input } from "@workspace/ui-web/input";
import { Label } from "@workspace/ui-web/label";

import { ActionDialog } from "../components/action-dialog";
import { payoutActions } from "../lib/mutations";
import { RevealIban } from "./reveal-iban";

interface PayoutActionsProps {
  readonly id: string;
  readonly hostName: string;
  /** Already formatted, e.g. "SAR 1,250". */
  readonly amount: string;
  /** Who has claimed it (null = nobody) and who is looking. */
  readonly claimedById: string | null;
  readonly claimedByName: string | null;
  readonly currentUserId: string;
}

const ApproveFields = ({
  reference,
  onReference,
  note,
  onNote,
}: {
  readonly reference: string;
  readonly onReference: (value: string) => void;
  readonly note: string;
  readonly onNote: (value: string) => void;
}) => {
  const { t } = useTranslation("moderation");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="payout-reference">
          {t("payouts.dialogs.reference")}
        </Label>
        <Input
          id="payout-reference"
          dir="ltr"
          value={reference}
          onChange={(event) => onReference(event.target.value)}
          maxLength={120}
          className="h-11"
          aria-describedby="payout-reference-hint"
        />
        <p
          id="payout-reference-hint"
          className="type-caption text-muted-foreground"
        >
          {t("payouts.dialogs.referenceHint")}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="payout-note">{t("payouts.dialogs.note")}</Label>
        <Input
          id="payout-note"
          value={note}
          onChange={(event) => onNote(event.target.value)}
          maxLength={500}
          className="h-11"
        />
      </div>
    </div>
  );
};

export const PayoutActions = ({
  id,
  hostName,
  amount,
  claimedById,
  claimedByName,
  currentUserId,
}: PayoutActionsProps) => {
  const { t } = useTranslation("moderation");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");

  /* Step 1: claim it BEFORE sending money. Nobody else can then pay the same request. */
  if (!claimedById) {
    return (
      <ActionDialog
        triggerLabel={t("payouts.actions.claim")}
        triggerVariant="default"
        triggerIcon={<Icons.Check />}
        title={t("payouts.dialogs.claim.title")}
        description={t("payouts.dialogs.claim.description", {
          amount,
          host: hostName,
        })}
        confirmLabel={t("payouts.actions.claim")}
        successMessage={t("payouts.toast.claimed")}
        onConfirm={() => payoutActions.claim(id)}
      />
    );
  }

  if (claimedById !== currentUserId) {
    return (
      <span className="type-small text-muted-foreground">
        {t("payouts.claimedBy", { name: claimedByName })}
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="type-caption text-muted-foreground">
        {t("payouts.claimedByYou")}
      </span>
      <RevealIban id={id} />
      <ActionDialog
        triggerLabel={t("payouts.actions.approve")}
        triggerVariant="default"
        triggerIcon={<Icons.Check />}
        title={t("payouts.dialogs.approve.title")}
        description={t("payouts.dialogs.approve.description", {
          amount,
          host: hostName,
        })}
        confirmLabel={t("payouts.actions.approve")}
        valid={reference.trim().length >= 3}
        successMessage={t("payouts.toast.approved")}
        onConfirm={() =>
          payoutActions.approve(id, reference.trim(), note.trim() || undefined)
        }
      >
        <ApproveFields
          reference={reference}
          onReference={setReference}
          note={note}
          onNote={setNote}
        />
      </ActionDialog>
      <ActionDialog
        triggerLabel={t("payouts.actions.release")}
        title={t("payouts.dialogs.release.title")}
        description={t("payouts.dialogs.release.description")}
        confirmLabel={t("payouts.actions.release")}
        successMessage={t("payouts.toast.released")}
        onConfirm={() => payoutActions.release(id)}
      />
      <ActionDialog
        triggerLabel={t("payouts.actions.reject")}
        triggerIcon={<Icons.XCircle />}
        title={t("payouts.dialogs.reject.title")}
        description={t("payouts.dialogs.reject.description", {
          amount,
          host: hostName,
        })}
        confirmLabel={t("payouts.actions.reject")}
        destructive
        requireReason
        successMessage={t("payouts.toast.rejected")}
        onConfirm={(reason) => payoutActions.reject(id, reason)}
      />
    </div>
  );
};
