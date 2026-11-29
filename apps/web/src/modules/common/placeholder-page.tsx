import { getTranslation } from "~/lib/i18n";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";

import type { TranslationKey } from "@workspace/i18n";

interface PlaceholderPageProps {
  readonly title: TranslationKey;
  readonly description: TranslationKey;
}

/** Foundation placeholder: feature agents replace the page body with the real UI. */
export const PlaceholderPage = async ({
  title,
  description,
}: PlaceholderPageProps) => {
  const { t } = await getTranslation();

  return (
    <PageContainer>
      <PageHeader
        title={t(title) as string}
        description={t(description) as string}
        after={
          <p className="type-small text-muted-foreground">
            {t("shell:placeholder.note")}
          </p>
        }
      />
    </PageContainer>
  );
};
