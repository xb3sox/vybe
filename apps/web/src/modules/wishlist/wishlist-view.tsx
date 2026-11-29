import { formatNumber } from "@workspace/i18n";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { ExperienceGrid } from "~/modules/common/components/experience-card";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { Pager, pageNumbers } from "~/modules/common/components/pager";
import { getUi } from "~/modules/common/components/ui.server";
import { TurboLink } from "~/modules/common/turbo-link";
import { ExperienceItem } from "~/modules/experiences/components/experience-item";

import type { WishlistData } from "./lib/server";

interface WishlistViewProps {
  readonly data: WishlistData;
  readonly locale: string;
}

/** `/wishlist`: the guest's saved experiences, drawn with the shared card. */
export const WishlistView = async ({ data, locale }: WishlistViewProps) => {
  const [{ t }, { t: tExperiences }, ui] = await Promise.all([
    getTranslation({ ns: "wishlist", locale }),
    getTranslation({ ns: "experiences", locale }),
    getUi(locale),
  ]);
  const numbers = pageNumbers(data.page, data.totalPages, locale);

  return (
    <PageContainer>
      <PageHeader
        title={t("title")}
        description={
          data.total > 0
            ? t("saved", { count: formatNumber(data.total, { locale }) })
            : t("description")
        }
      />

      {data.items.length === 0 ? (
        <EmptyState
          size="lg"
          icon={<Icons.Heart aria-hidden className="size-8" />}
          title={t("empty.title")}
          description={t("empty.body")}
          action={
            <TurboLink
              href={pathsConfig.experiences.index}
              className={buttonVariants({
                className: "h-11 rounded-full px-6",
              })}
            >
              {t("empty.action")}
            </TurboLink>
          }
        />
      ) : (
        <>
          <ExperienceGrid>
            {data.items.map((experience, index) => (
              <ExperienceItem
                key={experience.id}
                experience={experience}
                ui={ui}
                t={tExperiences}
                priority={index < 4}
                headingLevel="h2"
              />
            ))}
          </ExperienceGrid>
          <Pager
            page={data.page}
            totalPages={data.totalPages}
            hrefFor={(page) => `${pathsConfig.wishlist}?page=${page}`}
            labels={{
              nav: t("page.label"),
              previous: t("page.previous"),
              next: t("page.next"),
              current: t("page.current", numbers),
            }}
          />
        </>
      )}
    </PageContainer>
  );
};
