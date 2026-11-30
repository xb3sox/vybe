import { addDays, isGulfWeekend, weekdayOf } from "@workspace/api/lib/host";
import { formatMoney, formatNumber, formatTime } from "@workspace/i18n";
import { SlotStatus } from "@workspace/shared/constants";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { formatDay, titleOf } from "../lib/format";
import { SlotActions } from "./slot-actions";

import type { SlotsData } from "../lib/server";

export const CALENDAR_DAYS = 28;

interface CalendarViewProps {
  readonly slots: SlotsData;
  /** First day shown (YYYY-MM-DD, Riyadh). */
  readonly from: string;
  readonly today: string;
  readonly locale: string;
  readonly listingId?: string;
  readonly weekdayNames: string[];
}

/** A calendar day as an instant safely inside that day in Riyadh. */
const noonOf = (day: string) => `${day}T09:00:00.000Z`;

/**
 * Four weeks at a glance (Friday and Saturday — the Gulf weekend — tinted),
 * then the sessions day by day. Times are the listing's local time.
 */
export const CalendarView = async (props: CalendarViewProps) => {
  const { slots, from, today, locale } = props;
  const { t } = await getTranslation({ ns: "host", locale });
  const gridStart = addDays(from, -weekdayOf(from));
  const cells = Array.from({ length: 35 }, (_, index) =>
    addDays(gridStart, index),
  );
  const last = addDays(from, CALENDAR_DAYS - 1);
  const byDay = new Map<string, SlotsData>();
  for (const slot of slots) {
    byDay.set(slot.day, [...(byDay.get(slot.day) ?? []), slot]);
  }
  const pageHref = (start: string) =>
    localePath(
      locale,
      `${pathsConfig.host.calendar}?from=${start}${props.listingId ? `&listing=${props.listingId}` : ""}`,
    );

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3" aria-label={t("calendar.grid")}>
        <div className="flex items-center justify-between gap-3">
          <p className="type-title text-foreground">
            {t("calendar.range", {
              from: formatDay(noonOf(from), { locale }),
              to: formatDay(noonOf(last), { locale }),
            })}
          </p>
          <div className="flex gap-1">
            <TurboLink
              href={pageHref(addDays(from, -CALENDAR_DAYS))}
              aria-label={t("calendar.previous")}
              className={cn(
                buttonVariants({ variant: "outline", size: "icon-lg" }),
                from <= today && "pointer-events-none opacity-40",
              )}
              aria-disabled={from <= today}
            >
              <Icons.ChevronLeft aria-hidden className="rtl:rotate-180" />
            </TurboLink>
            <TurboLink
              href={pageHref(addDays(from, CALENDAR_DAYS))}
              aria-label={t("calendar.next")}
              className={buttonVariants({
                variant: "outline",
                size: "icon-lg",
              })}
            >
              <Icons.ChevronRight aria-hidden className="rtl:rotate-180" />
            </TurboLink>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1">
          {props.weekdayNames.map((name, weekday) => (
            <p
              key={name}
              className={cn(
                "type-caption py-1 text-center",
                weekday >= 5
                  ? "text-accent-foreground font-medium"
                  : "text-muted-foreground",
              )}
            >
              {name}
            </p>
          ))}
          {cells.map((day) => {
            const count = (byDay.get(day) ?? []).filter(
              (slot) => slot.status !== SlotStatus.CANCELLED,
            ).length;
            const isInRange = day >= from && day <= last;

            return (
              <div
                key={day}
                className={cn(
                  "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg border",
                  isGulfWeekend(day) ? "bg-accent/60" : "bg-card",
                  /* Fading with opacity fails contrast: days outside the month are dashed and muted instead. */
                  !isInRange && "border-dashed bg-transparent",
                  day === today && "border-primary border-2",
                )}
              >
                <span
                  className={cn(
                    "type-numeric type-small",
                    isInRange ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {formatNumber(Number(day.slice(8)), { locale })}
                </span>
                {count > 0 && (
                  <span className="type-caption bg-primary text-primary-foreground type-numeric min-w-5 rounded-full px-1 text-center leading-5">
                    {formatNumber(count, { locale })}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <p className="type-caption text-muted-foreground flex items-center gap-2">
          <span aria-hidden className="bg-accent/60 size-3 rounded border" />
          {t("calendar.weekendLegend")}
        </p>
      </section>

      {slots.length === 0 ? (
        <EmptyState
          title={t("calendar.empty.title")}
          description={t("calendar.empty.description")}
        />
      ) : (
        <ol className="flex flex-col gap-6">
          {[...byDay.entries()].map(([day, daySlots]) => (
            <li key={day} className="flex flex-col gap-3">
              <h2 className="type-title text-foreground flex items-center gap-2">
                {formatDay(noonOf(day), { locale, long: true })}
                {isGulfWeekend(day) && (
                  <span className="type-caption bg-accent text-accent-foreground rounded-full px-2.5 py-0.5 font-medium">
                    {t("calendar.weekend")}
                  </span>
                )}
              </h2>
              <ul className="flex flex-col gap-2">
                {daySlots.map((slot) => {
                  const isCancelled = slot.status === SlotStatus.CANCELLED;

                  return (
                    <li
                      key={slot.id}
                      className={cn(
                        "bg-card flex flex-col gap-2 rounded-xl border p-4",
                        isCancelled && "opacity-70",
                      )}
                    >
                      <div className="flex items-start gap-4">
                        <span className="font-heading type-numeric text-foreground w-20 shrink-0 text-lg font-semibold">
                          {formatTime(slot.startsAt, {
                            locale,
                            timeZone: slot.timezone,
                          })}
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <p className="type-title text-foreground line-clamp-2">
                            {titleOf(slot, locale)}
                          </p>
                          <p className="type-small text-muted-foreground">
                            {isCancelled
                              ? t("calendar.cancelled", {
                                  reason: slot.cancelReason ?? "",
                                })
                              : t("overview.seats", {
                                  booked: slot.booked,
                                  capacity: slot.capacity,
                                })}
                            {slot.status === SlotStatus.FULL &&
                              ` · ${t("calendar.full")}`}
                          </p>
                          {slot.priceHalalas !== null && (
                            <p className="type-small text-foreground type-numeric font-medium">
                              {t("calendar.price.own", {
                                price: formatMoney(slot.priceHalalas, {
                                  locale,
                                  currency: slot.currency,
                                }),
                              })}
                            </p>
                          )}
                        </div>
                      </div>
                      {!isCancelled && !slot.hasStarted && (
                        <div className="border-t pt-1">
                          <SlotActions
                            slotId={slot.id}
                            capacity={slot.capacity}
                            booked={slot.booked}
                            priceHalalas={slot.priceHalalas}
                            listingPriceHalalas={slot.listingPriceHalalas}
                            currency={slot.currency}
                            locale={locale}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};
