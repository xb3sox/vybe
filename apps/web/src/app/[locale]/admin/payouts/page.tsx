import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "moderation:payouts.title",
  description: "moderation:payouts.description",
});

export default function AdminPayoutsPage() {
  return (
    <PlaceholderPage
      title="moderation:payouts.title"
      description="moderation:payouts.description"
    />
  );
}
