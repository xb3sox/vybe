import { formatMoney, formatNumber } from "@workspace/i18n";
import {
  BookingStatus,
  ExperienceStatus,
  PayoutStatus,
} from "@workspace/shared/constants";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import {
  ExperienceCard,
  ExperienceGrid,
} from "~/modules/common/components/experience-card";
import {
  PageContainer,
  PageHeader,
  SectionHeading,
} from "~/modules/common/components/headings";
import { ImagePlaceholder } from "~/modules/common/components/image-placeholder";
import { PriceTag } from "~/modules/common/components/price-tag";
import { RatingStars } from "~/modules/common/components/rating-stars";
import {
  ExperienceGridSkeleton,
  ListRowSkeleton,
  SkeletonGroup,
  StatCardSkeleton,
  TextSkeleton,
} from "~/modules/common/components/skeletons";
import { StatCard } from "~/modules/common/components/stat-card";
import { StatusBadge } from "~/modules/common/components/status-badge";
import { getUi } from "~/modules/common/components/ui.server";
import { LanguageSwitcher } from "~/modules/common/layout/site/language-switcher";
import { ThemeModeToggle } from "~/modules/common/layout/site/theme-mode-toggle";
import { TurboLink } from "~/modules/common/turbo-link";

import { ControlsDemo } from "./controls";
import { ColourDemo, LogoDemo, TypeDemo } from "./foundations";

const CARDS = [
  { key: "one", price: 18_000, rating: 4.9, reviews: 128, badge: true },
  { key: "two", price: 12_000, rating: 4.7, reviews: 64, badge: false },
  { key: "three", price: 26_050, rating: 5, reviews: 2, badge: false },
  { key: "four", price: 45_000, rating: 4.8, reviews: 31, badge: false },
] as const;

const TONES = ["sand", "henna", "dusk", "clay"] as const;

const Block = ({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: string;
  children: React.ReactNode;
}) => (
  <section aria-labelledby={id} className="flex flex-col gap-6">
    <SectionHeading headingId={id} title={title} description={note} />
    {children}
  </section>
);

/** `/design`: every shared primitive on one page. Not indexed, not linked from the site. */
export const StyleGuide = async () => {
  const [{ t }, ui] = await Promise.all([
    getTranslation({ ns: "shell" }),
    getUi(),
  ]);
  const { locale } = ui;

  return (
    <PageContainer>
      <PageHeader
        title={t("design.title")}
        description={t("design.description")}
        actions={
          <>
            <LanguageSwitcher />
            <ThemeModeToggle />
          </>
        }
      />

      <Block
        id="design-logo"
        title={t("design.sections.logo")}
        note={t("design.notes.logo")}
      >
        <LogoDemo />
      </Block>

      <Block
        id="design-colour"
        title={t("design.sections.colour")}
        note={t("design.notes.colour")}
      >
        <ColourDemo />
      </Block>

      <Block
        id="design-type"
        title={t("design.sections.type")}
        note={t("design.notes.type")}
      >
        <TypeDemo t={t} />
      </Block>

      <Block id="design-buttons" title={t("design.sections.buttons")}>
        <ControlsDemo />
      </Block>

      <Block id="design-cards" title={t("design.sections.cards")}>
        <ExperienceGrid>
          {CARDS.map((card) => (
            <ExperienceCard
              key={card.key}
              ui={ui}
              href={pathsConfig.experiences.index}
              seed={card.key}
              title={t(`design.sample.cards.${card.key}.title`)}
              city={t(`design.sample.cards.${card.key}.city`)}
              priceHalalas={card.price}
              rating={card.rating}
              reviewCount={card.reviews}
              badge={card.badge ? t("design.sample.badge") : undefined}
            />
          ))}
        </ExperienceGrid>
      </Block>

      <Block
        id="design-placeholders"
        title={t("design.sections.placeholders")}
        note={t("design.notes.placeholders")}
      >
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {TONES.map((tone) => (
            <ImagePlaceholder
              key={tone}
              tone={tone}
              label={ui.image.placeholder}
              className="aspect-4/3 rounded-xl"
            >
              {tone === "henna" && <Icons.ImageIcon className="size-8" />}
            </ImagePlaceholder>
          ))}
        </div>
      </Block>

      <Block
        id="design-ratings"
        title={t("design.sections.ratings")}
        note={t("design.notes.ratings")}
      >
        <div className="flex flex-wrap items-center gap-x-10 gap-y-4">
          <RatingStars ui={ui} rating={4.8} reviewCount={128} />
          <RatingStars ui={ui} rating={4.3} reviewCount={57} variant="full" />
          <RatingStars ui={ui} rating={5} reviewCount={1} />
          <PriceTag ui={ui} halalas={18_000} />
          <PriceTag ui={ui} halalas={26_050} size="lg" />
          <PriceTag ui={ui} halalas={54_000} from={false} perPerson={false} />
        </div>
      </Block>

      <Block id="design-status" title={t("design.sections.status")}>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {Object.values(BookingStatus).map((status) => (
              <StatusBadge
                key={status}
                ui={ui}
                kind="booking"
                status={status}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {Object.values(ExperienceStatus).map((status) => (
              <StatusBadge
                key={status}
                ui={ui}
                kind="listing"
                status={status}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {Object.values(PayoutStatus).map((status) => (
              <StatusBadge key={status} ui={ui} kind="payout" status={status} />
            ))}
          </div>
        </div>
      </Block>

      <Block id="design-stats" title={t("design.sections.stats")}>
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label={t("design.sample.statBookings")}
            value={formatNumber(48, { locale })}
            hint={t("design.sample.statHint")}
            trend="up"
            icon={<Icons.CalendarDays />}
          />
          <StatCard
            label={t("design.sample.statEarnings")}
            value={formatMoney(1_264_000, { locale })}
            icon={<Icons.Wallet />}
          />
          <StatCard
            label={t("design.sample.statRating")}
            value={formatNumber(4.8, { locale, minimumFractionDigits: 1 })}
            icon={<Icons.Star />}
          />
        </div>
      </Block>

      <Block id="design-headings" title={t("design.sections.headings")}>
        <div className="bg-card flex flex-col gap-8 rounded-xl border p-6">
          <SectionHeading
            as="h3"
            title={t("design.sample.heading")}
            description={t("design.sample.sectionDescription")}
            action={
              <TurboLink
                href={pathsConfig.experiences.index}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                {t("design.sample.seeAll")}
                <Icons.ArrowRight aria-hidden className="rtl:rotate-180" />
              </TurboLink>
            }
          />
        </div>
      </Block>

      <Block id="design-empty" title={t("design.sections.empty")}>
        <div className="bg-card rounded-xl border">
          <EmptyState
            headingLevel="h3"
            title={t("design.sample.emptyTitle")}
            description={t("design.sample.emptyDescription")}
            action={
              <TurboLink
                href={pathsConfig.experiences.index}
                className={buttonVariants()}
              >
                {t("design.sample.emptyAction")}
              </TurboLink>
            }
          />
        </div>
      </Block>

      <Block id="design-skeletons" title={t("design.sections.skeletons")}>
        <SkeletonGroup label={ui.loading}>
          <ExperienceGridSkeleton count={4} />
          <div className="grid gap-6 md:grid-cols-3">
            <StatCardSkeleton />
            <ListRowSkeleton />
            <TextSkeleton />
          </div>
        </SkeletonGroup>
      </Block>
    </PageContainer>
  );
};
