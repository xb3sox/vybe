import { formatDate, formatNumber } from "@workspace/i18n";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { ExperienceGrid } from "~/modules/common/components/experience-card";
import {
  PageContainer,
  SectionHeading,
} from "~/modules/common/components/headings";
import { Pager, pageNumbers } from "~/modules/common/components/pager";
import { RatingStars } from "~/modules/common/components/rating-stars";
import { getUi } from "~/modules/common/components/ui.server";
import { TurboLink } from "~/modules/common/turbo-link";
import { ExperienceItem } from "~/modules/experiences/components/experience-item";
import { VerifiedHostBadge } from "~/modules/experiences/components/verified-host-badge";

import { ProfileAvatar } from "./profile-avatar";
import { ReportButton } from "./report/report-button";

import type { PublicProfileData } from "./lib/server";

interface ProfileViewProps {
  readonly profile: PublicProfileData;
  readonly locale: string;
  /** The signed-in viewer, if any: owners get "edit", everyone else gets "report". */
  readonly viewerId: string | null;
}

/** `/profile/[id]`: name, photo, bio, member since, host badge, listings and reviews. No PII. */
export const ProfileView = async ({
  profile,
  locale,
  viewerId,
}: ProfileViewProps) => {
  const [{ t }, { t: tExperiences }, ui] = await Promise.all([
    getTranslation({ ns: "profile", locale }),
    getTranslation({ ns: "experiences", locale }),
    getUi(locale),
  ]);
  const isOwner = viewerId === profile.id;
  /* Never an email-derived name: the API sends "" for those. */
  const name = profile.name || t("public.anonymous");
  const { reviews } = profile;
  const totalPages = Math.max(1, Math.ceil(reviews.total / reviews.pageSize));
  const base = pathsConfig.profile(profile.id);

  return (
    <PageContainer>
      <header className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-center gap-4 sm:gap-6">
          <ProfileAvatar
            name={name}
            image={profile.image}
            alt={t("public.avatar", { name })}
          />
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="type-h1 text-foreground text-balance">
              <bdi>{name}</bdi>
            </h1>
            <p className="type-small text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
              {profile.isHost && (
                <span className="bg-accent text-accent-foreground type-small inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium">
                  <Icons.BadgeCheck aria-hidden className="size-4" />
                  {t("public.host")}
                </span>
              )}
              <span>
                {t("public.memberSince", {
                  date: formatDate(profile.memberSince, {
                    locale,
                    dateStyle: undefined,
                    month: "long",
                    year: "numeric",
                  }),
                })}
              </span>
            </p>
            {profile.isVerified && (
              <VerifiedHostBadge t={tExperiences} withHint />
            )}
            {profile.rating.count > 0 && (
              <p className="type-small text-foreground">
                <RatingStars
                  ui={ui}
                  rating={profile.rating.average}
                  reviewCount={profile.rating.count}
                  variant="full"
                />
              </p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isOwner ? (
            <TurboLink
              href={pathsConfig.account.index}
              className={buttonVariants({
                variant: "outline",
                className: "min-h-11 rounded-full",
              })}
            >
              {t("edit.title")}
            </TurboLink>
          ) : (
            <ReportButton targetType="USER" targetId={profile.id} />
          )}
        </div>
      </header>

      <section aria-labelledby="about" className="flex flex-col gap-3">
        <SectionHeading as="h2" headingId="about" title={t("public.about")} />
        <p className="type-body text-foreground measure text-pretty whitespace-pre-line">
          {profile.bio ? (
            <bdi>{profile.bio}</bdi>
          ) : (
            <span className="text-muted-foreground">{t("public.noBio")}</span>
          )}
        </p>
      </section>

      {profile.isHost && (
        <section aria-labelledby="listings" className="flex flex-col gap-6">
          <SectionHeading
            as="h2"
            headingId="listings"
            title={t("public.listings", { name })}
          />
          {profile.listings.length === 0 ? (
            <p className="type-body text-muted-foreground">
              {t("public.noListings")}
            </p>
          ) : (
            <ExperienceGrid>
              {profile.listings.map((experience, index) => (
                <ExperienceItem
                  key={experience.id}
                  experience={experience}
                  ui={ui}
                  t={tExperiences}
                  priority={index < 4}
                />
              ))}
            </ExperienceGrid>
          )}
        </section>
      )}

      {profile.isHost && (
        <section aria-labelledby="reviews" className="flex flex-col gap-6">
          <SectionHeading
            as="h2"
            headingId="reviews"
            title={t("public.reviews")}
            description={
              profile.rating.count > 0
                ? t("public.rating", {
                    rating: formatNumber(profile.rating.average, {
                      locale,
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    }),
                    count: formatNumber(profile.rating.count, { locale }),
                  })
                : undefined
            }
          />
          {reviews.items.length === 0 ? (
            <p className="type-body text-muted-foreground">
              {t("public.noReviews")}
            </p>
          ) : (
            <ul className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
              {reviews.items.map((review) => (
                <li key={review.id}>
                  <article className="flex flex-col gap-2">
                    <p className="type-body text-foreground flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
                      <bdi>{review.author.name || t("public.anonymous")}</bdi>
                      <RatingStars
                        ui={ui}
                        rating={review.rating}
                        reviewCount={Number.MAX_SAFE_INTEGER}
                        variant="full"
                        showCount={false}
                      />
                    </p>
                    <p className="type-small text-muted-foreground">
                      <TurboLink
                        href={pathsConfig.experiences.experience(
                          review.experience.slug,
                        )}
                        className="underline-offset-4 hover:underline"
                      >
                        {t("public.reviewOn", {
                          title: review.experience.title,
                        })}
                      </TurboLink>
                      {" · "}
                      <time dateTime={review.createdAt}>
                        {formatDate(review.createdAt, {
                          locale,
                          dateStyle: "medium",
                        })}
                      </time>
                    </p>
                    <p className="type-body text-foreground measure text-pretty whitespace-pre-line">
                      <bdi>{review.comment}</bdi>
                    </p>
                    {review.hostReply && (
                      <div className="border-border ms-1 flex flex-col gap-1 border-s-2 ps-4">
                        <p className="type-small text-foreground font-medium">
                          {t("public.hostReply")}
                        </p>
                        <p className="type-body text-muted-foreground measure text-pretty whitespace-pre-line">
                          <bdi>{review.hostReply}</bdi>
                        </p>
                      </div>
                    )}
                  </article>
                </li>
              ))}
            </ul>
          )}
          <Pager
            page={reviews.page}
            totalPages={totalPages}
            hrefFor={(page) => `${base}?page=${page}`}
            labels={{
              nav: t("public.reviewPages"),
              previous: t("public.previous"),
              next: t("public.next"),
              current: t(
                "public.current",
                pageNumbers(reviews.page, totalPages, locale),
              ),
            }}
          />
        </section>
      )}
    </PageContainer>
  );
};
