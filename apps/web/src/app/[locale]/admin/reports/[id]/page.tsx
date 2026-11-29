import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { AdminPage } from "~/modules/moderation/components/admin-page";
import { BackLink } from "~/modules/moderation/components/back-link";
import { getReport } from "~/modules/moderation/lib/api";
import { ReportDetail } from "~/modules/moderation/reports/report-detail";

export const generateMetadata = getMetadata({
  title: "moderation:reports.detail.pageTitle",
});

export default async function AdminReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { t } = await getTranslation({ ns: "moderation" });
  const report = await getReport(id);

  return (
    <AdminPage
      title={t("reports.detail.pageTitle")}
      before={
        <BackLink href={pathsConfig.admin.reports}>
          {t("reports.back")}
        </BackLink>
      }
    >
      <ReportDetail report={report} />
    </AdminPage>
  );
}
