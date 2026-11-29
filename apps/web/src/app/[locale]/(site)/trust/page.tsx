import { pathsConfig } from "~/config/paths";
import { getLocale } from "~/lib/i18n";
import { getStaticMetadata } from "~/modules/pages/lib/metadata";
import { TrustView } from "~/modules/pages/trust/trust-view";

export const generateMetadata = getStaticMetadata(
  "trust",
  pathsConfig.marketing.trust,
);

export default async function TrustPage() {
  return <TrustView locale={await getLocale()} />;
}
