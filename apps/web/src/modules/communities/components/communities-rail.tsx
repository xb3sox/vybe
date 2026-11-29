import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { SectionHeading } from "~/modules/common/components/headings";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { getTopCommunities } from "../lib/data";
import { CommunityCard } from "./community-card";

const RAIL_SIZE = 3;

/** Home page row: the busiest communities. Renders nothing when there are none. */
export const CommunitiesRail = async ({
  locale,
}: {
  readonly locale: string;
}) => {
  const [{ t }, list] = await Promise.all([
    getTranslation({ ns: "communities", locale }),
    getTopCommunities(locale, RAIL_SIZE),
  ]);

  if (list.items.length === 0) return null;

  return (
    <section aria-labelledby="home-communities" className="flex flex-col gap-6">
      <SectionHeading
        headingId="home-communities"
        title={t("home.title")}
        description={t("home.description")}
        action={
          <TurboLink
            href={localePath(locale, pathsConfig.communities.index)}
            className={buttonVariants({
              variant: "ghost",
              size: "sm",
              className: "rounded-full",
            })}
          >
            {t("home.seeAll")}
            <Icons.ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
          </TurboLink>
        }
      />
      <ul className="grid grid-cols-1 gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
        {list.items.map((community) => (
          <li key={community.id} className="min-w-0">
            <CommunityCard community={community} locale={locale} t={t} />
          </li>
        ))}
      </ul>
    </section>
  );
};
