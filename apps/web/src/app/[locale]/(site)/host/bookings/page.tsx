import { HostBookingsTab } from "@workspace/api/lib/host";

import { getLocale, getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { getUi } from "~/modules/common/components/ui.server";
import {
  BOOKING_TABS,
  BookingList,
} from "~/modules/host/bookings/booking-list";
import { getBookings } from "~/modules/host/lib/server";

export const generateMetadata = getMetadata({
  title: "host:bookings.title",
  description: "host:bookings.description",
});

const isTab = (value: unknown): value is HostBookingsTab =>
  typeof value === "string" &&
  (BOOKING_TABS as readonly string[]).includes(value);

export default async function HostBookingsPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, locale] = await Promise.all([props.searchParams, getLocale()]);
  const tab = isTab(query.tab) ? query.tab : HostBookingsTab.UPCOMING;
  const [{ t }, ui, bookings] = await Promise.all([
    getTranslation({ ns: "host", locale }),
    getUi(locale),
    getBookings(tab),
  ]);

  return (
    <PageContainer>
      <PageHeader
        title={t("bookings.title")}
        description={t("bookings.description")}
      />
      <BookingList bookings={bookings} tab={tab} locale={locale} ui={ui} />
    </PageContainer>
  );
}
