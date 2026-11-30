import { HostBookingsTab } from "@workspace/api/lib/host";
import { formatTime } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { StatusBadge } from "~/modules/common/components/status-badge";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { formatDay, titleOf } from "../lib/format";

import type { BookingsData } from "../lib/server";
import type { UiLabels } from "~/modules/common/components/ui-labels";

export const BOOKING_TABS = Object.values(HostBookingsTab);

export const BookingList = async ({
  bookings,
  tab,
  locale,
  ui,
}: {
  bookings: BookingsData;
  tab: HostBookingsTab;
  locale: string;
  ui: UiLabels;
}) => {
  const { t } = await getTranslation({ ns: "host", locale });

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label={t("bookings.tabsLabel")}>
        <ul className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 [&::-webkit-scrollbar]:hidden">
          {BOOKING_TABS.map((item) => (
            <li key={item} className="shrink-0">
              <TurboLink
                href={localePath(
                  locale,
                  `${pathsConfig.host.bookings}?tab=${item}`,
                )}
                aria-current={item === tab ? "page" : undefined}
                className={cn(
                  "type-small flex min-h-11 items-center rounded-full border px-4 font-medium transition-colors duration-150",
                  item === tab
                    ? "bg-accent text-accent-foreground border-primary"
                    : "bg-card text-foreground border-input",
                )}
              >
                {t(`bookings.tabs.${item}`)}
              </TurboLink>
            </li>
          ))}
        </ul>
      </nav>

      {bookings.length === 0 ? (
        <EmptyState
          title={t(`bookings.empty.${tab}.title`)}
          description={t(`bookings.empty.${tab}.description`)}
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {bookings.map((booking) => (
            <li key={booking.id}>
              <TurboLink
                href={localePath(locale, pathsConfig.host.booking(booking.id))}
                className="bg-card hover:bg-accent/40 flex items-center gap-4 rounded-xl border p-4 transition-colors duration-150"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="type-title text-foreground line-clamp-2">
                      {titleOf(booking, locale)}
                    </h2>
                    <StatusBadge
                      ui={ui}
                      kind="booking"
                      status={booking.status}
                    />
                  </div>
                  <p className="type-small text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1">
                      <Icons.CalendarDays aria-hidden className="size-4" />
                      {formatDay(booking.startsAt, {
                        locale,
                        timeZone: booking.timezone,
                      })}
                      {" · "}
                      {formatTime(booking.startsAt, {
                        locale,
                        timeZone: booking.timezone,
                      })}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Icons.UsersRound aria-hidden className="size-4" />
                      {t("bookings.party", {
                        name: booking.guestFirstName || t("bookings.guest"),
                        count: booking.guests,
                      })}
                    </span>
                  </p>
                  <p className="type-caption text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
                    <bdi dir="ltr">{booking.code}</bdi>
                    {booking.isInProgress && (
                      <span className="text-primary font-medium">
                        {t("bookings.inProgress")}
                      </span>
                    )}
                  </p>
                </div>
                <Icons.ChevronRight
                  aria-hidden
                  className="text-muted-foreground size-5 shrink-0 rtl:rotate-180"
                />
              </TurboLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
