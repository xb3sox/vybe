import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "host:index.title",
  description: "host:index.description",
});

export default function HostPage() {
  return (
    <PlaceholderPage
      title="host:index.title"
      description="host:index.description"
    />
  );
}
