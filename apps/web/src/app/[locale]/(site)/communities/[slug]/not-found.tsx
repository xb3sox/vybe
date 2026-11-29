import { buttonVariants } from "@workspace/ui-web/button";

import { pathsConfig } from "~/config/paths";
import { getLocale, getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { PageContainer } from "~/modules/common/components/headings";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

/** Unknown or removed community: say so and offer the way back to the list. */
export default async function CommunityNotFound() {
  const locale = await getLocale();
  const { t } = await getTranslation({ ns: "communities", locale });

  return (
    <PageContainer>
      <EmptyState
        size="lg"
        headingLevel="h2"
        title={t("detail.notFound.title")}
        description={t("detail.notFound.body")}
        action={
          <TurboLink
            href={localePath(locale, pathsConfig.communities.index)}
            className={buttonVariants({ size: "lg" })}
          >
            {t("detail.notFound.action")}
          </TurboLink>
        }
      />
    </PageContainer>
  );
}
