"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { toast } from "@workspace/ui-web/toast";

import { pathsConfig } from "~/config/paths";
import { authClient } from "~/lib/auth/client";
import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardHeader,
  SettingsCardTitle,
  SettingsCardDescription,
  SettingsCardFooter,
} from "~/modules/common/layout/dashboard/settings-card";
import { user } from "~/modules/user/lib/api";

import { RequirePassword } from "../security/require-password";

/**
 * Self-service account deletion (tombstone): the server anonymises the account
 * in one transaction and keeps the booking/payment history. Blocked, with the
 * reasons listed, while upcoming bookings or payouts still need the account.
 */
export const DeleteAccount = () => {
  const { t } = useTranslation("auth");
  const router = useRouter();
  const session = authClient.useSession();
  const userId = session.data?.user.id;

  const blockers = useQuery({
    ...user.queries.deletion.blockers(userId),
    enabled: !!userId,
  });

  const remove = useMutation({
    ...user.mutations.delete,
    onSuccess: async () => {
      toast.add({ title: t("account.delete.success"), type: "success" });
      /* The server already revoked every session; this only clears local state. */
      await authClient.signOut().catch(() => undefined);
      router.replace(pathsConfig.index);
      router.refresh();
    },
  });

  const reasons = blockers.data?.blockers ?? [];
  const isBlocked = reasons.length > 0;

  return (
    <SettingsCard variant="destructive">
      <SettingsCardHeader>
        <SettingsCardTitle>{t("account.delete.title")}</SettingsCardTitle>
        <SettingsCardDescription>
          {t("account.delete.available")}
        </SettingsCardDescription>
      </SettingsCardHeader>

      {isBlocked && (
        <SettingsCardContent>
          <p className="text-sm font-medium">
            {t("account.delete.blocked.title")}
          </p>
          <ul className="text-muted-foreground mt-2 list-disc space-y-1 ps-5 text-sm">
            {reasons.map((reason) => (
              <li key={reason}>{t(`account.delete.blocked.${reason}`)}</li>
            ))}
          </ul>
        </SettingsCardContent>
      )}

      <SettingsCardFooter>
        <RequirePassword
          title={t("account.delete.title")}
          description={t("account.delete.confirm")}
          cta={t("account.delete.cta")}
          render={
            <Button
              size="sm"
              className="ms-auto"
              variant="destructive"
              disabled={!userId || blockers.isPending || isBlocked}
            >
              {t("account.delete.cta")}
            </Button>
          }
          onConfirm={async ({ password }) => {
            await remove.mutateAsync(password);
          }}
        />
      </SettingsCardFooter>
    </SettingsCard>
  );
};
