import { ReportStatus, ReportTargetType } from "@workspace/shared/constants";

import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { AdminPage } from "~/modules/moderation/components/admin-page";
import { getReports } from "~/modules/moderation/lib/api";
import { oneOf, pageOf } from "~/modules/moderation/lib/params";
import { ReportList } from "~/modules/moderation/reports/report-list";

import type { SearchParams } from "~/modules/moderation/lib/params";

export const generateMetadata = getMetadata({
  title: "moderation:reports.title",
  description: "moderation:reports.description",
});

export default async function AdminReportsPage(props: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await props.searchParams;
  const { t } = await getTranslation({ ns: "moderation" });

  const status =
    oneOf(params, "status", Object.values(ReportStatus)) ?? ReportStatus.OPEN;
  const targetType = oneOf(
    params,
    "targetType",
    Object.values(ReportTargetType),
  );

  const data = await getReports({
    page: String(pageOf(params)),
    status,
    ...(targetType ? { targetType } : {}),
  });

  return (
    <AdminPage
      title={t("reports.title")}
      description={t("reports.description")}
    >
      <ReportList data={data} status={status} targetType={targetType} />
    </AdminPage>
  );
}
