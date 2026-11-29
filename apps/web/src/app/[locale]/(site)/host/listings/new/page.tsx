import { getLocale } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { WizardPage } from "~/modules/host/wizard/wizard-page";

export const generateMetadata = getMetadata({
  title: "host:newListing.title",
  description: "host:newListing.description",
});

export default async function NewListingPage() {
  return <WizardPage listing={null} locale={await getLocale()} />;
}
