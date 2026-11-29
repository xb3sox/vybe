import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "pages:trust.title",
  description: "pages:trust.description",
});

export default function TrustPage() {
  return (
    <PlaceholderPage
      title="pages:trust.title"
      description="pages:trust.description"
    />
  );
}
