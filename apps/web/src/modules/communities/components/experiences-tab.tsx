import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { ExperienceGrid } from "~/modules/common/components/experience-card";
import { SectionHeading } from "~/modules/common/components/headings";
import { getUi } from "~/modules/common/components/ui.server";
import { TurboLink } from "~/modules/common/turbo-link";
import { ExperienceItem } from "~/modules/experiences/components/experience-item";
import { localePath } from "~/modules/experiences/lib/links";

import type { ExperienceCardDto } from "@workspace/api/lib/experiences";
import type { TFunction } from "@workspace/i18n";

interface ExperiencesTabProps {
  readonly experiences: ExperienceCardDto[];
  readonly locale: string;
  readonly t: TFunction<"communities">;
}

/** Public experiences shared in this community or matching what its members love. */
export const ExperiencesTab = async ({
  experiences,
  locale,
  t,
}: ExperiencesTabProps) => {
  const [{ t: tx }, ui] = await Promise.all([
    getTranslation({ ns: "experiences", locale }),
    getUi(locale),
  ]);

  return (
    <section className="flex flex-col gap-6">
      <SectionHeading
        title={t("experiences.title")}
        description={t("experiences.description")}
      />
      {experiences.length === 0 ? (
        <EmptyState
          icon={<Icons.Compass aria-hidden className="size-8" />}
          title={t("experiences.empty.title")}
          description={t("experiences.empty.body")}
          action={
            <TurboLink
              href={localePath(locale, pathsConfig.experiences.index)}
              className={buttonVariants({
                className: "h-11 rounded-full px-6",
              })}
            >
              {t("experiences.empty.action")}
            </TurboLink>
          }
        />
      ) : (
        <ExperienceGrid>
          {experiences.map((experience, index) => (
            <ExperienceItem
              key={experience.id}
              experience={experience}
              ui={ui}
              t={tx}
              priority={index < 4}
            />
          ))}
        </ExperienceGrid>
      )}
    </section>
  );
};
