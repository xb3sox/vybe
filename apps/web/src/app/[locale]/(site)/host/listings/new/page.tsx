import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "host:newListing.title",
  description: "host:newListing.description",
});

export default function HostNewListingPage() {
  return (
    <PlaceholderPage
      title="host:newListing.title"
      description="host:newListing.description"
    />
  );
}
