import { pathsConfig } from "~/config/paths";
import { getLocale, getTranslation } from "~/lib/i18n";
import { getPageMetadata } from "~/modules/experiences/lib/seo";
import { HelpView } from "~/modules/pages/help/help-view";

import type { Metadata } from "next";

export const generateMetadata = async (props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> => {
  const { locale } = await props.params;
  const { t } = await getTranslation({ ns: "help", locale });

  return getPageMetadata({
    locale,
    path: pathsConfig.marketing.help,
    title: t("seoTitle"),
    description: t("description"),
  });
};

export default async function HelpPage() {
  return <HelpView locale={await getLocale()} />;
}
