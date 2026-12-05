import { formatDate } from "@workspace/i18n";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { TrackEvent } from "~/lib/analytics/track-event";
import { getTranslation } from "~/lib/i18n";
import {
  PageContainer,
  SectionHeading,
} from "~/modules/common/components/headings";
import { PriceTag } from "~/modules/common/components/price-tag";
import { RatingStars } from "~/modules/common/components/rating-stars";
import { getUi } from "~/modules/common/components/ui.server";
import { TurboLink } from "~/modules/common/turbo-link";
import { ReportButton } from "~/modules/profile/report/report-button";
import { SaveButton } from "~/modules/wishlist/save-button";

import { getAudienceBadge } from "../components/experience-item";
import { ExperienceRail } from "../components/experience-rail";
import { absoluteUrl, localePath } from "../lib/links";
import { toQueryString } from "../lib/search-params";
import { JsonLd } from "../lib/seo";
import { whatsAppShareUrl } from "../lib/share";
import { BookingPanel } from "./booking-panel";
import { Gallery } from "./gallery";
import { Reviews } from "./reviews";
import { CheckList, Facts, HostCard, MeetingPoint, Policy } from "./sections";
import { ShareButton } from "./share-button";
import { getExperienceJsonLd } from "./structured-data";

import type {
  ExperienceCardDto,
  ExperienceDetailDto,
} from "@workspace/api/lib/experiences";

interface ExperienceViewProps {
  readonly experience: ExperienceDetailDto;
  readonly similar: ExperienceCardDto[];
  readonly locale: string;
  /** Session from an invite link (`?slot=`), preselected in the booking panel (#81). */
  readonly invitedSlotId?: string;
}

