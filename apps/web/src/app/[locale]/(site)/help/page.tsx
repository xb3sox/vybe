import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "pages:help.title",
  description: "pages:help.description",
});

export default function HelpPage() {
  return (
    <PlaceholderPage
      title="pages:help.title"
      description="pages:help.description"
    />
  );
}
