import { buttonVariants } from "@workspace/ui-web/button";

import { pathsConfig } from "~/config/paths";
import { getLocale, getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { PageContainer } from "~/modules/common/components/headings";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

/** Unknown, paused or removed listing: say so and offer the way back to search. */
export default async function ExperienceNotFound() {
  const locale = await getLocale();
  const { t } = await getTranslation({ ns: "experiences", locale });

  return (
    <PageContainer>
      <EmptyState
        size="lg"
        headingLevel="h2"
        title={t("detail.notFound.title")}
        description={t("detail.notFound.description")}
        action={
          <TurboLink
            href={localePath(locale, pathsConfig.experiences.index)}
            className={buttonVariants({ size: "lg" })}
          >
            {t("detail.notFound.action")}
          </TurboLink>
        }
      />
    </PageContainer>
  );
}
