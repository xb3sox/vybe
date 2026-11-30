import { getCityLabel } from "@workspace/api/lib/experiences";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatTime,
} from "@workspace/i18n";
import { FULL_REFUND_WINDOW_MS } from "@workspace/payments/pricing";
import { AudienceTag } from "@workspace/shared/constants";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { TrackEvent } from "~/lib/analytics/track-event";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { PageHeader } from "~/modules/common/components/headings";
import { ImagePlaceholder } from "~/modules/common/components/image-placeholder";
import { TurboLink } from "~/modules/common/turbo-link";

import { CheckoutForm } from "./checkout-form";

import type { QuoteData } from "../lib/server";
import type { UiLabels } from "~/modules/common/components/ui-labels";

export const CheckoutUnavailable = async ({ locale }: { locale: string }) => {
  const { t } = await getTranslation({ ns: "bookings", locale });
  return (
    <>
      <h1 className="sr-only">{t("checkout.title")}</h1>
      <EmptyState
        size="lg"
        title={t("checkout.invalid.title")}
        description={t("checkout.invalid.description")}
        action={
          <TurboLink
            href={pathsConfig.experiences.index}
            className={buttonVariants()}
          >
            {t("checkout.browse")}
          </TurboLink>
        }
      />
    </>
  );
};

/**
 * Audiences that limit who may attend: the guest confirms before paying.
 * (FAMILIES means family-friendly, not families only, so it needs no confirmation.)
 */
const RESTRICTED_AUDIENCES = [
  AudienceTag.WOMEN_ONLY,
  AudienceTag.MEN_ONLY,
] as const;

/** One screen: details + pay on one side, order summary on the other (stacked on mobile). */
export const CheckoutView = async ({
  data,
  locale,
  ui,
  isVerified,
}: {
  data: QuoteData;
  locale: string;
  ui: UiLabels;
  isVerified: boolean;
}) => {
  const { t } = await getTranslation({ ns: "bookings", locale });
  const { quote, slot, experience } = data;
  const zone = { locale, timeZone: experience.timezone };
  const money = (halalas: number) =>
    formatMoney(halalas, { locale, currency: quote.currency });
  const title = locale === "ar" ? experience.titleAr : experience.titleEn;
  const audience = RESTRICTED_AUDIENCES.find((tag) =>
    experience.audience.includes(tag),
  );
  const freeUntil = formatDateTime(
    new Date(new Date(slot.startsAt).getTime() - FULL_REFUND_WINDOW_MS),
    zone,
  );

  return (
    <div className="flex flex-col gap-8">
      <TrackEvent
        name="checkout_start"
        props={{
          guests: quote.guests,
          totalHalalas: quote.totalHalalas,
          currency: quote.currency,
        }}
      />
      <PageHeader
        before={
          <TurboLink
            href={pathsConfig.experiences.experience(experience.slug)}
            className="type-small text-primary inline-flex min-h-11 w-fit items-center gap-1"
          >
            <Icons.ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
            {t("checkout.back")}
          </TurboLink>
        }
        title={t("checkout.title")}
        description={t("checkout.description")}
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
        <section className="bg-card order-2 flex flex-col gap-6 rounded-xl border p-5 md:p-6 lg:order-1">
          <div className="flex gap-3">
            <span className="bg-accent text-accent-foreground grid size-10 shrink-0 place-items-center rounded-full">
              <Icons.CalendarDays aria-hidden className="size-5" />
            </span>
            <div className="flex flex-col">
              <span className="type-caption text-muted-foreground">
                {t("checkout.when")}
              </span>
              <span className="type-body text-foreground">
                {formatDate(slot.startsAt, { ...zone, dateStyle: "full" })}
              </span>
              <span className="type-small type-numeric text-muted-foreground">
                {formatTime(slot.startsAt, zone)} –{" "}
                {formatTime(slot.endsAt, zone)}
                {" · "}
                {t("checkout.seatsLeft", { count: slot.seatsLeft })}
              </span>
            </div>
          </div>

          <CheckoutForm
            slotId={slot.id}
            guests={quote.guests}
            minGuests={experience.minGuests}
            maxGuests={Math.min(experience.maxGuests, slot.seatsLeft)}
            totalHalalas={quote.totalHalalas}
            currency={quote.currency}
            locale={locale}
            canPay={isVerified}
            audienceNotice={
              audience ? t(`checkout.audience.${audience}`) : undefined
            }
          />

          {!isVerified && (
            <p
              role="status"
              className="bg-warning/10 type-small text-foreground rounded-lg p-3"
            >
              {t("checkout.verify")}
            </p>
          )}

          <ul className="type-small text-muted-foreground flex flex-col gap-2">
            <li className="flex gap-2">
              <Icons.Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t("checkout.secure")}
            </li>
            <li className="flex gap-2">
              <Icons.Clock aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t("checkout.hold")}
            </li>
            <li className="flex gap-2">
              <Icons.Info aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t("checkout.policy", { date: freeUntil })}
            </li>
          </ul>
        </section>

        <aside
          aria-labelledby="checkout-summary"
          className="bg-card order-1 flex flex-col gap-4 rounded-xl border p-5 md:p-6 lg:order-2"
        >
          <div className="flex gap-4">
            <ImagePlaceholder
              seed={experience.slug}
              label={ui.image.placeholder}
              className="size-20 shrink-0 rounded-lg"
            />
            <div className="flex min-w-0 flex-col gap-1">
              <p className="type-title text-foreground line-clamp-2">{title}</p>
              <p className="type-small text-muted-foreground">
                {getCityLabel(experience.city, locale)}
              </p>
            </div>
          </div>
          <h2
            id="checkout-summary"
            className="type-title text-foreground border-t pt-4"
          >
            {t("checkout.summary")}
          </h2>
          <dl className="type-body flex flex-col gap-3">
            <div className="flex justify-between gap-4">
              <dt>
                {t("receipt.line", {
                  price: money(quote.unitPriceHalalas),
                  count: quote.guests,
                })}
              </dt>
              <dd className="type-numeric">{money(quote.subtotalHalalas)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>{t("receipt.serviceFee")}</dt>
              <dd className="type-numeric">{money(quote.serviceFeeHalalas)}</dd>
            </div>
            <div className="text-foreground flex justify-between gap-4 border-t pt-3 font-semibold">
              <dt>{t("receipt.total")}</dt>
              <dd className="type-numeric">{money(quote.totalHalalas)}</dd>
            </div>
            <div className="type-small text-muted-foreground flex justify-between gap-4">
              <dt>{t("receipt.vat")}</dt>
              <dd className="type-numeric">{money(quote.vatHalalas)}</dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
};
