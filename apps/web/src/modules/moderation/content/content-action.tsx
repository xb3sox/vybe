"use client";

import { useTranslation } from "@workspace/i18n";
import { Icons } from "@workspace/ui-web/icons";

import { ActionDialog } from "../components/action-dialog";
import { contentActions } from "../lib/mutations";

interface ContentActionProps {
  readonly kind: "post" | "review";
  readonly id: string;
  readonly hidden: boolean;
}

/** Hide or restore one post or review. Both need a reason: it goes to the audit trail. */
export const ContentAction = ({ kind, id, hidden }: ContentActionProps) => {
  const { t } = useTranslation("moderation");

  return hidden ? (
    <ActionDialog
      triggerLabel={t("content.actions.restore")}
      triggerIcon={<Icons.Eye />}
      title={t("content.dialogs.restore.title")}
      description={t(`content.dialogs.restore.description.${kind}`)}
      confirmLabel={t("content.actions.restore")}
      requireReason
      successMessage={t("content.toast.restored")}
      onConfirm={(reason) => contentActions.restore(kind, id, reason)}
    />
  ) : (
    <ActionDialog
      triggerLabel={t("content.actions.hide")}
      triggerIcon={<Icons.EyeOff />}
      title={t("content.dialogs.hide.title")}
      description={t(`content.dialogs.hide.description.${kind}`)}
      confirmLabel={t("content.actions.hide")}
      destructive
      requireReason
      successMessage={t("content.toast.hidden")}
      onConfirm={(reason) => contentActions.hide(kind, id, reason)}
    />
  );
};
