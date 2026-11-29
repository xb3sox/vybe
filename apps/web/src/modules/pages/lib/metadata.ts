import { getTranslation } from "~/lib/i18n";
import { getPageMetadata } from "~/modules/experiences/lib/seo";

import type { Metadata } from "next";

type Page = "howItWorks" | "trust" | "contact";

/** Title, description, canonical and hreflang for a static page of the `pages` namespace. */
export const getStaticMetadata =
  (page: Page, path: string) =>
  async (props: { params: Promise<{ locale: string }> }): Promise<Metadata> => {
    const { locale } = await props.params;
    const { t } = await getTranslation({ ns: "pages", locale });

    return getPageMetadata({
      locale,
      path,
      title: t(`${page}.seoTitle`),
      description: t(`${page}.description`),
    });
  };
