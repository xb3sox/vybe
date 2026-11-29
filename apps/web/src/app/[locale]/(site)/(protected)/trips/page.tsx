import { getMetadata } from "~/lib/metadata";
import { PlaceholderPage } from "~/modules/common/placeholder-page";

export const generateMetadata = getMetadata({
  title: "bookings:trips.title",
  description: "bookings:trips.description",
});

export default function TripsPage() {
  return (
    <PlaceholderPage
      title="bookings:trips.title"
      description="bookings:trips.description"
    />
  );
}
