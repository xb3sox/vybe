import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "host:bookings.title",
  description: "host:bookings.description",
});

export default function HostBookingsPage() {
  return (
    <PlaceholderPage
      title="host:bookings.title"
      description="host:bookings.description"
    />
  );
}
