import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "communities:detail.title",
  description: "communities:detail.description",
});

export default function CommunityPage() {
  return (
    <PlaceholderPage
      title="communities:detail.title"
      description="communities:detail.description"
    />
  );
}
