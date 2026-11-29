import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { AuditList } from "~/modules/moderation/audit/audit-list";
import { AdminPage } from "~/modules/moderation/components/admin-page";
import { getAudit } from "~/modules/moderation/lib/api";
import { pageOf, str } from "~/modules/moderation/lib/params";

import type { SearchParams } from "~/modules/moderation/lib/params";

export const generateMetadata = getMetadata({
  title: "moderation:audit.title",
  description: "moderation:audit.description",
});

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const dateParam = (params: SearchParams, key: string) => {
  const value = str(params, key);

  return value && DATE.test(value) ? value : undefined;
};

export default async function AdminAuditPage(props: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await props.searchParams;
  const { t } = await getTranslation({ ns: "moderation" });

  const filters = {
    actor: str(params, "actor"),
    action: str(params, "action"),
    targetType: str(params, "targetType"),
    targetId: str(params, "targetId"),
    from: dateParam(params, "from"),
    to: dateParam(params, "to"),
  };

  const data = await getAudit({
    page: String(pageOf(params)),
    ...Object.fromEntries(
      Object.entries(filters).filter(([, value]) => value !== undefined),
    ),
  });

  return (
    <AdminPage title={t("audit.title")} description={t("audit.description")}>
      <AuditList data={data} filters={filters} />
    </AdminPage>
  );
}
