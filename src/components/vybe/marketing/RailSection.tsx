"use client";

// R22-D: the extracted rail system, closing audit item #8 (rail wayfinding)
// and #5 (hierarchy drift between the marketing sections and the row rails).
// Replaces the inline Rail/RowSection copies that lived in DiscoverView; the
// lead rewires the import there, so every prop contract below is intentionally
// identical to the old ones. Behavior contracts preserved verbatim:
//   - embla align "start" + containScroll "trimSnaps"
//   - direction read once from documentElement.dir (SSR renders the same DOM
//     either way, only the drag math differs)
//   - fixed 260px slides (which give width-less skeleton children a real box)
//   - role="group" + aria-label naming the carousel region
//   - the Browse-all affordance: with no onClick it scrolls to #explore only
//     ([C-F10]); R23 callers pass an intent (date/category filter) that is
//     applied before landing on the grid, so the CTA is never a dead end.

import { Children, useEffect, useRef, useState } from "react";
import useEmblaCarousel from "embla-carousel-react";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { SectionHead } from "./primitives";
import { scrollToId } from "../bits";
import { cn } from "@/lib/utils";

// ---------- rail (embla viewport + arrows + progress bar + edge fades) ----------

export function Rail({ children, label }: { children: React.ReactNode; label: string }) {
  const [emblaRef, emblaApi] = useEmblaCarousel({
    align: "start",
    containScroll: "trimSnaps",
    direction: typeof document !== "undefined" && document.documentElement.dir === "rtl" ? "rtl" : "ltr",
  });
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  // progress fill is mutated directly on the node, never through React state:
  // embla emits "scroll" from inside its own rAF loop, so once-per-frame is
  // already guaranteed, and a setState per frame would just thrash the
  // renderer. We run no rAF of our own, so the only unmount cleanup needed is
  // the listener off() below.
  const fillRef = useRef<HTMLDivElement | null>(null);

  // arrow enable/disable (drives visibility of the overlay buttons + fades)
  useEffect(() => {
    if (!emblaApi) return;
    const update = () => {
      setCanPrev(emblaApi.canScrollPrev());
      setCanNext(emblaApi.canScrollNext());
    };
    update();
    emblaApi.on("select", update).on("reInit", update);
    return () => {
      emblaApi.off("select", update).off("reInit", update);
    };
  }, [emblaApi]);

  // progress tracking. "reInit" is the resize story: embla re-emits it after
  // re-measuring snaps, so the bar resets to the correct value when slide
  // widths change (e.g. skeletons swapping for loaded cards).
  useEffect(() => {
    if (!emblaApi) return;
    const write = () => {
      const fill = fillRef.current;
      if (!fill) return;
      // clamp guards float overshoot during settling; scrollProgress is
      // direction-aware in embla 8 (0 at the reading-order start, 1 at the
      // end) for both LTR and RTL, so one formula covers both
      const progress = Math.min(1, Math.max(0, emblaApi.scrollProgress()));
      fill.style.transform = `scaleX(${progress})`;
    };
    const onScroll = () => write();
    const onReInit = () => write();
    write();
    emblaApi.on("scroll", onScroll).on("reInit", onReInit);
    return () => {
      emblaApi.off("scroll", onScroll).off("reInit", onReInit);
    };
  }, [emblaApi]);

  return (
    <div className="relative">
      <div ref={emblaRef} className="relative overflow-hidden" role="group" aria-label={label}>
        <div className="flex touch-pan-y gap-4">
          {/* Children.map wraps null/false children as empty slide boxes too:
              same behavior as the pre-extraction rail, and callers depend on
              the guaranteed 260px box during skeleton states, so this is a
              contract, not a bug to fix */}
          {Children.map(children, (child) => (
            <div className="w-[260px] max-w-[80vw] min-w-0 shrink-0 grow-0 basis-auto">{child}</div>
          ))}
        </div>
        {/* edge fades (#8): a fade appears ONLY when more content exists in
            that direction, so it doubles as an end-of-rail cue next to the
            arrows. pointer-events-none is unconditional (fades must never
            intercept drags), and the gradients are mirrored via logical
            start/end positioning plus rtl: gradient direction rather than
            physical left/right classes. */}
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-y-0 start-0 z-10 w-10 bg-gradient-to-r from-background to-transparent transition-opacity duration-300 rtl:bg-gradient-to-l",
            canPrev ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-y-0 end-0 z-10 w-10 bg-gradient-to-l from-background to-transparent transition-opacity duration-300 rtl:bg-gradient-to-r",
            canNext ? "opacity-100" : "opacity-0",
          )}
        />
      </div>
      {/* overlay arrows (md+ only; rails are swipeable below that). Disabled
          arrows render invisible AND non-focusable (disabled buttons are never
          focusable), so there is no keyboard dead end. z-20 keeps them above
          the edge fades (z-10 inside the viewport). */}
      <button
        type="button"
        onClick={() => emblaApi?.scrollPrev()}
        disabled={!canPrev}
        aria-label="Scroll experiences back"
        className={cn(
          "absolute start-1.5 top-1/2 z-20 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-border bg-background/95 text-foreground backdrop-blur transition hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-0 md:grid"
        )}
      >
        <ChevronLeft size={18} className="rtl:rotate-180" aria-hidden />
      </button>
      <button
        type="button"
        onClick={() => emblaApi?.scrollNext()}
        disabled={!canNext}
        aria-label="Scroll experiences forward"
        className={cn(
          "absolute end-1.5 top-1/2 z-20 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-border bg-background/95 text-foreground backdrop-blur transition hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-0 md:grid"
        )}
      >
        <ChevronRight size={18} className="rtl:rotate-180" aria-hidden />
      </button>
      {/* progress bar (#8): below md this bar IS the position cue (arrows are
          md+ and swipe is native). Hidden entirely when the rail is fully
          fitted (scrollWidth == clientWidth): an empty bar under content that
          is 100% visible would read as "0% through", which is a lie. A11y
          decision: the bar is aria-hidden and deliberately has NO visually-
          hidden live region. A live region bound to scroll progress would
          announce on nearly every frame and spam screen reader users; the
          group's aria-label already names the region, and position information
          reaches AT through the arrows' enabled / disabled state on md+ and
          native scroll semantics below md. Layout is shift-free: fixed 2px
          (h-0.5) track with a 10px (mt-2.5) top clearance per the 8-10px spec,
          so the bar never resizes anything. RTL: the fill is scaleX-driven
          with origin mirrored via the rtl: variant, so it grows from the
          reading-order start edge in both directions without any JS dir
          branching. */}
      <div
        aria-hidden
        className={cn(
          "mt-2.5 h-0.5 w-full overflow-hidden rounded-full bg-border transition-opacity duration-300",
          canPrev || canNext ? "opacity-100" : "opacity-0"
        )}
      >
        <div
          ref={fillRef}
          className="h-full w-full origin-left rounded-full bg-primary rtl:origin-right"
          style={{ transform: "scaleX(0)" }}
        />
      </div>
    </div>
  );
}

