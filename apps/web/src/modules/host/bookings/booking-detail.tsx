import { formatMoney, formatNumber, formatTime } from "@workspace/i18n";
import { BookingStatus } from "@workspace/shared/constants";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { PageHeader } from "~/modules/common/components/headings";
import { StatusBadge } from "~/modules/common/components/status-badge";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";
import { MessageButton } from "~/modules/messages/message-button";

import { Panel } from "../lib/fields";
import { formatDay, titleOf } from "../lib/format";
import { BookingActions } from "./booking-actions";

import type { BookingData } from "../lib/server";
import type { UiLabels } from "~/modules/common/components/ui-labels";

export const BookingDetail = async ({
  booking,
  locale,
  ui,
}: {
  booking: BookingData;
  locale: string;
  ui: UiLabels;
}) => {
  const { t } = await getTranslation({ ns: "host", locale });
  const money = (halalas: number) =>
    formatMoney(halalas, { locale, currency: booking.currency });
  const isCancelled = booking.status === BookingStatus.CANCELLED;
  const isCompleted = booking.status === BookingStatus.COMPLETED;

  const facts: [string, React.ReactNode][] = [
    [t("bookings.detail.guest"), booking.guestFirstName || t("bookings.guest")],
    [t("bookings.detail.guests"), formatNumber(booking.guests, { locale })],
    [
      t("bookings.detail.when"),
      `${formatDay(booking.startsAt, { locale, timeZone: booking.timezone, long: true })} · ${formatTime(booking.startsAt, { locale, timeZone: booking.timezone })}`,
    ],
    [
      t("bookings.detail.code"),
      <span key="code" dir="ltr" className="type-numeric">
        {booking.code}
      </span>,
    ],
  ];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={titleOf(booking, locale)}
        before={
          <TurboLink
            href={localePath(locale, pathsConfig.host.bookings)}
            className={buttonVariants({
              variant: "ghost",
              className: "-ms-3 min-h-11 self-start",
            })}
          >
            <Icons.ChevronLeft aria-hidden className="rtl:rotate-180" />
            {t("bookings.back")}
          </TurboLink>
        }
        actions={
          <MessageButton
            target={{ bookingId: booking.id }}
            as="guest"
            returnTo={pathsConfig.host.booking(booking.id)}
          />
        }
        after={<StatusBadge ui={ui} kind="booking" status={booking.status} />}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <dl className="grid grid-cols-2 gap-4">
            {facts.map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5">
                <dt className="type-caption text-muted-foreground">{label}</dt>
                <dd className="type-body text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="type-caption text-muted-foreground">
            {t("bookings.detail.privacy")}
          </p>
        </Panel>

        <Panel>
          <h2 className="type-title text-foreground">
            {t("bookings.detail.money")}
          </h2>
          {isCancelled ? (
            <p className="type-body text-muted-foreground">
              {t("bookings.detail.refunded", {
                amount: money(booking.refundedHalalas),
              })}
              {booking.cancelReason && booking.cancelReason !== "SLOT_CANCELLED"
                ? ` ${t("bookings.detail.reason", { reason: booking.cancelReason })}`
                : ""}
            </p>
          ) : (
            <dl className="flex flex-col gap-2">
              <div className="type-body flex justify-between gap-4">
                <dt className="text-muted-foreground">
                  {t("bookings.detail.price")}
                </dt>
                <dd className="type-numeric">
                  {money(booking.earning.baseHalalas)}
                </dd>
              </div>
              <div className="type-body flex justify-between gap-4">
                <dt className="text-muted-foreground">
                  {t("bookings.detail.fee")}
                </dt>
                <dd className="type-numeric">
                  − {money(booking.earning.feeHalalas)}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-t pt-3">
                <dt className="type-title text-foreground">
                  {isCompleted
                    ? t("bookings.detail.earned")
                    : t("bookings.detail.willEarn")}
                </dt>
                <dd className="font-heading type-numeric text-foreground text-xl font-semibold">
                  {money(booking.earning.amountHalalas)}
                </dd>
              </div>
            </dl>
          )}
          {!isCancelled && !isCompleted && (
            <p className="type-caption text-muted-foreground">
              {booking.canComplete
                ? t("bookings.detail.completeHint")
                : t("bookings.detail.payableHint")}
            </p>
          )}
        </Panel>
      </div>

      <BookingActions
        bookingId={booking.id}
        canComplete={booking.canComplete}
        canCancel={booking.canCancel}
        currency={booking.currency}
        locale={locale}
      />
    </div>
  );
};
