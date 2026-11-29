import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "host:becomeAHost.title",
  description: "host:becomeAHost.description",
});

export default function BecomeAHostPage() {
  return (
    <PlaceholderPage
      title="host:becomeAHost.title"
      description="host:becomeAHost.description"
    />
  );
}
