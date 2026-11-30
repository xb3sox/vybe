import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { AdminPage } from "~/modules/moderation/components/admin-page";
import { FilterTabs } from "~/modules/moderation/components/filter-tabs";
import {
  getOpsCharges,
  getOpsEmails,
  getOpsJobs,
  getOpsRefunds,
  getOpsSummary,
} from "~/modules/moderation/lib/api";
import { hrefWith, oneOf, pageOf } from "~/modules/moderation/lib/params";
import {
  EmailOutboxList,
  JobRunList,
} from "~/modules/moderation/operations/background-lists";
import { OPS_TABS } from "~/modules/moderation/operations/ops-shared";
import {
  ChargeReviewList,
  RefundReviewList,
} from "~/modules/moderation/operations/review-lists";

import type { SearchParams } from "~/modules/moderation/lib/params";
import type { OpsTab } from "~/modules/moderation/operations/ops-shared";

export const generateMetadata = getMetadata({
  title: "moderation:ops.title",
  description: "moderation:ops.description",
});

const EMAIL_STATUSES = ["FAILED", "PENDING"] as const;

/** One list per tab: refunds + charges needing review, job runs, email outbox. */
export default async function AdminOperationsPage(props: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await props.searchParams;
  const { t } = await getTranslation({ ns: "moderation" });
  const tab: OpsTab = oneOf(params, "tab", OPS_TABS) ?? "refunds";
  const page = String(pageOf(params));
  const emailStatus = oneOf(params, "status", EMAIL_STATUSES) ?? "FAILED";

  const summary = await getOpsSummary();
  const counts: Partial<Record<OpsTab, number>> = {
    refunds: summary.refunds,
    charges: summary.charges,
    emails: summary.emails.failed,
  };
  const tabs = OPS_TABS.map((key) => ({
    key,
    label: t(`ops.tabs.${key}`),
    href: hrefWith(pathsConfig.admin.operations, { tab: key }),
    active: tab === key,
    count: counts[key],
  }));

  const list = async () => {
    switch (tab) {
      case "charges":
        return <ChargeReviewList data={await getOpsCharges({ page })} />;
      case "jobs":
        return <JobRunList data={await getOpsJobs({ page })} />;
      case "emails":
        return (
          <EmailOutboxList
            data={await getOpsEmails({ page, status: emailStatus })}
            status={emailStatus}
            counts={summary.emails}
          />
        );
      default:
        return <RefundReviewList data={await getOpsRefunds({ page })} />;
    }
  };

  return (
    <AdminPage title={t("ops.title")} description={t("ops.description")}>
      <FilterTabs label={t("ops.tabsLabel")} tabs={tabs} />
      {await list()}
    </AdminPage>
  );
}
