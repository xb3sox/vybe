"use client";

import { useId, useState } from "react";

import { useTranslation } from "@workspace/i18n";
import { Label } from "@workspace/ui-web/label";
import { Switch } from "@workspace/ui-web/switch";

import { ActionDialog } from "../components/action-dialog";
import { userActions } from "../lib/mutations";

/** Same floor as the API (`hostVerificationSchema`). */
const MIN_REASON = 5;

interface HostVerificationProps {
  readonly id: string;
  readonly name: string;
  readonly verified: boolean;
  /** Only an active host can be marked; clearing the mark always works. */
  readonly canVerify: boolean;
}

/** "Verified host" switch: flipping it opens a reason dialog; the API audits the change. */
export const HostVerification = ({
  id,
  name,
  verified,
  canVerify,
}: HostVerificationProps) => {
  const { t } = useTranslation("moderation");
  const [open, setOpen] = useState(false);
  /* Fixed when the switch flips: the refresh after success must not swap the closing dialog's copy. */
  const [next, setNext] = useState(!verified);
  const switchId = useId();
  const dialog = next ? "verify" : "unverify";

  return (
    <div className="flex items-center gap-3">
      <Switch
        id={switchId}
        checked={verified}
        disabled={!verified && !canVerify}
        onCheckedChange={(checked) => {
          setNext(checked);
          setOpen(true);
        }}
      />
      <Label htmlFor={switchId} className="type-small">
        {t("users.hostVerification.label")}
      </Label>
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title={t(`users.dialogs.${dialog}.title`)}
        description={t(`users.dialogs.${dialog}.description`, { name })}
        confirmLabel={t(`users.hostVerification.${dialog}`)}
        destructive={!next}
        requireReason
        minReason={MIN_REASON}
        successMessage={t(`users.toast.${dialog}`)}
        onConfirm={(reason) => userActions.setHostVerified(id, next, reason)}
      />
    </div>
  );
};
