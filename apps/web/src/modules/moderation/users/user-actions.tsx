"use client";

import { useState } from "react";

import { useTranslation } from "@workspace/i18n";
import { UserRole } from "@workspace/shared/constants";
import { Icons } from "@workspace/ui-web/icons";
import { Label } from "@workspace/ui-web/label";

import { ActionDialog } from "../components/action-dialog";
import { userActions } from "../lib/mutations";
import { HostVerification } from "./host-verification";

interface UserActionsProps {
  readonly id: string;
  readonly name: string;
  readonly role: UserRole;
  readonly banned: boolean;
  readonly isSelf: boolean;
  readonly isDeleted: boolean;
  readonly hostVerified: boolean;
}

const ROLES = [UserRole.GUEST, UserRole.HOST, UserRole.ADMIN] as const;

/** Radios + the explicit ADMIN confirmation live inside the role dialog. */
const RoleAction = ({
  id,
  name,
  current,
}: {
  readonly id: string;
  readonly name: string;
  readonly current: UserRole;
}) => {
  const { t } = useTranslation("moderation");
  const [role, setRole] = useState<UserRole>(current);
  const [confirmAdmin, setConfirmAdmin] = useState(false);

  const grantsAdmin = role === UserRole.ADMIN && current !== UserRole.ADMIN;
  const valid = role !== current && (!grantsAdmin || confirmAdmin);

  return (
    <ActionDialog
      triggerLabel={t("users.actions.changeRole")}
      triggerIcon={<Icons.UsersRound />}
      title={t("users.dialogs.role.title")}
      description={t("users.dialogs.role.description", { name })}
      confirmLabel={t("users.actions.changeRole")}
      valid={valid}
      successMessage={t("users.toast.roleChanged")}
      onConfirm={() => userActions.setRole(id, role, confirmAdmin)}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="type-small text-muted-foreground mb-1">
          {t("users.dialogs.role.label")}
        </legend>
        {ROLES.map((option) => (
          <label
            key={option}
            className="has-checked:border-primary has-checked:bg-accent flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2"
          >
            <input
              type="radio"
              name="role"
              value={option}
              checked={role === option}
              onChange={() => setRole(option)}
              className="accent-primary size-4"
            />
            <span className="type-small">
              {t(`labels.role.${option}`)}
              {option === current && ` (${t("users.dialogs.role.current")})`}
            </span>
          </label>
        ))}
      </fieldset>
      {grantsAdmin && (
        <div className="bg-destructive/10 flex items-start gap-3 rounded-lg p-3">
          <input
            id="confirm-admin"
            type="checkbox"
            checked={confirmAdmin}
            onChange={(event) => setConfirmAdmin(event.target.checked)}
            className="accent-primary mt-0.5 size-5 shrink-0"
          />
          <Label
            htmlFor="confirm-admin"
            className="type-small text-destructive leading-snug"
          >
            {t("users.dialogs.role.confirmAdmin")}
          </Label>
        </div>
      )}
    </ActionDialog>
  );
};

export const UserActions = ({
  id,
  name,
  role,
  banned,
  isSelf,
  isDeleted,
  hostVerified,
}: UserActionsProps) => {
  const { t } = useTranslation("moderation");

  if (isDeleted) {
    return (
      <p className="type-small text-muted-foreground">
        {t("users.actions.deleted")}
      </p>
    );
  }

  const isHost = role === UserRole.HOST;

  return (
    <div className="flex flex-col gap-4">
      {(isHost || hostVerified) && (
        <HostVerification
          id={id}
          name={name}
          verified={hostVerified}
          canVerify={isHost && !banned}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <RoleAction id={id} name={name} current={role} />
        {!isSelf && !banned && (
          <ActionDialog
            triggerLabel={t("users.actions.suspend")}
            triggerIcon={<Icons.Ban />}
            title={t("users.dialogs.suspend.title")}
            description={t("users.dialogs.suspend.description", { name })}
            confirmLabel={t("users.actions.suspend")}
            destructive
            requireReason
            successMessage={t("users.toast.suspended")}
            onConfirm={(reason) => userActions.suspend(id, reason)}
          />
        )}
        {banned && (
          <ActionDialog
            triggerLabel={t("users.actions.restore")}
            triggerIcon={<Icons.CheckCircle2 />}
            title={t("users.dialogs.restore.title")}
            description={t("users.dialogs.restore.description", { name })}
            confirmLabel={t("users.actions.restore")}
            successMessage={t("users.toast.restored")}
            onConfirm={() => userActions.restore(id)}
          />
        )}
        <ActionDialog
          triggerLabel={t("users.actions.revokeSessions")}
          triggerIcon={<Icons.EyeOff />}
          title={t("users.dialogs.revoke.title")}
          description={t("users.dialogs.revoke.description", { name })}
          confirmLabel={t("users.actions.revokeSessions")}
          destructive
          requireReason
          successMessage={t("users.toast.revoked")}
          onConfirm={(reason) => userActions.revokeSessions(id, reason)}
        />
        {!isSelf && role !== UserRole.ADMIN && (
          <ActionDialog
            triggerLabel={t("users.actions.delete")}
            triggerIcon={<Icons.Trash />}
            title={t("users.dialogs.delete.title")}
            description={t("users.dialogs.delete.description", { name })}
            confirmLabel={t("users.actions.delete")}
            destructive
            requireReason
            successMessage={t("users.toast.deleted")}
            onConfirm={(reason) => userActions.delete(id, reason)}
          />
        )}
      </div>
    </div>
  );
};
