"use client";

import { memo } from "react";
import { cn } from "@/lib/utils";
import type { ExperienceDTO } from "@/lib/types";
import { CATEGORY_LABELS } from "@/lib/constants";
import { CategoryChip, FavoriteButton, RatingStars, VybeImage, formatDuration, formatPrice } from "./bits";

// R44 (P1-d card polish): the card follows the canonical Airbnb Experiences
// anatomy, adapted to what the LIST DTO actually returns:
//   1. small badge (Featured/New — see cardBadge) + bold title
//   2. category · duration (muted, small)
//   3. price per guest (flat per-person priceCents in the model, so no "From"
//      hedging — bold amount + muted "/ person")
//   4. ★ 4.9 (count) — ONLY when reviewCount > 0 (a "New" placeholder rating
//      is exactly the faked signal R44 bans; the New badge covers that state)
// Everything else lives on the detail page. Kept from R45: the borderless
// image + heart, the stretched open-button as the single interactive target
// (D-12), the today-rail slot-time lead line (decision info, rail only) and
// the real ≤3-spots scarcity line. Memo rationale (E-F3): grids render up to
// 100 of these; stable callbacks at call sites keep the bailout real.
// R48 (visual polish — content/anatomy frozen): the badge moves onto the photo
// as a top-start translucent overlay pill (Airbnb pattern) so the text column
// is pure decision copy; hover briefly gained the .card-lift elevation + the
// image zoom (both retired by R49 below); the text
// rhythm is normalized to one uniform gap per line.
// R49 (hover diet + chip line, user mandate): no transform/shadow hover —
// .card-lift and the image zoom are gone; the ONE sanctioned hover is a
// 200ms opacity dim on the photo. The plain category text line becomes the
// detail page's CategoryChip row (chip + quiet duration text).

/** R44 badge rule — at most ONE badge, derived only from real DTO signals:
 * `featured` (admin-curated flag, present in the LIST select) wins, else
 * "New" when the listing was created within 30 days (createdAt is in the
 * LIST select). popularity is NOT a card signal — the trimmed LIST select
 * nulls it to 0 by design [B14], so no "Trending" badge is invented here. */
const NEW_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
export function cardBadge(exp: Pick<ExperienceDTO, "featured" | "createdAt">): "Featured" | "New" | null {
  if (exp.featured) return "Featured";
  const t = Date.parse(exp.createdAt ?? "");
  if (Number.isNaN(t)) return null;
  return Date.now() - t <= NEW_WINDOW_MS ? "New" : null;
}

