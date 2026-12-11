import { formatDateTime, formatMoney, formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { StatusBadge } from "~/modules/common/components/status-badge";
import { getUi } from "~/modules/common/components/ui.server";
import { TurboLink } from "~/modules/common/turbo-link";

import { DetailList, Panel } from "../components/detail-list";
import { Pill } from "../components/pill";
import { ListingActions } from "./listing-actions";

import type { ListingDetail as Listing } from "../lib/api";

const Side = ({
  lang,
  heading,
  children,
}: {
  readonly lang: "ar" | "en";
  readonly heading: string;
  readonly children: React.ReactNode;
}) => (
  <div
    lang={lang}
    dir={lang === "ar" ? "rtl" : "ltr"}
    className="bg-muted/40 flex min-w-0 flex-col gap-2 rounded-lg border p-4"
  >
    <p className="type-caption text-muted-foreground">{heading}</p>
    <div className="type-body text-foreground wrap-anywhere whitespace-pre-line">
      {children}
    </div>
  </div>
);

const List = ({ items }: { readonly items: readonly string[] }) =>
  items.length === 0 ? (
    <span className="text-muted-foreground">—</span>
  ) : (
    <ul className="list-disc ps-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );

/** Every field is shown in both languages, side by side, so the reviewer can compare them. */
const Bilingual = ({
  title,
  ar,
  en,
  labels,
}: {
  readonly title: string;
  readonly ar: React.ReactNode;
  readonly en: React.ReactNode;
  readonly labels: { ar: string; en: string };
}) => (
  <div className="flex flex-col gap-2">
    <h3 className="type-small text-foreground font-medium">{title}</h3>
    <div className="grid gap-3 md:grid-cols-2">
      <Side lang="ar" heading={labels.ar}>
        {ar || <span className="text-muted-foreground">—</span>}
      </Side>
      <Side lang="en" heading={labels.en}>
        {en || <span className="text-muted-foreground">—</span>}
      </Side>
    </div>
  </div>
);

export const ListingDetail = async ({ listing }: { listing: Listing }) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const ui = await getUi();
  const locale = i18n.language;
  const sides = { ar: t("common.arabic"), en: t("common.english") };

  return (
    <div className="flex flex-col gap-6">
      <Panel
        title={t("listings.detail.decision")}
        description={t("listings.detail.decisionHint")}
      >
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge ui={ui} kind="listing" status={listing.status} />
          {listing.suspendedByAdmin && (
            <Pill tone="danger">{t("listings.detail.adminLock")}</Pill>
          )}
          {listing.featured && (
            <Pill tone="success">{t("listings.featuredPill")}</Pill>
          )}
          <span className="type-caption text-muted-foreground type-numeric">
            {t("listings.detail.version", { version: listing.version })}
          </span>
        </div>
        {listing.rejectionNote && (
          <p className="type-small bg-destructive/10 text-destructive rounded-lg p-3">
            <span className="font-medium">
              {t("listings.detail.lastReason")}:{" "}
            </span>
            {listing.rejectionNote}
          </p>
        )}
        <ListingActions
          id={listing.id}
          version={listing.version}
          status={listing.status}
          suspendedByAdmin={listing.suspendedByAdmin}
          featured={listing.featured}
          title={locale === "ar" ? listing.titleAr : listing.titleEn}
        />
      </Panel>

      <Panel title={t("listings.detail.overview")}>
        <DetailList
          items={[
            {
              label: t("listings.columns.host"),
              value: (
                <TurboLink
                  href={pathsConfig.admin.users.user(listing.host.id)}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {listing.host.name}
                </TurboLink>
              ),
            },
            {
              label: t("listings.detail.category"),
              value: t(`labels.category.${listing.category}`),
            },
            {
              label: t("listings.columns.price"),
              value: formatMoney(listing.priceHalalas, {
                locale,
                currency: listing.currency,
              }),
            },
            {
              label: t("listings.detail.duration"),
              value: t("listings.detail.minutes", {
                count: listing.durationMinutes,
              }),
            },
            {
              label: t("listings.detail.guests"),
              value: `${formatNumber(listing.minGuests, { locale })} – ${formatNumber(listing.maxGuests, { locale })}`,
            },
            {
              label: t("listings.detail.policy"),
              value: t(`labels.policy.${listing.cancellationPolicy}`),
            },
            {
              label: t("listings.detail.location"),
              value: [listing.city, listing.district, listing.country]
                .filter(Boolean)
                .join(", "),
            },
            { label: t("listings.detail.timezone"), value: listing.timezone },
            {
              label: t("listings.detail.audience"),
              value: listing.audience
                .map((tag) => t(`labels.audience.${tag as "EVERYONE"}`))
                .join(", "),
            },
            {
              label: t("listings.detail.languages"),
              value: listing.languages.join(", "),
            },
            {
              label: t("listings.detail.tags"),
              value: listing.tags.join(", "),
            },
            {
              label: t("listings.detail.photos"),
              value: t("listings.detail.photoCount", {
                count: listing.images.length,
              }),
            },
            {
              label: t("listings.detail.featured"),
              value: listing.featured ? t("common.yes") : t("common.no"),
            },
            {
              label: t("listings.detail.rating"),
              value: `${formatNumber(listing.ratingAverage, { locale, maximumFractionDigits: 1 })} (${formatNumber(listing.reviewCount, { locale })})`,
            },
            {
              label: t("listings.detail.bookings"),
              value: formatNumber(listing.bookingCount, { locale }),
            },
            {
              label: t("listings.detail.created"),
              value: formatDateTime(listing.createdAt, { locale }),
            },
            {
              label: t("listings.detail.published"),
              value: listing.publishedAt
                ? formatDateTime(listing.publishedAt, { locale })
                : null,
            },
          ]}
        />
      </Panel>

      <Panel
        title={t("listings.detail.content")}
        description={t("listings.detail.contentHint")}
        className={cn("gap-6")}
      >
        <Bilingual
          title={t("listings.detail.title")}
          ar={listing.titleAr}
          en={listing.titleEn}
          labels={sides}
        />
        <Bilingual
          title={t("listings.detail.tagline")}
          ar={listing.taglineAr}
          en={listing.taglineEn}
          labels={sides}
        />
        <Bilingual
          title={t("listings.detail.description")}
          ar={listing.descriptionAr}
          en={listing.descriptionEn}
          labels={sides}
        />
        <Bilingual
          title={t("listings.detail.meetingPoint")}
          ar={listing.meetingPointAr}
          en={listing.meetingPointEn}
          labels={sides}
        />
        <Bilingual
          title={t("listings.detail.highlights")}
          ar={<List items={listing.highlightsAr} />}
          en={<List items={listing.highlightsEn} />}
          labels={sides}
        />
        <Bilingual
          title={t("listings.detail.included")}
          ar={<List items={listing.includedAr} />}
          en={<List items={listing.includedEn} />}
          labels={sides}
        />
        <Bilingual
          title={t("listings.detail.toBring")}
          ar={<List items={listing.toBringAr} />}
          en={<List items={listing.toBringEn} />}
          labels={sides}
        />
      </Panel>
    </div>
  );
};
