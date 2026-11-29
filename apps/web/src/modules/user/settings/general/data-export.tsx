"use client";

import { useMutation } from "@tanstack/react-query";

import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { toast } from "@workspace/ui-web/toast";

import {
  SettingsCard,
  SettingsCardDescription,
  SettingsCardFooter,
  SettingsCardHeader,
  SettingsCardTitle,
} from "~/modules/common/layout/dashboard/settings-card";
import { user } from "~/modules/user/lib/api";

import { RequirePassword } from "../security/require-password";

/** Saves the JSON the API returned as a file (no data ever leaves the browser). */
const download = (data: unknown) => {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `vybe-data-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
};

/** "Download my data" (PDPL right of access). Re-authenticated and rate-limited by the API. */
export const DataExport = () => {
  const { t } = useTranslation("auth");

  const exportData = useMutation({
    ...user.mutations.export,
    onSuccess: (data) => {
      download(data);
      toast.add({ title: t("account.export.success"), type: "success" });
    },
  });

  return (
    <SettingsCard>
      <SettingsCardHeader>
        <SettingsCardTitle>{t("account.export.title")}</SettingsCardTitle>
        <SettingsCardDescription>
          {t("account.export.description")}
        </SettingsCardDescription>
      </SettingsCardHeader>

      <SettingsCardFooter>
        <RequirePassword
          title={t("account.export.title")}
          description={t("account.export.confirm")}
          cta={t("account.export.cta")}
          render={
            <Button size="sm" className="ms-auto" variant="outline">
              {t("account.export.cta")}
            </Button>
          }
          onConfirm={async ({ password }) => {
            await exportData.mutateAsync(password);
          }}
        />
      </SettingsCardFooter>
    </SettingsCard>
  );
};
