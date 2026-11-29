import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getLocale, getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { getUi } from "~/modules/common/components/ui.server";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";
import { getListings } from "~/modules/host/lib/server";
import { ListingList } from "~/modules/host/listings/listing-list";

export const generateMetadata = getMetadata({
  title: "host:listings.title",
  description: "host:listings.description",
});

export default async function HostListingsPage() {
  const locale = await getLocale();
  const [{ t }, ui, listings] = await Promise.all([
    getTranslation({ ns: "host", locale }),
    getUi(locale),
    getListings(),
  ]);

  return (
    <PageContainer>
      <PageHeader
        title={t("listings.title")}
        description={t("listings.description")}
        actions={
          <TurboLink
            href={localePath(locale, pathsConfig.host.listings.new)}
            className={buttonVariants({ className: "min-h-11" })}
          >
            <Icons.Plus aria-hidden />
            {t("listings.new")}
          </TurboLink>
        }
      />
      <ListingList listings={listings} locale={locale} ui={ui} />
    </PageContainer>
  );
}
