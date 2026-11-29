import { requireSession } from "~/lib/auth/guards";
import { getMetadata } from "~/lib/metadata";
import { EditBio } from "~/modules/profile/edit-bio";
import { DataExport } from "~/modules/user/settings/general/data-export";
import { DeleteAccount } from "~/modules/user/settings/general/delete-account";
import { EditAvatar } from "~/modules/user/settings/general/edit-avatar";
import { EditName } from "~/modules/user/settings/general/edit-name";
import { LanguageSwitcher } from "~/modules/user/settings/general/language-switcher";

export const generateMetadata = getMetadata({
  title: "auth:account.settings.title",
  description: "auth:account.settings.header.description",
});

export default async function SettingsPage() {
  const { user } = await requireSession();

  return (
    <>
      <EditAvatar user={user} />
      <EditName user={user} />
      <EditBio userId={user.id} bio={user.bio ?? null} />
      <LanguageSwitcher />
      <DataExport />
      <DeleteAccount />
    </>
  );
}
