import { pathsConfig } from "~/config/paths";
import { getFreshSession } from "~/lib/auth/server";
import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { AdminPage } from "~/modules/moderation/components/admin-page";
import { BackLink } from "~/modules/moderation/components/back-link";
import { getUser } from "~/modules/moderation/lib/api";
import { UserDetail } from "~/modules/moderation/users/user-detail";

export const generateMetadata = getMetadata({
  title: "moderation:users.detail.pageTitle",
});

export default async function AdminUserPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { t } = await getTranslation({ ns: "moderation" });
  const [user, session] = await Promise.all([getUser(id), getFreshSession()]);

  return (
    <AdminPage
      title={user.name}
      before={
        <BackLink href={pathsConfig.admin.users.index}>
          {t("users.back")}
        </BackLink>
      }
    >
      <UserDetail user={user} isSelf={session?.user.id === user.id} />
    </AdminPage>
  );
}
