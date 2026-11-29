import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "host:earnings.title",
  description: "host:earnings.description",
});

export default function HostEarningsPage() {
  return (
    <PlaceholderPage
      title="host:earnings.title"
      description="host:earnings.description"
    />
  );
}
