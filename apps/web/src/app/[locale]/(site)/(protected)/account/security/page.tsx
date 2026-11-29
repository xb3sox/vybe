import { Alert, AlertDescription, AlertTitle } from "@workspace/ui-web/alert";

import { authConfig } from "~/config/auth";
import { requireSession } from "~/lib/auth/guards";
import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { EditEmail } from "~/modules/user/settings/general/edit-email";
import { Accounts } from "~/modules/user/settings/security/accounts";
import { EditPassword } from "~/modules/user/settings/security/edit-password";
import { Passkeys } from "~/modules/user/settings/security/passkeys";
import { Sessions } from "~/modules/user/settings/security/sessions";
import { TwoFactorAuthentication } from "~/modules/user/settings/security/two-factor/two-factor";

export const generateMetadata = getMetadata({
  title: "auth:account.settings.security.title",
  description: "auth:account.settings.security.description",
});

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ required?: string }>;
}) {
  const { user } = await requireSession();
  const { required } = await searchParams;
  const { t } = await getTranslation({ ns: "auth" });
  /* Sent here by the admin guard: admins must enrol in two-factor first. */
  const mustEnrol = required === "admin-2fa" && !user.twoFactorEnabled;

  return (
    <>
      {mustEnrol && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>{t("account.adminTwoFactor.title")}</AlertTitle>
          <AlertDescription>
            {t("account.adminTwoFactor.description")}
          </AlertDescription>
        </Alert>
      )}
      <EditEmail user={user} />
      <EditPassword />
      <Accounts />
      {authConfig.providers.passkey && <Passkeys />}
      <TwoFactorAuthentication />
      <Sessions />
    </>
  );
}
