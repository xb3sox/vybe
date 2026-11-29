import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "host:listings.title",
  description: "host:listings.description",
});

export default function HostListingsPage() {
  return (
    <PlaceholderPage
      title="host:listings.title"
      description="host:listings.description"
    />
  );
}
