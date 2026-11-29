import { UserRole } from "@workspace/shared/constants";

import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { AdminPage } from "~/modules/moderation/components/admin-page";
import { getUsers } from "~/modules/moderation/lib/api";
import { oneOf, pageOf, str } from "~/modules/moderation/lib/params";
import { UserList } from "~/modules/moderation/users/user-list";

import type { SearchParams } from "~/modules/moderation/lib/params";

export const generateMetadata = getMetadata({
  title: "moderation:users.title",
  description: "moderation:users.description",
});

export default async function AdminUsersPage(props: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await props.searchParams;
  const { t } = await getTranslation({ ns: "moderation" });

  const q = str(params, "q");
  const role = oneOf(params, "role", Object.values(UserRole));
  const suspended = oneOf(params, "suspended", ["true", "false"] as const);

  const data = await getUsers({
    page: String(pageOf(params)),
    ...(q ? { q } : {}),
    ...(role ? { role } : {}),
    ...(suspended ? { suspended } : {}),
  });

  return (
    <AdminPage title={t("users.title")} description={t("users.description")}>
      <UserList data={data} q={q} role={role} suspended={suspended} />
    </AdminPage>
  );
}
