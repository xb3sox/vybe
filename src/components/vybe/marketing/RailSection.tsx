"use client";

// Sunlit Market pass: every horizontal rail on Discover is the shadcn Carousel
// (embla underneath, align start + trimSnaps, native snap per slide). The
// header owns the controls: "See all" on every viewport, prev/next buttons
// from md (below md the rail is a swipe surface with a peeking next card).
// Slides are fluid fractions of the container (82% -> 1/2 -> 1/3 -> 1/4), so a
// rail's cards are exactly the width of the grid cards above it.
//
// Callers pass the header action; the "See all" affordance never dead-ends ([C-F10]): with no onClick it
// scrolls to #explore; callers pass an intent (date filter) applied first.

import { Children, useCallback, useState } from "react";
import { ArrowRight } from "lucide-react";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import { PageSection, SectionHead } from "./primitives";
import { scrollToId } from "../bits";
import { cn } from "@/lib/utils";

export function BrowseAllAction({ onClick, label = "See all" }: { onClick?: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick ?? (() => scrollToId("explore"))}
      aria-label={`${label}: open the results grid`}
      className="-my-2.5 inline-flex items-center gap-1 rounded-md px-1 py-3 text-sm font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {label} <ArrowRight size={15} className="rtl:rotate-180" aria-hidden />
    </button>
  );
}

const ARROW =
  "static size-10 translate-x-0 translate-y-0 rounded-full border-border bg-card text-foreground hover:bg-muted disabled:opacity-35";

export function RailSection({
  title,
  subtitle,
  label,
  action,
  children,
  id,
}: {
  title: string;
  subtitle?: string;
  /** accessible name of the carousel region */
  label: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  id?: string;
}) {
  const [scrollable, setScrollable] = useState(false);
  const onApi = useCallback((api: CarouselApi) => {
    if (!api) return;
    const update = () => setScrollable(api.canScrollNext() || api.canScrollPrev());
    update();
    api.on("reInit", update);
  }, []);

  return (
    <PageSection id={id}>
      <Carousel
        aria-label={label}
        setApi={onApi}
        opts={{
          align: "start",
          containScroll: "trimSnaps",
          direction: typeof document !== "undefined" && document.documentElement.dir === "rtl" ? "rtl" : "ltr",
        }}
      >
        <SectionHead
          title={title}
          sub={subtitle}
          action={
            <>
              {action}
              <div className={cn("hidden items-center gap-2 ps-2 md:flex", !scrollable && "md:hidden")}>
                <CarouselPrevious className={ARROW} aria-label={`Previous: ${title}`} />
                <CarouselNext className={ARROW} aria-label={`Next: ${title}`} />
              </div>
            </>
          }
        />
        {/* below sm the viewport bleeds to the screen edge so the peeking
            card is cut by the device, not by the page gutter */}
        <div className="-mx-4 mt-6 sm:mx-0">
          <CarouselContent className="ml-0 pe-4 sm:-ml-6 sm:pe-0">
            {Children.map(children, (child) => (
              <CarouselItem className="basis-[82%] pl-4 sm:basis-1/2 sm:pl-6 md:basis-1/3 xl:basis-1/4">
                {child}
              </CarouselItem>
            ))}
          </CarouselContent>
        </div>
      </Carousel>
    </PageSection>
  );
}
