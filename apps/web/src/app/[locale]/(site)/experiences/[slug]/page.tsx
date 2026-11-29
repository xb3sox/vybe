import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "experiences:detail.title",
  description: "experiences:detail.description",
});

export default function ExperiencePage() {
  return (
    <PlaceholderPage
      title="experiences:detail.title"
      description="experiences:detail.description"
    />
  );
}
