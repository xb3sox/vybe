"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { handle } from "@workspace/api/utils";
import {
  formatDate,
  formatMoney,
  formatNumber,
  formatTime,
  useTranslation,
} from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Minus, Plus } from "@workspace/ui-web/icon-set";

import { pathsConfig } from "~/config/paths";
import { api } from "~/lib/api/client";

import { toLocalDay } from "../lib/dates";
import { localePath } from "../lib/links";
import {
  getPriceBreakdown,
  SERVICE_FEE_PERCENT,
  sessionPrice,
} from "../lib/pricing";
import { resolveSelection } from "../lib/selection";

import type { SlotDto } from "@workspace/api/lib/experiences";

interface BookingPanelProps {
  readonly slug: string;
  /** Slots read on the server for the first paint; refreshed in the browser. */
  readonly initialSlots: SlotDto[];
  readonly priceHalalas: number;
  readonly currency: string;
  readonly timezone: string;
  readonly cityLabel: string;
  readonly minGuests: number;
  readonly maxGuests: number;
  readonly locale: string;
  /** Session from an invite link (`?slot=`), preselected when still open (#81). */
  readonly invitedSlotId?: string;
  readonly className?: string;
}

const REFRESH_MS = 60_000;

const choice =
  "border-input bg-card text-foreground hover:border-foreground focus-visible:ring-ring/50 flex shrink-0 flex-col items-center justify-center rounded-lg border px-3 text-center transition-colors duration-150 outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground";

/**
 * Date → time → guests, with a live price. Seats are re-read from the API on
 * focus and every minute, so a slot that fills up while the page is open shows
 * as sold out before the guest reaches checkout.
 */
