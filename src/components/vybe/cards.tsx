"use client";

// R15 homepage card system: the one featured editorial card. Standard
// grid/rail cards stay in ExperienceCard.tsx.
// [R35-F2] the image-led category tile (CategoryCard) was removed here: dead
// since the R24 filter simplification retired the duplicate category-tile
// section (verified zero importers repo-wide), together with its private
// CATEGORY_IMAGES map + categoryImage helper.
// R45 (Airbnb-pattern simplification, user mandate): the featured card joins
// the ExperienceCard anatomy — borderless image + type, no card chrome, no
// on-photo chips. Removed: the category chip and "Next {weekday}" badge on
// the photo (the time survives as the first quiet content line), the host
// row and the spots-left count (ExperienceView renders all of it), and the
// static shadow-rest elevation.
// R44 (P1-d): same anatomy as ExperienceCard, scaled for the 2x2 editorial
// slot — badge (cardBadge) + title, category · duration, price, rating only
// when reviews exist. The tagline and the meta row's city are gone (noise
// per R44); the "Next {weekday}" line survives — for a "This weekend"
// section the day IS the decision information.
// R48 (visual polish — same scaled language as ExperienceCard): the badge
// becomes the top-start translucent overlay pill on the photo (the one R45
// "nothing on the photo" exception — the pill, not a chip row), the wrapper
// briefly got .card-lift (retired by R49 below), and the text column's rhythm
// normalizes to space-y-1.5 at the larger type scale.
// R49 (hover diet + chip line, user mandate): mirrors ExperienceCard — no
// .card-lift, no image zoom (the ONE hover is the photo's 200ms opacity dim),
// and the plain category text line becomes the CategoryChip row (chip +
// quiet duration text, gap-2 at this scale).
import { memo } from "react";
import type { ExperienceDTO } from "@/lib/types";
import { CATEGORY_LABELS } from "@/lib/constants";
import { CategoryChip, FavoriteButton, RatingStars, VybeImage, formatDuration, formatPrice } from "./bits";
import { cardBadge } from "./ExperienceCard";

// THE featured editorial card ("This weekend" section, lg:col-span-2 lg:row-span-2).
export const FeaturedExperienceCard = memo(function FeaturedExperienceCard({
  exp,
  favorited = false,
  onOpen,
  onToggleFavorite,
}: {
  exp: ExperienceDTO;
  favorited?: boolean;
  onOpen: (id: string) => void;
  onToggleFavorite?: (id: string) => void;
}) {
  const img = exp.images[0] || "/img/hero-fallback.jpg";
  const badge = cardBadge(exp);
  const slot = exp.nextSlotAt ? new Date(exp.nextSlotAt) : null;
  const weekday =
    slot && !Number.isNaN(slot.getTime())
      ? slot.toLocaleDateString("en-US", { weekday: "long" })
      : null;

  return (
    <article className="group relative flex h-full flex-col text-start">
      {/* stretched link-style overlay keeps a single open target (same pattern as
          ExperienceCard; R48: --ring focus token per R36/QA3-3) */}
      <button
        type="button"
        className="absolute inset-0 z-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring"
        aria-label={`${exp.title} · ${CATEGORY_LABELS[exp.category] || exp.category} ${formatDuration(exp.durationMins)} in ${exp.city}, ${formatPrice(exp.price)} per person`}
        onClick={() => onOpen(exp.id)}
      />
      <div className="pointer-events-none relative z-10 flex flex-1 flex-col">
        {/* the image absorbs the grid row's extra height (flex-1 + absolute
            cover) so ragged copy can never open a hole below — same contract
            as before, now in a borderless rounded photo carrying the badge
            pill (start) + heart (end) */}
        <div className="relative min-h-[200px] flex-1 overflow-hidden rounded-2xl bg-muted">
          <VybeImage
            src={img}
            alt={exp.title}
            sizes="(max-width: 1024px) 100vw, 66vw"
            className="absolute inset-0 h-full w-full transition-opacity duration-200 group-hover:opacity-90 motion-reduce:transition-none"
          />
          {badge && (
            /* R48: same translucent photo-overlay pill as ExperienceCard, scaled
               up one step (12px type, start-3) for the 2x2 slot — text/logic
               untouched (cardBadge) */
            <span className="absolute start-3 top-3 rounded-full border border-border/40 bg-background/95 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-foreground backdrop-blur">
              {badge}
            </span>
          )}
          <div className="absolute end-3 top-3">
            {onToggleFavorite && (
              <FavoriteButton
                favorited={favorited}
                title={exp.title}
                onToggle={() => onToggleFavorite(exp.id)}
              />
            )}
          </div>
        </div>

        <div className="flex flex-col space-y-1.5 pt-4">
          {weekday && (
            /* [R23] "Next {weekday}" not "This {weekday}": nextSlotAt is the
                listing's next slot overall, which inside the "This weekend"
                section could be a mid-week day — the old label implied it was
                part of the weekend. R45: moved off the photo into the content
                column as the lead quiet line. */
            <p className="text-xs font-bold text-foreground">Next {weekday}</p>
          )}
          <h3 className="font-display text-lg font-bold leading-snug line-clamp-2 sm:text-xl">
            {exp.title}
          </h3>
          {/* R49: the CategoryChip row — the same component the detail page
              renders — color-codes the category; duration stays quiet text. */}
          <div className="flex flex-wrap items-center gap-2">
            <CategoryChip categoryKey={exp.category} />
            <span className="text-sm text-muted-foreground">{formatDuration(exp.durationMins)}</span>
          </div>
          {/* one price grammar across the card family — bold amount + muted
              "/ person"; flat per-person price in the model, no "From" (R44 §4) */}
          <div className="flex items-baseline gap-1.5">
            <span className="text-base font-bold">{formatPrice(exp.price)}</span>
            <span className="text-xs text-muted-foreground">/ person</span>
          </div>
          {exp.reviewCount > 0 && (
            /* rating only when real reviews exist (R44: never fake it) */
            <div className="flex items-center gap-1">
              <RatingStars rating={exp.rating} />
              <span className="text-xs text-muted-foreground" aria-label={`${exp.reviewCount} reviews`}>
                ({exp.reviewCount})
              </span>
            </div>
          )}
        </div>
      </div>
    </article>
  );
});
