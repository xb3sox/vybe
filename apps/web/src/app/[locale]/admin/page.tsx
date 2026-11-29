import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { AdminPage } from "~/modules/moderation/components/admin-page";
import { getOverview } from "~/modules/moderation/lib/api";
import { OverviewContent } from "~/modules/moderation/overview/overview";

export const generateMetadata = getMetadata({
  title: "moderation:overview.title",
  description: "moderation:overview.description",
});

export default async function AdminOverviewPage() {
  const { t } = await getTranslation({ ns: "moderation" });
  const data = await getOverview();

  return (
    <AdminPage
      title={t("overview.title")}
      description={t("overview.description")}
    >
      <OverviewContent data={data} />
    </AdminPage>
  );
}
