"use client";

import { useState } from "react";

import { formatMoney, useTranslation } from "@workspace/i18n";
import { Icons } from "@workspace/ui-web/icons";
import { Label } from "@workspace/ui-web/label";
import { Textarea } from "@workspace/ui-web/textarea";

import { toast } from "~/modules/common/toast";

import { ActionDialog, MIN_REASON } from "../components/action-dialog";
import { opsActions } from "../lib/mutations";

type OpsKind = "refund" | "charge";

const NoteField = ({
  note,
  onNote,
}: {
  readonly note: string;
  readonly onNote: (value: string) => void;
}) => {
  const { t } = useTranslation("moderation");

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="ops-note">{t("ops.dialogs.resolve.note")}</Label>
      <Textarea
        id="ops-note"
        value={note}
        onChange={(event) => onNote(event.target.value)}
        maxLength={500}
        rows={3}
        placeholder={t("ops.dialogs.resolve.notePlaceholder")}
        aria-describedby="ops-note-hint"
      />
      <p id="ops-note-hint" className="type-caption text-muted-foreground">
        {t("ops.dialogs.resolve.noteHint")}
      </p>
    </div>
  );
};

/**
 * Re-check (runs the existing reconciliation for this one item) and resolve
 * (a required note; takes it off the list, never moves money). There is no
 * "send the refund again" action: an ambiguous refund is only ever re-read.
 */
export const OpsReviewActions = ({
  kind,
  id,
}: {
  readonly kind: OpsKind;
  readonly id: string;
}) => {
  const { t, i18n } = useTranslation("moderation");
  const [note, setNote] = useState("");

  const recheck = async () => {
    if (kind === "refund") {
      await opsActions.recheckRefund(id);
      return;
    }
    const reading = await opsActions.recheckCharge(id);
    /* Say what the provider holds now (the dialog then confirms and refreshes). */
    toast.add({
      type: reading.matches ? "success" : "warning",
      title: t("ops.charges.result", {
        status: reading.providerStatus,
        captured: formatMoney(reading.capturedHalalas, {
          locale: i18n.language,
          currency: reading.currency,
        }),
        verdict: reading.matches
          ? t("ops.charges.matches")
          : t("ops.charges.mismatch"),
      }),
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ActionDialog
        triggerLabel={t("ops.actions.recheck")}
        triggerIcon={<Icons.Search />}
        title={t(
          kind === "refund"
            ? "ops.dialogs.recheckRefund.title"
            : "ops.dialogs.recheckCharge.title",
        )}
        description={t(
          kind === "refund"
            ? "ops.dialogs.recheckRefund.description"
            : "ops.dialogs.recheckCharge.description",
        )}
        confirmLabel={t("ops.actions.recheck")}
        successMessage={t("ops.toast.rechecked")}
        onConfirm={recheck}
      />
      <ActionDialog
        triggerLabel={t("ops.actions.resolve")}
        triggerIcon={<Icons.Check />}
        title={t("ops.dialogs.resolve.title")}
        description={t("ops.dialogs.resolve.description")}
        confirmLabel={t("ops.actions.resolve")}
        valid={note.trim().length >= MIN_REASON}
        successMessage={t("ops.toast.resolved")}
        onConfirm={() =>
          kind === "refund"
            ? opsActions.resolveRefund(id, note.trim())
            : opsActions.resolveCharge(id, note.trim())
        }
      >
        <NoteField note={note} onNote={setNote} />
      </ActionDialog>
    </div>
  );
};

/** Puts a FAILED email back in the queue (the API refuses anything else). */
export const RetryEmailAction = ({ id }: { readonly id: string }) => {
  const { t } = useTranslation("moderation");

  return (
    <ActionDialog
      triggerLabel={t("ops.actions.retry")}
      triggerIcon={<Icons.Undo2 />}
      title={t("ops.dialogs.retry.title")}
      description={t("ops.dialogs.retry.description")}
      confirmLabel={t("ops.actions.retry")}
      successMessage={t("ops.toast.retried")}
      onConfirm={() => opsActions.retryEmail(id)}
    />
  );
};
