import { getLocale, getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { getTrips } from "~/modules/bookings/lib/server";
import { TRIP_TABS, TripList } from "~/modules/bookings/trips/trip-list";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { getUi } from "~/modules/common/components/ui.server";

import type { TripTab } from "~/modules/bookings/trips/trip-list";

export const generateMetadata = getMetadata({
  title: "bookings:trips.title",
  description: "bookings:trips.description",
});

const isTab = (value: unknown): value is TripTab =>
  typeof value === "string" && (TRIP_TABS as readonly string[]).includes(value);

export default async function TripsPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ tab }, locale] = await Promise.all([
    props.searchParams,
    getLocale(),
  ]);
  const [{ t }, ui, trips] = await Promise.all([
    getTranslation({ ns: "bookings", locale }),
    getUi(locale),
    getTrips(),
  ]);

  return (
    <PageContainer>
      <PageHeader
        title={t("trips.title")}
        description={t("trips.description")}
      />
      <TripList
        trips={trips}
        tab={isTab(tab) ? tab : "upcoming"}
        locale={locale}
        ui={ui}
      />
    </PageContainer>
  );
}
