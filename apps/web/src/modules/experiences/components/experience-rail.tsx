import { cn } from "@workspace/ui";

import { ExperienceItem } from "./experience-item";

import type { ExperienceCardDto } from "@workspace/api/lib/experiences";
import type { TFunction } from "@workspace/i18n";
import type { UiLabels } from "~/modules/common/components/ui-labels";

interface ExperienceRailProps {
  readonly experiences: ExperienceCardDto[];
  readonly ui: UiLabels;
  readonly t: TFunction<"experiences">;
  /** Id of the heading that names this list. */
  readonly labelledBy: string;
  readonly priority?: boolean;
  readonly className?: string;
}

/**
 * A row of listings: swipeable with snap on phones (the next card peeks in, so
 * it reads as a row), a four-column grid from `lg` up. No JavaScript.
 */
export const ExperienceRail = ({
  experiences,
  ui,
  t,
  labelledBy,
  priority,
  className,
}: ExperienceRailProps) => (
  <ul
    aria-labelledby={labelledBy}
    className={cn(
      "-mx-4 flex snap-x snap-mandatory scroll-px-4 [scrollbar-width:none] gap-4 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-4 lg:gap-x-6 lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden",
      className,
    )}
  >
    {experiences.map((experience, index) => (
      <li
        key={experience.id}
        className="w-[78%] max-w-80 shrink-0 snap-start sm:w-[44%] lg:w-auto lg:max-w-none"
      >
        <ExperienceItem
          experience={experience}
          ui={ui}
          t={t}
          priority={priority && index < 2}
          sizes="(min-width: 1280px) 296px, (min-width: 1024px) 23vw, (min-width: 640px) 44vw, 78vw"
        />
      </li>
    ))}
  </ul>
);
