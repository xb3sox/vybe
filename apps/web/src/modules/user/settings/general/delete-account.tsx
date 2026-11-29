"use client";

import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";

import {
  SettingsCard,
  SettingsCardHeader,
  SettingsCardTitle,
  SettingsCardDescription,
  SettingsCardFooter,
} from "~/modules/common/layout/dashboard/settings-card";

/**
 * Self-service deletion is disabled: bookings and payments keep the user row
 * (ON DELETE RESTRICT), so Better Auth's hard delete cannot complete.
 * TODO(tombstone): replace with an atomic server operation that anonymizes
 * the user, sets `deletedAt` and revokes every session.
 */
export const DeleteAccount = () => {
  const { t } = useTranslation("auth");

  return (
    <SettingsCard variant="destructive">
      <SettingsCardHeader>
        <SettingsCardTitle>{t("account.delete.title")}</SettingsCardTitle>
        <SettingsCardDescription>
          {t("account.delete.unavailable")}
        </SettingsCardDescription>
      </SettingsCardHeader>

      <SettingsCardFooter>
        <Button size="sm" className="ms-auto" variant="destructive" disabled>
          {t("account.delete.cta")}
        </Button>
      </SettingsCardFooter>
    </SettingsCard>
  );
};
