import { ExperienceStatus } from "@workspace/shared/constants";

import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { AdminPage } from "~/modules/moderation/components/admin-page";
import { getListings } from "~/modules/moderation/lib/api";
import { oneOf, pageOf, str } from "~/modules/moderation/lib/params";
import { ListingList } from "~/modules/moderation/listings/listing-list";

import type { SearchParams } from "~/modules/moderation/lib/params";

export const generateMetadata = getMetadata({
  title: "moderation:listings.title",
  description: "moderation:listings.description",
});

export default async function AdminListingsPage(props: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await props.searchParams;
  const { t } = await getTranslation({ ns: "moderation" });

  /* `?status=all` shows every status; no value means the review queue. */
  const status =
    str(params, "status") === "all"
      ? undefined
      : (oneOf(params, "status", Object.values(ExperienceStatus)) ??
        ExperienceStatus.PENDING);
  const q = str(params, "q");

  const data = await getListings({
    page: String(pageOf(params)),
    ...(status ? { status } : {}),
    ...(q ? { q } : {}),
  });

  return (
    <AdminPage
      title={t("listings.title")}
      description={t("listings.description")}
    >
      <ListingList data={data} status={status} q={q} />
    </AdminPage>
  );
}
