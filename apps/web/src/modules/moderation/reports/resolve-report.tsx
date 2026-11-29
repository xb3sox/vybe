"use client";

import { useState } from "react";

import { useTranslation } from "@workspace/i18n";
import { Icons } from "@workspace/ui-web/icons";

import { ActionDialog } from "../components/action-dialog";
import { ACTIONS_BY_TARGET } from "../lib/labels";
import { reportActions } from "../lib/mutations";

import type { ReportAction } from "../lib/labels";

interface ResolveReportProps {
  readonly id: string;
  readonly targetType: string;
  /** Posts, reviews and listings can be removed; users and communities cannot. */
  readonly canRemove: boolean;
}

export const ResolveReport = ({
  id,
  targetType,
  canRemove,
}: ResolveReportProps) => {
  const { t } = useTranslation("moderation");
  const options = (ACTIONS_BY_TARGET[targetType] ?? ["DISMISS"]).filter(
    (action) => canRemove || action !== "REMOVE_CONTENT",
  );
  const [action, setAction] = useState<ReportAction>("DISMISS");
  const destructive = action === "REMOVE_CONTENT" || action === "SUSPEND_USER";

  return (
    <ActionDialog
      triggerLabel={t("reports.actions.resolve")}
      triggerVariant="default"
      triggerIcon={<Icons.Check />}
      title={t("reports.dialogs.title")}
      description={t("reports.dialogs.description")}
      confirmLabel={t(`reports.actions.${action}`)}
      destructive={destructive}
      requireReason
      successMessage={t("reports.toast.resolved")}
      onConfirm={(reason) => reportActions.resolve(id, action, reason)}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="type-small text-muted-foreground mb-1">
          {t("reports.dialogs.choose")}
        </legend>
        {options.map((option) => (
          <label
            key={option}
            className="has-checked:border-primary has-checked:bg-accent grid min-h-11 cursor-pointer grid-cols-[auto_1fr] items-start gap-x-3 rounded-lg border px-3 py-2.5"
          >
            <input
              type="radio"
              name="report-action"
              value={option}
              checked={action === option}
              onChange={() => setAction(option)}
              className="accent-primary row-span-2 mt-1 size-4"
            />
            <span className="type-small text-foreground font-medium">
              {t(`reports.actions.${option}`)}
            </span>
            <span className="type-caption text-muted-foreground">
              {t(`reports.actionHints.${option}`)}
            </span>
          </label>
        ))}
      </fieldset>
    </ActionDialog>
  );
};
