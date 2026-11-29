import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { AdminPage } from "~/modules/moderation/components/admin-page";
import { BackLink } from "~/modules/moderation/components/back-link";
import { getListing } from "~/modules/moderation/lib/api";
import { pick } from "~/modules/moderation/lib/format";
import { ListingDetail } from "~/modules/moderation/listings/listing-detail";

export const generateMetadata = getMetadata({
  title: "moderation:listings.detail.pageTitle",
});

export default async function AdminListingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const listing = await getListing(id);

  return (
    <AdminPage
      title={pick(i18n.language, listing.titleAr, listing.titleEn)}
      before={
        <BackLink href={pathsConfig.admin.listings}>
          {t("listings.back")}
        </BackLink>
      }
    >
      <ListingDetail listing={listing} />
    </AdminPage>
  );
}
