import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "moderation:reports.title",
  description: "moderation:reports.description",
});

export default function AdminReportsPage() {
  return (
    <PlaceholderPage
      title="moderation:reports.title"
      description="moderation:reports.description"
    />
  );
}