export const ExperienceCard = memo(function ExperienceCard({
  exp,
  favorited = false,
  onOpen,
  onToggleFavorite,
  compact = false,
  nextSlotChip = false,
  hideBadge = false,
}: {
  exp: ExperienceDTO;
  favorited?: boolean;
  onOpen: (id: string) => void;
  onToggleFavorite?: (id: string) => void;
  compact?: boolean;
  /** R15 "What's happening today" rail: render the next-slot time as the
   * card's first content line (R45: moved off the photo — the image carries
   * only the heart now) */
  nextSlotChip?: boolean;
  /** grids where every card would carry a badge: it signals nothing, so hide it */
  hideBadge?: boolean;
}) {
  const img = exp.images[0] || "/img/hero-fallback.jpg";
  const badge = hideBadge ? null : cardBadge(exp);
  const spotsUrgent =
    exp.spotsLeftNext !== null && exp.spotsLeftNext !== undefined && exp.spotsLeftNext <= 3;
  // "Today · 7:30 PM" derived from nextSlotAt (falls back to the weekday when
  // the next slot is no longer today, so the label stays honest)
  const slotLabel = (() => {
    if (!nextSlotChip || !exp.nextSlotAt) return null;
    const d = new Date(exp.nextSlotAt);
    if (Number.isNaN(d.getTime())) return null;
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    return `${sameDay ? "Today" : d.toLocaleDateString("en-US", { weekday: "short" })} · ${time}`;
  })();

  return (
    <article
      className={cn(
        // flex column (with the flex-1 chain below) equalizes card heights in a
        // grid row; no border/bg — the Airbnb borderless card body. R49: the
        // wrapper is flat — no .card-lift, no hover elevation; the only hover
        // on the whole card is the photo's 200ms opacity dim (see VybeImage).
        // R50: the focus-within outline is gone — it painted on every mouse
        // click too (focus-within matches click focus); keyboard users keep
        // the stretched button's own focus-visible ring below
        "group relative flex flex-col text-start",
        compact && "min-w-[260px] max-w-[260px]"
      )}
    >
      {/* stretched link-style overlay keeps a single interactive target (D-12) —
          R48: focus ring on --ring (flame-deep in light mode), the R36/QA3-3
          AA-passing token, instead of the 2.89:1 raw --primary */}
      <button
        type="button"
        className="absolute inset-0 z-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring"
        aria-label={`${exp.title} · ${CATEGORY_LABELS[exp.category] || exp.category} ${formatDuration(exp.durationMins)} in ${exp.city}, ${formatPrice(exp.price)} per person`}
        onClick={() => onOpen(exp.id)}
      />

      <div className="pointer-events-none relative z-10 flex flex-1 flex-col">
        {/* the image IS the card: rounded photo + badge pill (start) + heart (end) */}
        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted">
          <VybeImage
            src={img}
            alt={exp.title}
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="transition-opacity duration-200 group-hover:opacity-90 motion-reduce:transition-none"
          />
          {badge && (
            /* R48: the R44 badge, now overlaid on the photo top-start instead
               of leading the text column (text/logic untouched). The documented
               theme-token photo-overlay pattern (conventions: bg-background/95
               backdrop-blur + hairline border) keeps AA on any underlying image
               in both themes — the near-solid backdrop, not the blur, does the
               contrast work. Logical `start` mirrors under RTL. */
            <span className="absolute start-2.5 top-2.5 rounded-full border border-border/40 bg-background/95 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-foreground backdrop-blur">
              {badge}
            </span>
          )}
          <div className="absolute end-2.5 top-2.5">
            {onToggleFavorite && (
              <FavoriteButton
                favorited={favorited}
                title={exp.title}
                onToggle={() => onToggleFavorite(exp.id)}
              />
            )}
          </div>
        </div>

        {/* R44 anatomy (R48: badge now on the photo): [slot time (rail only)] →
            title → category chip + duration (R49) → price → rating (only with
            reviews) → scarcity. pt-3 keeps the image's breathing room from the
            text block; space-y-1 is the one uniform line rhythm (no per-line
            margins). */}
        <div className="flex flex-1 flex-col space-y-1 pt-3">
          {slotLabel && (
            /* today-rail cards lead with the time — it is the decision info */
            <p className="text-xs font-bold text-foreground">{slotLabel}</p>
          )}
          <h3 className="font-display text-[15px] font-semibold leading-snug line-clamp-1">
            {exp.title}
          </h3>
          {/* R49: the CategoryChip row — the same component the detail page
              renders — color-codes the category; duration stays quiet text. */}
          <div className="flex flex-wrap items-center gap-1.5">
            <CategoryChip categoryKey={exp.category} />
            <span className="text-[13px] text-muted-foreground">{formatDuration(exp.durationMins)}</span>
          </div>
          {/* Line 3 — one canonical price grammar (bold amount + muted
              "/ person") in the same slot on every card surface. Flat
              per-person price in the model, so no "From" hedging (R44 §4) */}
          <div className="flex items-baseline gap-1">
            <span className="text-sm font-bold">{formatPrice(exp.price)}</span>
            <span className="text-xs text-muted-foreground">/ person</span>
          </div>
          {exp.reviewCount > 0 && (
            /* Line 4 — rating only when real reviews exist (R44: never fake it) */
            <div className="flex items-center gap-1">
              <RatingStars rating={exp.rating} size={13} />
              <span className="text-xs text-muted-foreground" aria-label={`${exp.reviewCount} reviews`}>
                ({exp.reviewCount})
              </span>
            </div>
          )}
          {spotsUrgent && (
            /* real scarcity survives as a quiet colored text line (was a
               flame badge on the photo) — dark:text-volt-ink keeps ≥AA in dark
               mode where --flame-deep flips bright */
            <p className="text-xs font-semibold text-flame-deep dark:text-volt-ink">
              Only {exp.spotsLeftNext} spots left
            </p>
          )}
        </div>
      </div>
    </article>
  );
});

export function ExperienceCardSkeleton() {
  // mirrors the loaded card's content stack (rounded image + title/place/
  // rating/price lines) — same heights so every grid/rail row holds on the
  // skeleton → card swap (no reflow)
  return (
    <div className="flex flex-col">
      <div className="vybe-skeleton aspect-[4/3] rounded-2xl" />
      <div className="space-y-1 pt-3">
        <div className="vybe-skeleton h-4 w-3/4 rounded-md" />
        {/* R49: the old plain-text category line is now the chip row — the
            skeleton mirrors it with a pill-shaped line (h-5 rounded-full) so
            the skeleton → card swap holds rhythm */}
        <div className="vybe-skeleton h-5 w-24 rounded-full" />
        <div className="vybe-skeleton h-3.5 w-20 rounded-md" />
        <div className="vybe-skeleton h-4 w-24 rounded-md" />
      </div>
    </div>
  );
}
