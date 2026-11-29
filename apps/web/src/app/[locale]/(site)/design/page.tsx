import { getMetadata } from "~/lib/metadata";
import { StyleGuide } from "~/modules/common/design/style-guide";

import type { Metadata } from "next";

/** Internal style guide for feature agents. Kept out of search engines and the sitemap. */
export const generateMetadata = async (props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> => ({
  ...(await getMetadata({
    title: "shell:design.title",
    description: "shell:design.description",
  })(props)),
  robots: { index: false, follow: false },
});

export default function DesignPage() {
  return <StyleGuide />;
}
