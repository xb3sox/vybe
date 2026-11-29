import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "profile:title",
  description: "profile:description",
});

export default function ProfilePage() {
  return (
    <PlaceholderPage title="profile:title" description="profile:description" />
  );
}
