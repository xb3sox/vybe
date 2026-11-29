import { formatNumber } from "@workspace/i18n";
import { ReportTargetType } from "@workspace/shared/constants";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { PageContainer } from "~/modules/common/components/headings";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";
import { ReportButton } from "~/modules/profile/report/report-button";

import { CommunityTab } from "../lib/params";
import { AboutTab } from "./about-tab";
import { CommunityCover } from "./community-card";
import { ExperiencesTab } from "./experiences-tab";
import { JoinButton } from "./join-button";
import { PostsTab } from "./posts-tab";

import type { CommunityDetailDto } from "@workspace/api/lib/communities";

interface CommunityViewProps {
  readonly detail: CommunityDetailDto;
  readonly locale: string;
  readonly tab: CommunityTab;
  readonly cursor?: string;
  readonly membersPage: number;
}

const TABS = [
  CommunityTab.POSTS,
  CommunityTab.EXPERIENCES,
  CommunityTab.ABOUT,
] as const;

/** `/communities/[slug]`: header with the join button, three tabs that are plain links, and the tab body. */
export const CommunityView = async ({
  detail,
  locale,
  tab,
  cursor,
  membersPage,
}: CommunityViewProps) => {
  const { t } = await getTranslation({ ns: "communities", locale });
  const { community, viewer } = detail;
  const basePath = localePath(
    locale,
    pathsConfig.communities.community(community.slug),
  );
  const indexPath = localePath(locale, pathsConfig.communities.index);

  return (
    <PageContainer className="gap-6 md:gap-8">
      <div className="flex flex-col gap-4">
        <TurboLink
          href={indexPath}
          className="type-small text-muted-foreground hover:text-foreground inline-flex min-h-11 w-fit items-center gap-1.5"
        >
          <Icons.ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t("detail.back")}
        </TurboLink>

        <CommunityCover
          seed={community.slug}
          icon={community.icon}
          label={t("detail.coverLabel", { name: community.name })}
          className="aspect-21/9 max-h-64 w-full rounded-2xl sm:aspect-3/1"
        />

        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="type-h1 text-foreground text-pretty">
              {community.name}
            </h1>
            <p className="type-small text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="type-numeric inline-flex items-center gap-1.5">
                <Icons.UsersRound aria-hidden className="size-4" />
                {t("detail.members", {
                  count: formatNumber(community.memberCount, { locale }),
                })}
              </span>
              {community.cityLabel && (
                <span className="inline-flex items-center gap-1.5">
                  <Icons.MapPin aria-hidden className="size-4" />
                  {community.cityLabel}
                </span>
              )}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <JoinButton
              slug={community.slug}
              name={community.name}
              isMember={viewer.isMember}
              isOwner={viewer.isOwner}
            />
            {!viewer.isOwner && (
              <ReportButton
                targetType={ReportTargetType.COMMUNITY}
                targetId={community.id}
                iconOnly
              />
            )}
          </div>
        </header>

        <p className="type-body text-muted-foreground measure text-pretty">
          {community.description}
        </p>

        <nav
          aria-label={t("detail.tabs.label")}
          className="-mx-4 flex gap-1 overflow-x-auto border-b px-4 sm:mx-0 sm:px-0"
        >
          {TABS.map((value) => (
            <TurboLink
              key={value}
              href={
                value === CommunityTab.POSTS
                  ? basePath
                  : `${basePath}?tab=${value}`
              }
              aria-current={tab === value ? "page" : undefined}
              className={cn(
                "type-small -mb-px inline-flex h-12 shrink-0 items-center border-b-2 px-4 font-medium whitespace-nowrap transition-colors duration-150",
                tab === value
                  ? "border-primary text-foreground"
                  : "text-muted-foreground hover:text-foreground border-transparent",
              )}
            >
              {t(`detail.tabs.${value}`)}
            </TurboLink>
          ))}
        </nav>
      </div>

      {tab === CommunityTab.POSTS && (
        <PostsTab
          detail={detail}
          locale={locale}
          t={t}
          basePath={basePath}
          cursor={cursor}
        />
      )}
      {tab === CommunityTab.EXPERIENCES && (
        <ExperiencesTab
          experiences={detail.linkedExperiences}
          locale={locale}
          t={t}
        />
      )}
      {tab === CommunityTab.ABOUT && (
        <AboutTab
          detail={detail}
          locale={locale}
          t={t}
          basePath={basePath}
          membersPage={membersPage}
        />
      )}
    </PageContainer>
  );
};
