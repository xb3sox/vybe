import { PayoutStatus } from "@workspace/shared/constants";

import { getFreshSession } from "~/lib/auth/server";
import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { AdminPage } from "~/modules/moderation/components/admin-page";
import { getPayouts } from "~/modules/moderation/lib/api";
import { oneOf, pageOf } from "~/modules/moderation/lib/params";
import { PayoutList } from "~/modules/moderation/payouts/payout-list";

import type { SearchParams } from "~/modules/moderation/lib/params";

export const generateMetadata = getMetadata({
  title: "moderation:payouts.title",
  description: "moderation:payouts.description",
});

export default async function AdminPayoutsPage(props: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await props.searchParams;
  const { t } = await getTranslation({ ns: "moderation" });
  const status =
    oneOf(params, "status", Object.values(PayoutStatus)) ??
    PayoutStatus.PENDING;

  const [data, session] = await Promise.all([
    getPayouts({ page: String(pageOf(params)), status }),
    getFreshSession(),
  ]);

  return (
    <AdminPage
      title={t("payouts.title")}
      description={t("payouts.description")}
    >
      <PayoutList
        data={data}
        status={status}
        currentUserId={session?.user.id ?? ""}
      />
    </AdminPage>
  );
}
