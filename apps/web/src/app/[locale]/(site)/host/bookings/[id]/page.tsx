import { notFound } from "next/navigation";

import { getLocale } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { PageContainer } from "~/modules/common/components/headings";
import { getUi } from "~/modules/common/components/ui.server";
import { BookingDetail } from "~/modules/host/bookings/booking-detail";
import { getBooking } from "~/modules/host/lib/server";

export const generateMetadata = getMetadata({
  title: "host:bookings.detail.title",
  description: "host:bookings.description",
});

export default async function HostBookingPage(props: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, locale] = await Promise.all([props.params, getLocale()]);
  const [booking, ui] = await Promise.all([getBooking(id), getUi(locale)]);

  /* Not on one of your listings, or unknown: the API answers 404 either way. */
  if (!booking) notFound();

  return (
    <PageContainer>
      <BookingDetail booking={booking} locale={locale} ui={ui} />
    </PageContainer>
  );
}