export const BookingPanel = ({
  slug,
  initialSlots,
  priceHalalas,
  currency,
  timezone,
  cityLabel,
  minGuests,
  maxGuests,
  locale,
  invitedSlotId,
  className,
}: BookingPanelProps) => {
  const { t } = useTranslation("experiences");
  /* Same VAT wording as the checkout receipt. */
  const { t: tBookings } = useTranslation("bookings");

  const { data: slots } = useQuery({
    queryKey: ["experiences", slug, "slots", invitedSlotId],
    queryFn: async () => {
      const { slots } = await handle(api.experiences[":slug"].slots.$get)({
        param: { slug },
        /* Keep an invited session (#81) even past the slot cap. */
        query: invitedSlotId ? { slot: invitedSlotId } : {},
      });

      return slots;
    },
    initialData: initialSlots,
    staleTime: REFRESH_MS / 2,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
  });

  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [pickedSlotId, setPickedSlotId] = useState<string | null>(null);
  const [pickedGuests, setPickedGuests] = useState(minGuests);

  const { canBook, days, day, daySlots, slot, invite } = resolveSelection({
    slots,
    timezone,
    minGuests,
    pickedDay,
    pickedSlotId,
    invitedSlotId,
  });
  const guestCap = Math.max(
    minGuests,
    Math.min(maxGuests, slot?.seatsLeft ?? maxGuests),
  );
  const guests = Math.min(Math.max(pickedGuests, minGuests), guestCap);
  /* A session can have its own price (set by the host); checkout charges the same. */
  const unitPriceHalalas = sessionPrice(priceHalalas, slot);
  const price = getPriceBreakdown(unitPriceHalalas, guests);
  const money = (halalas: number) => formatMoney(halalas, { locale, currency });
  const number = (value: number) => formatNumber(value, { locale });

  if (slots.length === 0) {
    return (
      <div className={cn("flex flex-col gap-2", className)}>
        <h3 className="type-title text-foreground">
          {t("detail.booking.noDates.title")}
        </h3>
        <p className="type-body text-muted-foreground text-pretty">
          {t("detail.booking.noDates.body")}
        </p>
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col gap-5", className)}>
      {invite && (
        <p
          role="status"
          className={cn(
            "type-small text-foreground rounded-lg p-3",
            invite === "selected" ? "bg-accent" : "bg-warning/10",
          )}
        >
          {t(
            invite === "selected"
              ? "detail.booking.invite.selected"
              : "detail.booking.invite.unavailable",
          )}
        </p>
      )}
      <fieldset className="flex min-w-0 flex-col gap-2.5">
        <legend className="type-small text-foreground mb-2.5 font-medium">
          {t("detail.booking.chooseDate")}
        </legend>
        <div className="-mx-1 flex snap-x [scrollbar-width:none] gap-2 overflow-x-auto px-1 py-1 [&::-webkit-scrollbar]:hidden">
          {days.map((item) => {
            const at = `${item}T12:00:00Z`;
            const isOpen = slots.some(
              (s) => toLocalDay(s.startsAt, timezone) === item && canBook(s),
            );

            return (
              <button
                key={item}
                type="button"
                aria-pressed={item === day}
                onClick={() => {
                  setPickedDay(item);
                  setPickedSlotId(null);
                }}
                className={cn(
                  choice,
                  "h-[4.5rem] w-16 snap-start",
                  !isOpen && "opacity-60",
                )}
              >
                <span className="type-caption">
                  {formatDate(at, {
                    locale,
                    timeZone: "UTC",
                    dateStyle: undefined,
                    weekday: "short",
                  })}
                </span>
                <span className="type-numeric text-lg leading-tight font-semibold">
                  {formatDate(at, {
                    locale,
                    timeZone: "UTC",
                    dateStyle: undefined,
                    day: "numeric",
                  })}
                </span>
                <span className="type-caption">
                  {formatDate(at, {
                    locale,
                    timeZone: "UTC",
                    dateStyle: undefined,
                    month: "short",
                  })}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2.5">
        <legend className="type-small text-foreground mb-2.5 font-medium">
          {t("detail.booking.chooseTime")}
        </legend>
        <div className="grid grid-cols-2 gap-2">
          {daySlots.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={!canBook(item)}
              aria-pressed={item.id === slot?.id}
              onClick={() => setPickedSlotId(item.id)}
              className={cn(choice, "min-h-14 gap-0.5 py-2")}
            >
              <span className="type-numeric font-semibold">
                {formatTime(item.startsAt, { locale, timeZone: timezone })}
              </span>
              <span className="type-caption type-numeric">
                {canBook(item)
                  ? t("detail.booking.seatsLeft", {
                      count: number(item.seatsLeft),
                    })
                  : t("detail.booking.soldOut")}
              </span>
              {sessionPrice(priceHalalas, item) === priceHalalas ? null : (
                <span className="type-caption type-numeric font-medium">
                  {t("detail.booking.sessionPrice", {
                    price: money(sessionPrice(priceHalalas, item)),
                  })}
                </span>
              )}
            </button>
          ))}
        </div>
        <p className="type-caption text-muted-foreground">
          {t("detail.booking.timezone", { city: cityLabel })}
        </p>
      </fieldset>

      <div className="flex items-center justify-between gap-4">
        <span id={`${slug}-guests`} className="type-small font-medium">
          {t("detail.booking.guests")}
        </span>
        <div
          role="group"
          aria-labelledby={`${slug}-guests`}
          className="flex items-center gap-3"
        >
          <button
            type="button"
            aria-label={t("detail.booking.decrease")}
            disabled={guests <= minGuests}
            onClick={() => setPickedGuests(guests - 1)}
            className={cn(choice, "size-11 rounded-full p-0")}
          >
            <Minus aria-hidden className="size-4" />
          </button>
          <output
            aria-live="polite"
            className="type-numeric w-6 text-center text-lg font-semibold"
          >
            {number(guests)}
          </output>
          <button
            type="button"
            aria-label={t("detail.booking.increase")}
            disabled={guests >= guestCap}
            onClick={() => setPickedGuests(guests + 1)}
            className={cn(choice, "size-11 rounded-full p-0")}
          >
            <Plus aria-hidden className="size-4" />
          </button>
        </div>
      </div>

      <dl className="type-body type-numeric flex flex-col gap-2 border-t pt-4">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-muted-foreground">
            {t("detail.booking.unit", {
              price: money(unitPriceHalalas),
              count: number(guests),
            })}
          </dt>
          <dd>{money(price.subtotalHalalas)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-muted-foreground">
            {t("detail.booking.serviceFee", {
              percent: number(SERVICE_FEE_PERCENT),
            })}
          </dt>
          <dd>{money(price.serviceFeeHalalas)}</dd>
        </div>
        <div className="text-foreground flex items-baseline justify-between gap-4 border-t pt-3 text-lg font-semibold">
          <dt>{t("detail.booking.total")}</dt>
          <dd>{money(price.totalHalalas)}</dd>
        </div>
        <div className="type-small text-muted-foreground flex items-baseline justify-between gap-4">
          <dt>{tBookings("receipt.vat")}</dt>
          <dd>{money(price.vatHalalas)}</dd>
        </div>
      </dl>

      <div className="flex flex-col gap-2">
        {slot ? (
          <a
            href={localePath(locale, pathsConfig.checkout(slot.id, guests))}
            className={buttonVariants({
              size: "lg",
              className: "h-12 rounded-lg text-base",
            })}
          >
            {t("detail.booking.reserve")}
          </a>
        ) : (
          <button
            type="button"
            disabled
            className={buttonVariants({
              size: "lg",
              className: "h-12 rounded-lg text-base",
            })}
          >
            {t("detail.booking.pickFirst")}
          </button>
        )}
        <p className="type-small text-muted-foreground text-center">
          {t("detail.booking.notCharged")}
        </p>
      </div>
    </div>
  );
};