/** `/experiences/[slug]`. Readable without JavaScript; only booking and share are interactive. */
export const ExperienceView = async ({
  experience,
  similar,
  locale,
  invitedSlotId,
}: ExperienceViewProps) => {
  const [{ t }, ui] = await Promise.all([
    getTranslation({ ns: "experiences", locale }),
    getUi(locale),
  ]);

  const path = pathsConfig.experiences.experience(experience.slug);
  const url = absoluteUrl(localePath(locale, path));
  const searchPath = pathsConfig.experiences.index;
  const cityPath = `${searchPath}${toQueryString({ city: experience.city })}`;
  const crumbs = [
    { name: t("detail.breadcrumb.home"), path: pathsConfig.index },
    { name: t("detail.breadcrumb.experiences"), path: searchPath },
    { name: experience.cityLabel, path: cityPath },
    { name: experience.title, path },
  ];
  const badge = getAudienceBadge(experience.audience);
  const shareText = t("detail.share.text", { title: experience.title });
  const nextSlot = experience.slots.find((slot) => slot.seatsLeft > 0);
  const section = { experience, t, locale };

  return (
    <>
      <JsonLd data={getExperienceJsonLd(experience, locale, crumbs)} />
      <TrackEvent
        name="listing_view"
        props={{ city: experience.city, category: experience.category }}
      />
      <PageContainer className="gap-6 pb-28 md:gap-8 lg:pb-12">
        <nav aria-label={t("detail.breadcrumb.label")}>
          <ol className="type-small text-muted-foreground flex flex-wrap items-center gap-x-1.5 gap-y-1">
            {crumbs.slice(0, -1).map((crumb) => (
              <li key={crumb.path} className="flex items-center gap-1.5">
                <TurboLink
                  href={localePath(locale, crumb.path)}
                  className="hover:text-foreground underline-offset-4 hover:underline"
                >
                  {crumb.name}
                </TurboLink>
                <Icons.ChevronRight
                  aria-hidden
                  className="size-3.5 rtl:rotate-180"
                />
              </li>
            ))}
            <li aria-current="page" className="text-foreground line-clamp-1">
              {experience.title}
            </li>
          </ol>
        </nav>

        <header className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <h1 className="type-h1 text-foreground text-balance">
              <bdi>{experience.title}</bdi>
            </h1>
            {experience.tagline && (
              <p className="type-lead text-muted-foreground measure text-pretty">
                <bdi>{experience.tagline}</bdi>
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <ul className="type-body text-foreground flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <li>
                <RatingStars
                  ui={ui}
                  rating={experience.reviews.average}
                  reviewCount={experience.reviews.count}
                  className="type-body"
                />
              </li>
              <li className="flex items-center gap-1.5">
                <Icons.MapPin
                  aria-hidden
                  className="text-muted-foreground size-4"
                />
                <TurboLink
                  href={localePath(locale, cityPath)}
                  className="underline-offset-4 hover:underline"
                >
                  {experience.cityLabel}
                </TurboLink>
              </li>
              <li className="text-muted-foreground">
                {t(`categories.${experience.category}`)}
              </li>
              {badge && (
                <li className="bg-accent text-accent-foreground type-small rounded-full px-3 py-1 font-medium">
                  {t(`audience.${badge}`)}
                </li>
              )}
            </ul>
            <div className="flex items-center gap-2">
              <ShareButton
                url={url}
                title={experience.title}
                text={shareText}
                label={t("detail.share.label")}
                copiedLabel={t("detail.share.copied")}
              />
              <a
                href={whatsAppShareUrl(shareText, url)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("detail.share.whatsapp")}
                className={buttonVariants({
                  variant: "outline",
                  size: "icon-lg",
                  className: "rounded-full",
                })}
              >
                <Icons.MessageCircle aria-hidden className="size-4" />
              </a>
              <SaveButton
                experienceId={experience.id}
                title={experience.title}
                className="bg-background border shadow-none"
              />
              <ReportButton
                targetType="EXPERIENCE"
                targetId={experience.id}
                iconOnly
              />
            </div>
          </div>
        </header>

        <Gallery
          images={experience.images}
          slug={experience.slug}
          label={t("detail.gallery.label")}
          placeholderLabel={ui.image.placeholder}
          altFor={(index, total) =>
            t("detail.gallery.photo", {
              index,
              total,
              title: experience.title,
            })
          }
        />

        <div className="grid grid-cols-1 gap-y-10 lg:grid-cols-[minmax(0,1fr)_23.5rem] lg:gap-x-14">
          <div className="flex flex-col gap-6 lg:col-start-1">
            <p className="type-title text-foreground">
              <bdi>
                {t("detail.host.hostedBy", { name: experience.host.name })}
              </bdi>
            </p>
            <Facts {...section} />
          </div>

          <aside
            id="booking"
            aria-labelledby="booking-title"
            className="scroll-mt-24 lg:col-start-2 lg:row-span-2 lg:row-start-1"
          >
            <div className="bg-card flex flex-col gap-5 rounded-xl border p-5 sm:p-6 lg:sticky lg:top-24">
              <div className="flex flex-col gap-1">
                <h2 id="booking-title" className="sr-only">
                  {t("detail.booking.title")}
                </h2>
                <PriceTag
                  ui={ui}
                  halalas={experience.priceHalalas}
                  currency={experience.currency}
                  from={false}
                  size="lg"
                />
              </div>
              <BookingPanel
                slug={experience.slug}
                initialSlots={experience.slots}
                priceHalalas={experience.priceHalalas}
                currency={experience.currency}
                timezone={experience.timezone}
                cityLabel={experience.cityLabel}
                minGuests={experience.minGuests}
                maxGuests={experience.maxGuests}
                locale={locale}
                invitedSlotId={invitedSlotId}
              />
            </div>
          </aside>

          <div className="flex flex-col gap-10 lg:col-start-1">
            <section aria-labelledby="about" className="flex flex-col gap-4">
              <h2 id="about" className="type-h3 text-foreground">
                {t("detail.about")}
              </h2>
              <p className="type-body text-foreground measure text-pretty whitespace-pre-line">
                <bdi>{experience.description}</bdi>
              </p>
            </section>
            <CheckList
              id="highlights"
              title={t("detail.highlights")}
              items={experience.highlights}
            />
            <CheckList
              id="included"
              title={t("detail.included")}
              items={experience.included}
            />
            <CheckList
              id="to-bring"
              title={t("detail.toBring")}
              items={experience.toBring}
            />
            <MeetingPoint {...section} />
            <Policy {...section} />
            <HostCard {...section} />
          </div>
        </div>

        <hr className="border-border" />
        <Reviews experience={experience} t={t} ui={ui} />

        {similar.length > 0 && (
          <section aria-labelledby="similar" className="flex flex-col gap-6">
            <SectionHeading
              headingId="similar"
              title={t("detail.similar.title")}
            />
            <ExperienceRail
              experiences={similar}
              ui={ui}
              t={t}
              labelledBy="similar"
            />
          </section>
        )}
      </PageContainer>

      {/* Phone booking bar: sits above the tab bar, links to the booking panel. */}
      <div className="bg-background/95 border-border/70 fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t backdrop-blur-md md:bottom-0 md:pb-[env(safe-area-inset-bottom)] lg:hidden">
        <div className="mx-auto flex h-[4.5rem] max-w-[1280px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 flex-col">
            <PriceTag
              ui={ui}
              halalas={experience.priceHalalas}
              currency={experience.currency}
              from={false}
            />
            {nextSlot && (
              <p className="type-caption text-muted-foreground truncate">
                {t("detail.booking.nextDate", {
                  date: formatDate(nextSlot.startsAt, {
                    locale,
                    timeZone: experience.timezone,
                    dateStyle: undefined,
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  }),
                })}
              </p>
            )}
          </div>
          <a
            href="#booking"
            className={buttonVariants({
              size: "lg",
              className: "h-12 shrink-0 rounded-lg px-6 text-base",
            })}
          >
            {t("detail.booking.check")}
          </a>
        </div>
      </div>
    </>
  );
};
