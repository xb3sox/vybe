import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "experiences:index.title",
  description: "experiences:index.description",
});

export default function ExperiencesPage() {
  return (
    <PlaceholderPage
      title="experiences:index.title"
      description="experiences:index.description"
    />
  );
}
