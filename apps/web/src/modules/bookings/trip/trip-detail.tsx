import { getCityLabel } from "@workspace/api/lib/experiences";
import { formatDate, formatMoney, formatTime } from "@workspace/i18n";
import { BookingStatus } from "@workspace/shared/constants";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { PageHeader } from "~/modules/common/components/headings";
import { ImagePlaceholder } from "~/modules/common/components/image-placeholder";
import { StatusBadge } from "~/modules/common/components/status-badge";
import { TurboLink } from "~/modules/common/turbo-link";
import { ShareButton } from "~/modules/experiences/detail/share-button";
import { absoluteUrl, localePath } from "~/modules/experiences/lib/links";
import { inviteUrl, whatsAppShareUrl } from "~/modules/experiences/lib/share";
import { MessageButton } from "~/modules/messages/message-button";
import { TripReviewSection } from "~/modules/reviews/trip-review-section";

import { policySentence } from "../lib/policy";
import { Receipt } from "../receipt";
import { AmendDialog } from "./amend-dialog";
import { CancelDialog } from "./cancel-dialog";
import { ResumePayment } from "./resume-payment";

import type { TripData } from "../lib/server";
import type { TFunction } from "@workspace/i18n";
import type { UiLabels } from "~/modules/common/components/ui-labels";

