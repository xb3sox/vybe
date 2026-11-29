import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "communities:index.title",
  description: "communities:index.description",
});

export default function CommunitiesPage() {
  return (
    <PlaceholderPage
      title="communities:index.title"
      description="communities:index.description"
    />
  );
}
