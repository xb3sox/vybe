import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "host:calendar.title",
  description: "host:calendar.description",
});

export default function HostCalendarPage() {
  return (
    <PlaceholderPage
      title="host:calendar.title"
      description="host:calendar.description"
    />
  );
}