// The honest "Browse all" affordance ([C-F10]: it scrolls to #explore, it
// does NOT filter). Shared so the header action looks and behaves identically
// everywhere it appears (RowSection default + DiscoverView's inline
// SectionHead actions). Padding + negative margins grow the touch target to
// ~44px per axis while the negative margins cancel the padding in layout, so
// the visual size stays that of a compact text link on every viewport.
export function BrowseAllAction({ onClick }: { onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick ?? (() => scrollToId("explore"))}
      aria-label="Browse all experiences in the results grid"
      className="-my-2.5 -mx-1 inline-flex items-center gap-1 px-1 py-3 text-sm font-bold text-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      Browse all <ArrowRight size={14} className="rtl:rotate-180" aria-hidden />
    </button>
  );
}

// ---------- row section (built on SectionHead; fixes #5 hierarchy drift) ----------

export function RowSection({
  title,
  subtitle,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="pt-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        {/* SectionHead renders statically since R29 (the Reveal primitive was
            retired); the rail is deliberately NOT wrapped in any entrance
            motion because its children swap skeleton -> loaded and must not
            double-animate against the cards' own pulse/entrance styles on
            every remount. */}
        <SectionHead
          // Cast: RowSection's historical prop contract is the loose
          // ComponentType<{ size?: number; className?: string }> so existing
          // call sites keep compiling unchanged, but every real caller passes
          // a lucide icon and SectionHead demands LucideIcon (whose size prop
          // also accepts strings, hence the strict-mode mismatch without the
          // assertion). Runtime-safe for all current usages.
          icon={Icon as LucideIcon}
          title={title}
          sub={subtitle}
          action={
            action ?? (
              /* [C-F10] honest affordance, now visible on ALL viewports: the
                 old one was hidden sm:inline-flex, i.e. invisible on mobile
                 (audit item #8). */
              <BrowseAllAction />
            )
          }
        />
        <div className="mt-5">
          <Rail label={`${title} carousel`}>{children}</Rail>
        </div>
      </div>
    </section>
  );
}
