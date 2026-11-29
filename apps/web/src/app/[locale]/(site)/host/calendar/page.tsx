import { addDays, isDay, localDayOf } from "@workspace/api/lib/host";
import { formatDate } from "@workspace/i18n";
import { ExperienceStatus } from "@workspace/shared/constants";

import { getLocale, getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { AddSessions } from "~/modules/host/calendar/add-sessions";
import {
  CALENDAR_DAYS,
  CalendarView,
} from "~/modules/host/calendar/calendar-view";
import { titleOf } from "~/modules/host/lib/format";
import { getListings, getSlots } from "~/modules/host/lib/server";

export const generateMetadata = getMetadata({
  title: "host:calendar.title",
  description: "host:calendar.description",
});

/** 2023-01-01 was a Sunday: seven days from it give Sunday-first weekday names. */
const weekdayNames = (locale: string) =>
  Array.from({ length: 7 }, (_, index) =>
    formatDate(`2023-01-0${index + 1}T09:00:00.000Z`, {
      locale,
      dateStyle: undefined,
      weekday: "short",
    }),
  );

export default async function HostCalendarPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, locale] = await Promise.all([props.searchParams, getLocale()]);
  const today = localDayOf(new Date());
  const from =
    typeof query.from === "string" && isDay(query.from) && query.from > today
      ? query.from
      : today;
  const listingId =
    typeof query.listing === "string" ? query.listing : undefined;

  const [{ t }, listings, slots] = await Promise.all([
    getTranslation({ ns: "host", locale }),
    getListings(),
    getSlots({
      from,
      to: addDays(from, CALENDAR_DAYS - 1),
      ...(listingId ? { experienceId: listingId } : {}),
    }),
  ]);
  const schedulable = listings
    .filter((listing) => listing.status !== ExperienceStatus.ARCHIVED)
    .map((listing) => ({
      id: listing.id,
      title: titleOf(listing, locale),
    }));
  const names = weekdayNames(locale);

  return (
    <PageContainer>
      <PageHeader
        title={t("calendar.title")}
        description={t("calendar.description")}
        actions={
          schedulable.length > 0 && (
            <AddSessions
              listings={schedulable}
              defaultListingId={
                schedulable.some((listing) => listing.id === listingId)
                  ? listingId
                  : undefined
              }
              today={today}
              locale={locale}
              weekdayNames={names}
            />
          )
        }
      />
      <CalendarView
        slots={slots}
        from={from}
        today={today}
        locale={locale}
        listingId={listingId}
        weekdayNames={names}
      />
    </PageContainer>
  );
}
