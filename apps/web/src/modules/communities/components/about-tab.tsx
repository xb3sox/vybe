import { formatDate, formatNumber } from "@workspace/i18n";
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui-web/avatar";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { SectionHeading } from "~/modules/common/components/headings";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { getMembers } from "../lib/data";
import { RemoveMemberButton } from "./remove-member-button";

import type { CommunityDetailDto } from "@workspace/api/lib/communities";
import type { TFunction } from "@workspace/i18n";

interface AboutTabProps {
  readonly detail: CommunityDetailDto;
  readonly locale: string;
  readonly t: TFunction<"communities">;
  readonly basePath: string;
  readonly membersPage: number;
}

const Members = async ({
  detail,
  locale,
  t,
  basePath,
  membersPage,
}: AboutTabProps) => {
  const { community, viewer } = detail;

  /* Who joined is for members only (and the list route refuses everyone else). */
  if (!viewer.isMember) {
    return (
      <p className="type-small text-muted-foreground">
        {t("about.membersHint")}
      </p>
    );
  }

  const members = await getMembers(community.slug, membersPage);
  if (!members) return null;

  return (
    <div className="flex flex-col gap-3">
      <ul className="grid gap-1 sm:grid-cols-2">
        {members.items.map((member) => {
          const name = member.name || t("about.guest");

          return (
            <li
              key={member.id}
              className="flex min-w-0 items-center gap-3 rounded-xl px-1"
            >
              <TurboLink
                href={localePath(locale, pathsConfig.profile(member.id))}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-3"
              >
                <Avatar className="size-9 shrink-0">
                  <AvatarImage src={member.image ?? undefined} alt="" />
                  <AvatarFallback className="bg-accent text-accent-foreground">
                    {Array.from(name)[0]?.toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <span className="type-body text-foreground truncate">
                  {name}
                </span>
                {member.isOwner && (
                  <span className="bg-accent text-accent-foreground type-caption shrink-0 rounded-full px-2 py-0.5">
                    {t("detail.owner")}
                  </span>
                )}
              </TurboLink>
              {viewer.isOwner && !member.isOwner && (
                <RemoveMemberButton
                  slug={community.slug}
                  userId={member.id}
                  name={name}
                />
              )}
            </li>
          );
        })}
      </ul>
      {members.page < members.totalPages && (
        <TurboLink
          href={`${basePath}?tab=about&members=${members.page + 1}`}
          className="type-small text-primary inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
        >
          {t("about.more")}
        </TurboLink>
      )}
    </div>
  );
};

/** What the community is, who it is for, its rules and (for members) who is in it. */
export const AboutTab = (props: AboutTabProps) => {
  const { detail, locale, t } = props;
  const { community } = detail;

  return (
    <div className="flex max-w-3xl flex-col gap-10">
      <section className="flex flex-col gap-4">
        <SectionHeading title={t("about.title")} />
        <p className="type-body text-foreground measure text-pretty">
          {community.description}
        </p>
        <dl className="type-small grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {community.cityLabel && (
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">{t("about.city")}</dt>
              <dd className="text-foreground flex items-center gap-1.5 font-medium">
                <Icons.MapPin aria-hidden className="size-4" />
                {community.cityLabel}
              </dd>
            </div>
          )}
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t("about.created")}</dt>
            <dd className="text-foreground font-medium">
              {formatDate(new Date(community.createdAt), { locale })}
            </dd>
          </div>
        </dl>
      </section>

      <section className="bg-accent/40 flex flex-col gap-2 rounded-xl border p-4">
        <h3 className="type-title text-foreground">{t("about.rules.title")}</h3>
        <p className="type-small text-muted-foreground text-pretty">
          {t("about.rules.body")}
        </p>
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeading
          as="h3"
          title={t("about.membersTitle")}
          description={t("detail.members", {
            count: formatNumber(community.memberCount, { locale }),
          })}
        />
        <Members {...props} />
      </section>
    </div>
  );
};
