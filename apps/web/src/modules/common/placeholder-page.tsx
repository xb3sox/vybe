import { getTranslation } from "~/lib/i18n";
import {
  Section,
  SectionBadge,
  SectionDescription,
  SectionHeader,
  SectionTitle,
} from "~/modules/common/layout/section";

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
    <Section>
      <SectionHeader>
        <SectionBadge>{t("shell:placeholder.badge")}</SectionBadge>
        <SectionTitle as="h1">{t(title) as string}</SectionTitle>
        <SectionDescription>{t(description) as string}</SectionDescription>
      </SectionHeader>
      <p className="text-muted-foreground text-sm">
        {t("shell:placeholder.note")}
      </p>
    </Section>
  );
};
