import { notFound } from "next/navigation";

import { getLocale } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { getTrip } from "~/modules/bookings/lib/server";
import { TripDetail } from "~/modules/bookings/trip/trip-detail";
import { PageContainer } from "~/modules/common/components/headings";
import { getUi } from "~/modules/common/components/ui.server";

export const generateMetadata = getMetadata({
  title: "bookings:trip.title",
  description: "bookings:trips.description",
});

export default async function TripPage(props: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, locale] = await Promise.all([props.params, getLocale()]);
  const [trip, ui] = await Promise.all([getTrip(id), getUi(locale)]);

  /* Not yours or unknown: the API answers 404 either way. */
  if (!trip) notFound();

  return (
    <PageContainer>
      <TripDetail trip={trip} locale={locale} ui={ui} />
    </PageContainer>
  );
}
