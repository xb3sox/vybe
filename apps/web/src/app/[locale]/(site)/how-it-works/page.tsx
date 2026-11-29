import { pathsConfig } from "~/config/paths";
import { getLocale } from "~/lib/i18n";
import { HowItWorksView } from "~/modules/pages/how-it-works/how-view";
import { getStaticMetadata } from "~/modules/pages/lib/metadata";

export const generateMetadata = getStaticMetadata(
  "howItWorks",
  pathsConfig.marketing.howItWorks,
);

export default async function HowItWorksPage() {
  return <HowItWorksView locale={await getLocale()} />;
}
