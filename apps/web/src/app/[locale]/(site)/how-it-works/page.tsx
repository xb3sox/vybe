import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "pages:howItWorks.title",
  description: "pages:howItWorks.description",
});

export default function HowItWorksPage() {
  return (
    <PlaceholderPage
      title="pages:howItWorks.title"
      description="pages:howItWorks.description"
    />
  );
}
