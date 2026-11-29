import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "messages:title",
  description: "messages:description",
});

export default function MessagesPage() {
  return (
    <PlaceholderPage
      title="messages:title"
      description="messages:description"
    />
  );
}
