"use client";

import { useEffect, useRef, useState } from "react";
import {
  Banknote, CalendarDays, Clock, Flame, Gem, SlidersHorizontal, Star, X,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { useIsMobile } from "@/hooks/use-mobile";
import { DateChoices, dateLabel } from "./DatePickerField";
import { CategoryIcon, CategoryPill, formatPrice } from "./bits";
import { CATEGORIES } from "@/lib/constants";
import { useVybe, type SearchFilters } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * [R25] Results filter bar — the simplified one-search-system design approved
 * in the product audit:
 *
 *  - category pills stay the primary row (the Airbnb category pattern);
 *  - the two booking-intent facets (Price, Date) remain always-visible chips
 *    that show their value once applied, with a one-tap clear "x";
 *  - the low-frequency facets (Rating, Duration) fold into ONE "More filters"
 *    chip with an active-count badge instead of occupying prime row space;
 *  - the City facet was REMOVED — the hero SearchBar owns "Where"; an applied
 *    city is surfaced as a removable summary chip below the row instead of
 *    duplicating the hero field;
 *  - the summary row below the chip row surfaces every facet NOT visible in
 *    the row (city, rating, duration), each individually removable, plus
 *    "Clear all filters" — so no committed filter state is ever silent (the
 *    R24 heading could not explain filtered empty results). This row is what
 *    makes the shared merge-commit contract of every search surface honest.
 *
 * Facet editors stay: popover on md+, bottom sheet on mobile, instant apply —
 * the same store commits as before, no draft state.
 *
 * [P1-c/R44] the sort control moved in from DiscoverView's results header —
 * this row is the ONE filter/sort surface for search results (category chips
 * + facets + sort), so the results section above carries only its heading.
 * Options, labels, icons, aria-label and instant store commits are verbatim.
 */
export function FilterBar() {
  const search = useVybe((s) => s.search);
  const setSearch = useVybe((s) => s.setSearch);
  const rowRef = useRef<HTMLDivElement>(null);
  const [canStart, setCanStart] = useState(false);
  const [canEnd, setCanEnd] = useState(false);

  // active count for the "More filters" badge: only the facets hidden inside it
  const moreCount = (search.minRating > 0 ? 1 : 0) + (search.maxDuration ? 1 : 0);
  // the summary row appears only when a facet that is NOT visible in the chip
  // row is applied — price/date show their values inline on their own chips
  const hasSummary =
    Boolean(search.city) || search.minRating > 0 || Boolean(search.maxDuration) || search.guests > 0;

  // edge fades need to know whether the row actually overflows in either
  // direction. RTL-safe: scrollLeft is negative toward the left in RTL, so
  // normalize to a 0..max "distance from the reading-order start". Re-measured
  // whenever the committed filters change — labels ("Riyadh" vs "City") and
  // the summary row change the row's content width.
  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    const update = () => {
      const rtl = getComputedStyle(el).direction === "rtl";
      const maxScroll = el.scrollWidth - el.clientWidth;
      const fromStart = rtl ? -el.scrollLeft : el.scrollLeft;
      setCanStart(fromStart > 8);
      setCanEnd(maxScroll - fromStart > 8);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [search]);

  return (
    <div className="relative">
      <div
        ref={rowRef}
        role="group"
        aria-label="Filter experiences"
        className="no-scrollbar mt-4 flex items-center gap-2 overflow-x-auto pb-1"
      >
        {/* category pills — the single category surface (the duplicate tile
            section was removed with R24) */}
        <CategoryPill active={!search.category} onClick={() => setSearch({ category: "" })} label="All vibes" />
        {CATEGORIES.map((c) => (
          <CategoryPill
            key={c.key}
            active={search.category === c.key}
            onClick={() => setSearch({ category: search.category === c.key ? "" : c.key })}
            label={c.label}
            icon={<CategoryIcon categoryKey={c.key} size={14} />}
          />
        ))}

        <span aria-hidden="true" className="h-7 w-px shrink-0 bg-border" />

        {/* booking-intent facets stay visible: money + time */}
        <FilterFacet
          name="Price"
          icon={<Banknote size={14} aria-hidden />}
          valueLabel={search.maxPrice < 500 ? `Under ${formatPrice(search.maxPrice)}` : null}
          onClear={() => setSearch({ maxPrice: 500 })}
          title="Max price"
          // stays open while dragging the slider (range facet, Airbnb-style)
          control={() => <PriceControl />}
        />
        <FilterFacet
          name="Date"
          icon={<CalendarDays size={14} aria-hidden />}
          valueLabel={search.date ? dateLabel(search.date) : null}
          onClear={() => setSearch({ date: "" })}
          title="Date"
          control={(close) => (
            <DateChoices
              value={search.date}
              onChange={(d) => {
                setSearch({ date: d });
                close();
              }}
            />
          )}
        />
        {/* low-frequency facets consolidated behind one chip */}
        <FilterFacet
          name="More filters"
          icon={<SlidersHorizontal size={14} aria-hidden />}
          valueLabel={moreCount > 0 ? `${moreCount} more` : null}
          badge={moreCount > 0 ? moreCount : null}
          onClear={() => setSearch({ minRating: 0, maxDuration: null })}
          title="More filters"
          // both sections apply live and stay open (multi-facet panel, Airbnb
          // filters-sheet style); the chip's "x" clears them both
          control={() => (
            <div className="space-y-4">
              <section>
                <p className="pb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Minimum rating
                </p>
                <RatingChoices />
              </section>
              <section>
                <p className="pb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Duration
                </p>
                <DurationChoices />
              </section>
            </div>
          )}
        />

        {/* [P1-c] sort closes the row: chips + facets + sort = the ONE
            filter/sort surface (moved verbatim from the results header) */}
        <span aria-hidden="true" className="h-7 w-px shrink-0 bg-border" />
        <SortControl />
      </div>

      {/* summary row: every facet NOT visible in the chip row, removable in
          place, plus the row-level reset — only rendered when something is
          actually applied so idle state stays clean */}
      {hasSummary && (
        <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="Applied filters">
          {search.city && (
            <SummaryChip label={search.city} onClear={() => setSearch({ city: "" })} />
          )}
          {search.minRating > 0 && (
            <SummaryChip label={`${search.minRating}+ rating`} onClear={() => setSearch({ minRating: 0 })} />
          )}
          {search.maxDuration != null && (
            <SummaryChip label={`Up to ${search.maxDuration / 60}h`} onClear={() => setSearch({ maxDuration: null })} />
          )}
          {/* [R48-a] hero "Who" — a minimum party size ("2+ guests" = listings
              that host at least that many), removable in place */}
          {search.guests > 0 && (
            <SummaryChip label={`${search.guests}+ guests`} onClear={() => setSearch({ guests: 0 })} />
          )}
          <button
            type="button"
            onClick={() =>
              setSearch({ city: "", category: "", date: "", maxPrice: 500, minRating: 0, maxDuration: null, guests: 0 })
            }
            className="flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-bold text-flame-deep underline-offset-2 transition hover:bg-accent/60 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <X size={12} aria-hidden /> Clear all filters
          </button>
        </div>
      )}

      {/* edge fades (R22 rail pattern): a fade appears ONLY when more chips
          exist in that direction, so it doubles as a scroll affordance and an
          end-of-row cue — pointer-events-none is unconditional so chips under
          the fade stay clickable. Mirrored via logical start/end + rtl:
          gradient direction, no JS dir branching. */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 start-0 z-10 w-10 bg-gradient-to-r from-background to-transparent transition-opacity duration-300 rtl:bg-gradient-to-l",
          canStart ? "opacity-100" : "opacity-0",
        )}
      />
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 end-0 z-10 w-10 bg-gradient-to-l from-background to-transparent transition-opacity duration-300 rtl:bg-gradient-to-r",
          canEnd ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}

/** [P1-c] the row's sort control — moved verbatim from DiscoverView's results
 * header so the FilterBar is the single filter/sort surface. Same five
 * options, labels, icons and aria-label; instant store commit, as before. */
function SortControl() {
  const search = useVybe((s) => s.search);
  const setSearch = useVybe((s) => s.setSearch);
  return (
    <Select value={search.sort} onValueChange={(v) => setSearch({ sort: v as SearchFilters["sort"] })}>
      <SelectTrigger className="min-h-11 lg:min-h-9 w-[180px] shrink-0 rounded-full" aria-label="Sort results">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="trending">
          <span className="flex items-center gap-1.5"><Flame size={13} className="text-primary" /> Trending</span>
        </SelectItem>
        <SelectItem value="rating">
          <span className="flex items-center gap-1.5"><Star size={13} className="fill-star text-warning-strong" /> Top rated</span>
        </SelectItem>
        <SelectItem value="price_asc">
          <span className="flex items-center gap-1.5"><Banknote size={13} className="text-success-strong" /> Price: low to high</span>
        </SelectItem>
        <SelectItem value="price_desc">
          <span className="flex items-center gap-1.5"><Gem size={13} className="text-biz" /> Price: high to low</span>
        </SelectItem>
        <SelectItem value="newest">
          <span className="flex items-center gap-1.5"><Clock size={13} className="text-muted-foreground" /> Newest</span>
        </SelectItem>
      </SelectContent>
    </Select>
  );
}

/** [R25] price editor: quick presets with an explicit "Any price" state plus
 * the fine-grained slider — the old control's only boundary cue was a subtle
 * "+" suffix at SAR-max, which read as a hidden rule. */
function PriceControl() {
  const search = useVybe((s) => s.search);
  const setSearch = useVybe((s) => s.setSearch);
  const presets = [
    { value: 500, label: "Any price" },
    { value: 50, label: `≤ ${formatPrice(50)}` },
    { value: 100, label: `≤ ${formatPrice(100)}` },
    { value: 200, label: `≤ ${formatPrice(200)}` },
  ];
  return (
    <div>
      <p className="text-sm font-semibold" role="status">
        {search.maxPrice >= 500 ? "Any price" : `Under ${formatPrice(search.maxPrice)}`}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        {presets.map((p) => (
          <button
            key={p.value}
            type="button"
            onClick={() => setSearch({ maxPrice: p.value })}
            aria-pressed={search.maxPrice === p.value}
            className={cn(
              "min-h-11 rounded-xl border px-3 py-2 text-xs font-bold transition lg:min-h-0",
              search.maxPrice === p.value
                ? "border-primary bg-accent text-accent-foreground"
                : "border-input hover:border-primary/50"
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="pt-3">
        <Slider
          value={[search.maxPrice]}
          min={10}
          max={500}
          step={5}
          onValueChange={([v]) => setSearch({ maxPrice: v })}
          aria-label="Maximum price"
        />
        <p className="mt-1 text-[11px] text-muted-foreground">
          Custom — drag to fine-tune{search.maxPrice < 500 ? "" : " (currently any)"}
        </p>
      </div>
    </div>
  );
}

/** [R25] extracted rating options — shared shape with DurationChoices, used by
 * the "More filters" panel. Applies live, never closes the panel. */
function RatingChoices() {
  const search = useVybe((s) => s.search);
  const setSearch = useVybe((s) => s.setSearch);
  return (
    <div className="flex gap-1.5">
      {[0, 4, 4.5].map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => setSearch({ minRating: r })}
          aria-pressed={search.minRating === r}
          className={cn(
            "min-h-11 flex-1 rounded-xl border px-3 py-2 text-sm font-bold transition lg:min-h-0",
            search.minRating === r
              ? "border-primary bg-accent text-accent-foreground"
              : "border-input hover:border-primary/50"
          )}
        >
          {r === 0 ? "Any" : (
            <span className="inline-flex items-center justify-center gap-1">
              {r}+ <Star size={11} className="fill-star text-star" aria-hidden />
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/** [R25] extracted duration options for the "More filters" panel. */
function DurationChoices() {
  const search = useVybe((s) => s.search);
  const setSearch = useVybe((s) => s.setSearch);
  return (
    <div className="flex gap-1.5">
      {[0, 120, 240].map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => setSearch({ maxDuration: d === 0 ? null : d })}
          aria-pressed={(search.maxDuration ?? 0) === d}
          className={cn(
            "min-h-11 flex-1 rounded-xl border px-3 py-2 text-sm font-bold transition lg:min-h-0",
            (search.maxDuration ?? 0) === d
              ? "border-primary bg-accent text-accent-foreground"
              : "border-input hover:border-primary/50"
          )}
        >
          {d === 0 ? "Any" : `≤ ${d / 60}h`}
        </button>
      ))}
    </div>
  );
}

/**
 * One filter chip: the pill shell carries the visual, the trigger opens the
 * facet editor (popover on md+, bottom sheet on mobile), and an "x" clears
 * the facet in place without opening it. Changes apply instantly — `control`
 * receives a `close` callback for single-choice facets that settle on pick.
 */
function FilterFacet({
  icon,
  name,
  valueLabel,
  badge,
  onClear,
  title,
  control,
}: {
  icon: React.ReactNode;
  name: string;
  valueLabel: string | null;
  badge?: number | null;
  onClear: () => void;
  title: string;
  control: (close: () => void) => React.ReactNode;
}) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const active = valueLabel !== null;

  const triggerButton = (
    <button
      type="button"
      className={cn(
        // R44: same quieting as CategoryPill — medium 13px label; the active
        // facet keeps the ink fill as the row's strong element
        "flex min-h-11 lg:min-h-9 items-center gap-1.5 rounded-full py-2 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        active ? "ps-4 pe-2" : "px-4"
      )}
    >
      {icon}
      <span>{valueLabel ?? name}</span>
      {badge != null && badge > 0 && (
        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[11px] font-bold text-primary-foreground">
          {badge}
        </span>
      )}
    </button>
  );

  const clearButton = active && (
    <button
      type="button"
      onClick={onClear}
      aria-label={`Clear ${name.toLowerCase()} filter`}
      className="flex min-h-11 lg:min-h-9 items-center rounded-e-full pe-3 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <X size={14} aria-hidden />
    </button>
  );

  return (
    <div
      className={cn(
        "flex min-h-11 lg:min-h-9 shrink-0 items-stretch rounded-full border transition",
        active
          ? "border-transparent bg-ink text-background dark:border-transparent dark:bg-flame-gradient dark:text-white"
          : "border-input bg-card text-muted-foreground hover:border-primary/60 hover:text-foreground",
        open && !active && "border-primary/60 text-foreground"
      )}
    >
      {isMobile ? (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>{triggerButton}</SheetTrigger>
          <SheetContent side="bottom" className="rounded-t-3xl">
            <SheetHeader className="pb-2">
              <SheetTitle className="font-display text-base font-bold">{title}</SheetTitle>
              <SheetDescription className="sr-only">
                {valueLabel ? `Currently ${valueLabel}. ` : ""}Changes apply immediately.
              </SheetDescription>
            </SheetHeader>
            <div className="px-4">{control(close)}</div>
            <SheetFooter className="pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              <Button variant="flame" className="h-11 w-full rounded-full font-bold" onClick={close}>
                Done
              </Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
          <PopoverContent align="start" className="w-72 rounded-2xl p-3">
            <p className="pb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">{title}</p>
            {control(close)}
          </PopoverContent>
        </Popover>
      )}
      {clearButton}
    </div>
  );
}

/** [R25] one removable summary chip for a facet not visible in the chip row. */
function SummaryChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="flex min-h-9 items-center gap-0.5 rounded-full border border-input bg-card py-1 ps-3 pe-1 text-xs font-semibold">
      {label}
      <button
        type="button"
        onClick={onClear}
        aria-label={`Clear ${label} filter`}
        /* [R36/QA3-6] 28px visual X with a ::before hit area (28+8+8 = 44px)
           so the chip row itself stays compact */
        className="relative flex h-7 w-7 items-center justify-center rounded-full transition hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none before:absolute before:-inset-2 before:rounded-full before:content-['']"
      >
        <X size={12} aria-hidden />
      </button>
    </span>
  );
}

// [P1-c] CategoryPill (the canonical category chip) moved to the shared bits
// primitives — it is reused by the city map's chip row, so it lives beside
// CategoryIcon instead of as a private of this file.
