"use client";

// "This weekend": an editorial photo bento built ONLY on the ratio system, so
// every edge aligns by construction:
//   - 5+ items: 4 columns from md; the lead tile spans 2x2 as a square and
//     four square tiles fill the other 2x2 (2w+gap == 2w+gap, no stragglers).
//   - 3-4 items: the same idea on 3 columns (lead 2x2 + two squares).
//   - 2 items: two equal card-ratio tiles.
// Text sits ON the photo (bottom scrim), so tile height is pure ratio and
// never depends on title length. Below md the lead goes full width (card
// ratio) over a 2-up row of squares, still with no holes.

import { MapPin } from "lucide-react";
import type { ExperienceDTO } from "@/lib/types";
import { FeaturedBadge, MediaFrame, formatDuration, formatPrice } from "../bits";
import { PageSection, SectionHead } from "./primitives";
import { BrowseAllAction } from "./RailSection";
import { cn } from "@/lib/utils";

function WeekendTile({
  exp,
  variant = "small",
  onOpen,
  className,
}: {
  exp: ExperienceDTO;
  /** lead: card ratio, square from md (spans 2x2) · pair: card ratio · small: square */
  variant?: "lead" | "pair" | "small";
  onOpen: (id: string) => void;
  className?: string;
}) {
  const lead = variant !== "small";
  return (
    <button
      type="button"
      onClick={() => onOpen(exp.id)}
      aria-label={`${exp.title} in ${exp.city}, ${formatDuration(exp.durationMins)}, ${formatPrice(exp.price)} per person`}
      className={cn(
        "group block w-full cursor-pointer rounded-2xl text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className
      )}
    >
      <MediaFrame
        src={exp.images[0] || "/img/hero-fallback.jpg"}
        alt=""
        ratio={lead ? "card" : "square"}
        className={variant === "lead" ? "md:aspect-square" : undefined}
        sizes={lead ? "(max-width: 768px) 100vw, 50vw" : "(max-width: 768px) 50vw, 25vw"}
        imageClassName="transition-transform duration-500 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
      >
        <span aria-hidden className="absolute inset-0 bg-linear-to-t from-black/85 via-black/30 to-transparent" />
        {lead && exp.featured && <FeaturedBadge className="absolute start-4 top-4 sm:start-5 sm:top-5" />}
        <span className={cn("absolute inset-x-0 bottom-0 text-white", lead ? "p-5 sm:p-7" : "p-3.5 sm:p-4")}>
          <span
            className={cn(
              "block font-display font-bold tracking-[-0.015em] text-balance",
              lead ? "text-2xl leading-[1.1] sm:text-[2rem]" : "line-clamp-2 text-[15px] leading-snug sm:text-base"
            )}
          >
            {exp.title}
          </span>
          <span className={cn("mt-1.5 flex items-center gap-1 text-white/80", lead ? "text-sm sm:text-[15px]" : "text-xs sm:text-[13px]")}>
            {lead && <MapPin size={14} aria-hidden className="shrink-0" />}
            <span className="truncate">
              {exp.city}
              {lead ? ` · ${formatDuration(exp.durationMins)}` : ""}
            </span>
          </span>
          <span className={cn("mt-2 flex items-baseline gap-1", !lead && "hidden sm:flex")}>
            <span className={cn("font-display font-bold", lead ? "text-lg sm:text-xl" : "text-sm")}>{formatPrice(exp.price)}</span>
            <span className="text-xs text-white/75">/ person</span>
          </span>
        </span>
      </MediaFrame>
    </button>
  );
}

export function WeekendSection({
  items,
  onOpen,
  onBrowse,
}: {
  items: ExperienceDTO[];
  onOpen: (id: string) => void;
  onBrowse: () => void;
}) {
  const n = items.length >= 5 ? 5 : items.length >= 3 ? 3 : items.length;
  if (n < 2) return null;
  const [lead, ...rest] = items.slice(0, n);

  return (
    <PageSection aria-labelledby="weekend-heading">
      <SectionHead
        titleId="weekend-heading"
        title="This weekend"
        sub="What's on between Friday and Sunday"
        action={<BrowseAllAction onClick={onBrowse} />}
      />
      {n === 2 ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 sm:gap-6">
          {[lead, ...rest].map((exp) => (
            <WeekendTile key={exp.id} exp={exp} variant="pair" onOpen={onOpen} />
          ))}
        </div>
      ) : (
        <div className={cn("mt-6 grid grid-cols-2 gap-4 sm:gap-6", n === 5 ? "md:grid-cols-4" : "md:grid-cols-3")}>
          <WeekendTile exp={lead} variant="lead" onOpen={onOpen} className="col-span-2 md:row-span-2" />
          {rest.map((exp) => (
            <WeekendTile key={exp.id} exp={exp} onOpen={onOpen} />
          ))}
        </div>
      )}
    </PageSection>
  );
}

export function WeekendSkeleton() {
  return (
    <PageSection aria-busy="true" aria-label="Loading this weekend">
      <SectionHead title="This weekend" sub="What's on between Friday and Sunday" />
      <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-4">
        <div className="vybe-skeleton col-span-2 aspect-card rounded-2xl md:row-span-2 md:aspect-square" />
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="vybe-skeleton aspect-square rounded-2xl" />
        ))}
      </div>
    </PageSection>
  );
}