const Fact = ({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) => (
  <div className="flex gap-3">
    <span className="bg-accent text-accent-foreground grid size-10 shrink-0 place-items-center rounded-full">
      {icon}
    </span>
    <div className="flex min-w-0 flex-col">
      <dt className="type-caption text-muted-foreground">{label}</dt>
      <dd className="type-body text-foreground">{children}</dd>
    </div>
  </div>
);

/**
 * Invite friends to the same experience (#81): WhatsApp with a localized
 * message, or the system share sheet / copy. The link is the public listing
 * URL with the session preselected (`?slot=`), never the trip, the booking
 * code or the guest's name.
 */
const InviteFriends = ({
  title,
  date,
  url,
  t,
}: {
  title: string;
  date: string;
  url: string;
  t: TFunction<"bookings">;
}) => {
  const text = t("trip.share.text", { title, date });

  return (
    <section
      aria-labelledby="trip-share"
      className="flex flex-col gap-3 rounded-xl border p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id="trip-share" className="type-title text-foreground">
          {t("trip.share.title")}
        </h2>
        <p className="type-small text-muted-foreground">
          {t("trip.share.description")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <a
          href={whatsAppShareUrl(text, url)}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({
            variant: "outline",
            className: "h-11 rounded-full",
          })}
        >
          <Icons.MessageCircle aria-hidden className="size-4" />
          {t("trip.share.whatsapp")}
        </a>
        <ShareButton
          url={url}
          title={title}
          text={text}
          label={t("trip.share.link")}
          copiedLabel={t("trip.share.copied")}
        />
      </div>
    </section>
  );
};

export const TripDetail = async ({
  trip,
  locale,
  ui,
}: {
  trip: TripData;
  locale: string;
  ui: UiLabels;
}) => {
  const { t } = await getTranslation({ ns: "bookings", locale });
  const { booking, experience, slot, receipt, pendingCharge } = trip;
  const isAr = locale === "ar";
  const zone = { locale, timeZone: booking.timezone };
  const isConfirmed = booking.status === BookingStatus.CONFIRMED;
  /* Only sent by the API to a guest with a CONFIRMED booking (or host/admin). */
  const meeting = trip.meeting;
  const mapUrl =
    meeting?.latitude != null && meeting.longitude != null
      ? `https://www.google.com/maps/search/?api=1&query=${meeting.latitude},${meeting.longitude}`
      : null;
  const money = (halalas: number) =>
    formatMoney(halalas, { locale, currency: booking.currency });
  /* The policy snapshotted on the booking, not the listing's current one. */
  const policy = policySentence({
    policy: booking.cancellationPolicy,
    startsAt: booking.startsAt,
    locale,
    timeZone: booking.timezone,
  });

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        before={
          <TurboLink
            href={pathsConfig.trips}
            className="type-small text-primary inline-flex min-h-11 w-fit items-center gap-1"
          >
            <Icons.ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
            {t("trip.back")}
          </TurboLink>
        }
        title={isAr ? booking.titleAr : booking.titleEn}
        description={
          <span className="flex flex-wrap items-center gap-3">
            <StatusBadge ui={ui} kind="booking" status={booking.status} />
            <span className="type-small">
              {t("trip.reference")}: <span dir="ltr">{booking.code}</span>
            </span>
          </span>
        }
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex flex-col gap-6">
          <ImagePlaceholder
            seed={experience.slug}
            label={ui.image.placeholder}
            className="aspect-[16/9] w-full rounded-xl"
          />

          {booking.status === BookingStatus.PENDING_PAYMENT &&
            pendingCharge && (
              <div className="bg-warning/10 flex flex-col gap-3 rounded-xl p-4">
                <p className="type-body text-foreground">
                  {t("trip.pending", {
                    time: formatTime(pendingCharge.holdExpiresAt, zone),
                  })}
                </p>
                <ResumePayment
                  bookingId={booking.id}
                  label={t("trip.payNow")}
                />
              </div>
            )}
          {isConfirmed && pendingCharge?.isAmend && (
            <div className="bg-warning/10 flex flex-col gap-3 rounded-xl p-4">
              <p className="type-body text-foreground">
                {t("trip.amendPending", {
                  amount: money(pendingCharge.amountHalalas),
                  count: pendingCharge.guests,
                })}
              </p>
              <ResumePayment
                bookingId={booking.id}
                label={t("trip.amendPay")}
              />
            </div>
          )}
          {booking.status === BookingStatus.EXPIRED && (
            <p className="bg-secondary type-body text-foreground rounded-xl p-4">
              {t("trip.expired")}
            </p>
          )}
          {booking.status === BookingStatus.CANCELLED &&
            booking.cancelledAt && (
              <p className="bg-secondary type-body text-foreground rounded-xl p-4">
                {t("trip.cancelledOn", {
                  date: formatDate(booking.cancelledAt, zone),
                })}
              </p>
            )}

          <dl className="grid gap-5 sm:grid-cols-2">
            <Fact
              icon={<Icons.CalendarDays aria-hidden className="size-5" />}
              label={t("trip.when")}
            >
              {formatDate(booking.startsAt, { ...zone, dateStyle: "full" })}
              <br />
              <span className="type-numeric">
                {formatTime(booking.startsAt, zone)} –{" "}
                {formatTime(booking.endsAt, zone)}
              </span>
            </Fact>
            <Fact
              icon={<Icons.MapPin aria-hidden className="size-5" />}
              label={t("trip.where")}
            >
              {[experience.district, getCityLabel(experience.city, locale)]
                .filter(Boolean)
                .join(isAr ? "، " : ", ")}
              {meeting?.meetingPoint && (
                <span className="type-small text-muted-foreground block">
                  {t("trip.meetingPoint")}: {meeting.meetingPoint}
                </span>
              )}
              {mapUrl && (
                <a
                  href={mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="type-small text-primary inline-flex min-h-11 items-center"
                >
                  {t("trip.openMap")}
                </a>
              )}
            </Fact>
            <Fact
              icon={<Icons.UsersRound aria-hidden className="size-5" />}
              label={t("trip.guests")}
            >
              <span className="type-numeric">{booking.guests}</span>
            </Fact>
            <Fact
              icon={<Icons.UserRound aria-hidden className="size-5" />}
              label={t("trip.host")}
            >
              {trip.hostName}
            </Fact>
          </dl>

          {isConfirmed && (
            <p className="type-small text-muted-foreground flex gap-2">
              <Icons.Info aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                <span className="text-foreground font-medium">
                  {t("policy.title")}:
                </span>{" "}
                {t(policy.key, policy.values)}
              </span>
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <TurboLink
              href={pathsConfig.experiences.experience(experience.slug)}
              className="type-small text-primary inline-flex min-h-11 items-center"
            >
              {t("trip.openListing")}
            </TurboLink>
            <MessageButton
              target={{ bookingId: booking.id }}
              variant="ghost"
              returnTo={pathsConfig.trip(booking.id)}
            />
            {trip.canChange && (
              <>
                {!pendingCharge && (
                  <AmendDialog
                    bookingId={booking.id}
                    version={booking.version}
                    guests={booking.guests}
                    minGuests={experience.minGuests}
                    maxGuests={Math.max(
                      booking.guests,
                      Math.min(
                        experience.maxGuests,
                        booking.guests + slot.seatsLeft,
                      ),
                    )}
                    unitPriceHalalas={booking.unitPriceHalalas}
                    totalHalalas={booking.totalHalalas}
                    serviceFeeHalalas={booking.serviceFeeHalalas}
                    creditHalalas={
                      receipt.netPaidHalalas - booking.totalHalalas
                    }
                    startsAt={booking.startsAt}
                    policy={booking.cancellationPolicy}
                    currency={booking.currency}
                    locale={locale}
                  />
                )}
                <CancelDialog
                  bookingId={booking.id}
                  startsAt={booking.startsAt}
                  policy={booking.cancellationPolicy}
                  timezone={booking.timezone}
                  totalHalalas={booking.totalHalalas}
                  serviceFeeHalalas={booking.serviceFeeHalalas}
                  heldHalalas={receipt.netPaidHalalas}
                  currency={booking.currency}
                  locale={locale}
                />
              </>
            )}
          </div>

          {isConfirmed && (
            <InviteFriends
              title={isAr ? booking.titleAr : booking.titleEn}
              date={formatDate(booking.startsAt, {
                ...zone,
                dateStyle: "long",
              })}
              url={inviteUrl(
                absoluteUrl(
                  localePath(
                    locale,
                    pathsConfig.experiences.experience(experience.slug),
                  ),
                ),
                booking.slotId,
              )}
              t={t}
            />
          )}

          {(isConfirmed || booking.status === BookingStatus.COMPLETED) && (
            <TripReviewSection
              bookingId={booking.id}
              title={isAr ? booking.titleAr : booking.titleEn}
              ui={ui}
            />
          )}
        </div>

        <Receipt trip={trip} locale={locale} />
      </div>
    </div>
  );
};
