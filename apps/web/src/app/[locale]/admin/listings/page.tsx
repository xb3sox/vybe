import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "moderation:listings.title",
  description: "moderation:listings.description",
});

export default function AdminListingsPage() {
  return (
    <PlaceholderPage
      title="moderation:listings.title"
      description="moderation:listings.description"
    />
  );
}
