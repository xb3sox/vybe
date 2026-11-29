import { formatDate, formatMoney, formatTime } from "@workspace/i18n";
import { getCityLabel } from "@workspace/api/lib/experiences";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { ImagePlaceholder } from "~/modules/common/components/image-placeholder";
import { StatusBadge } from "~/modules/common/components/status-badge";
import { TurboLink } from "~/modules/common/turbo-link";

import type { TripsData } from "../lib/server";
import type { BookingStatus } from "@workspace/shared/constants";
import type { UiLabels } from "~/modules/common/components/ui-labels";

export const TRIP_TABS = ["upcoming", "past", "cancelled"] as const;
export type TripTab = (typeof TRIP_TABS)[number];

type Trip = TripsData["upcoming"][number];

const TripCard = ({
  trip,
  locale,
  ui,
  guestsLabel,
}: {
  trip: Trip;
  locale: string;
  ui: UiLabels;
  guestsLabel: string;
}) => (
  <li>
    <TurboLink
      href={pathsConfig.trip(trip.id)}
      className="bg-card hover:bg-accent/40 flex gap-4 rounded-xl border p-3 transition-colors duration-150 md:p-4"
    >
      <ImagePlaceholder
        seed={trip.experienceSlug}
        label={ui.image.placeholder}
        className="size-20 shrink-0 rounded-lg md:size-24"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="type-title text-foreground line-clamp-2">
            {locale === "ar" ? trip.titleAr : trip.titleEn}
          </h3>
          <StatusBadge
            ui={ui}
            kind="booking"
            status={trip.status as BookingStatus}
          />
        </div>
        <p className="type-small text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <Icons.CalendarDays aria-hidden className="size-4" />
            {formatDate(trip.startsAt, {
              locale,
              timeZone: trip.timezone,
              dateStyle: "medium",
            })}
            {" · "}
            {formatTime(trip.startsAt, { locale, timeZone: trip.timezone })}
          </span>
          <span className="inline-flex items-center gap-1">
            <Icons.MapPin aria-hidden className="size-4" />
            {getCityLabel(trip.city, locale)}
          </span>
        </p>
        <p className="type-small text-muted-foreground flex items-center justify-between gap-2">
          <span>{guestsLabel}</span>
          <span className="type-numeric text-foreground font-medium">
            {formatMoney(trip.totalHalalas, {
              locale,
              currency: trip.currency,
            })}
          </span>
        </p>
      </div>
    </TurboLink>
  </li>
);

/** Upcoming / past / cancelled trips, one tab at a time (tabs are links: shareable, no JS). */
export const TripList = async ({
  trips,
  tab,
  locale,
  ui,
}: {
  trips: TripsData;
  tab: TripTab;
  locale: string;
  ui: UiLabels;
}) => {
  const { t } = await getTranslation({ ns: "bookings", locale });
  const items = trips[tab];

  return (
    <div className="flex flex-col gap-6">
      <nav
        aria-label={t("trips.tabs.label")}
        className="bg-secondary flex w-full gap-1 rounded-lg p-1 sm:w-fit"
      >
        {TRIP_TABS.map((key) => (
          <TurboLink
            key={key}
            href={`${pathsConfig.trips}?tab=${key}`}
            aria-current={key === tab ? "page" : undefined}
            className={cn(
              "type-small flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md px-4 font-medium transition-colors duration-150 sm:flex-none",
              key === tab
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(`trips.tabs.${key}`)}
            <span className="type-caption type-numeric text-muted-foreground">
              {trips[key].length}
            </span>
          </TurboLink>
        ))}
      </nav>

      {items.length === 0 ? (
        <EmptyState
          title={t(`trips.empty.${tab}.title`)}
          description={t(`trips.empty.${tab}.description`)}
          action={
            tab === "upcoming" ? (
              <TurboLink
                href={pathsConfig.experiences.index}
                className={buttonVariants()}
              >
                {t("trips.empty.action")}
              </TurboLink>
            ) : undefined
          }
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {items.map((trip) => (
            <TripCard
              key={trip.id}
              trip={trip}
              locale={locale}
              ui={ui}
              guestsLabel={t("trips.card.guests", { count: trip.guests })}
            />
          ))}
        </ul>
      )}
    </div>
  );
};
