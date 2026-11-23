"use client";

// R20 marketing primitives: shared building blocks for the public-facing
// landing sections composed in DiscoverView. Design decisions live in
// docs/archive/rounds/R20.md; the honesty rules live in
// docs/archive/rounds/R20.md (section 8 of the UX research).
//
// R29 motion contract: scroll-reveal entrance animations were removed —
// section headers render statically (the audit found the per-section fade-up
// pattern read as decorative motion noise; the only remaining motion on the
// landing is hover/focus feedback and the view-level transition owned by
// VybeApp's MotionConfig, which still handles reduced-motion).

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Shape of /api/meta as consumed by the landing (mirrors MetaData in
// DiscoverView; declared here so marketing sections share one contract).
export interface MarketingMeta {
  experienceCount: number;
  hostCount: number;
  bookingCount: number;
  communityCount: number;
  topCities: { city: string; count: number }[];
}

// Standard landing header: display headline + optional sub, with a right-side
// action slot that renders on ALL viewports (fixes the old desktop-only
// "Browse all" pattern). action stays opt-out so sections that don't need it
// stay clean.
// R44 (Airbnb-pattern simplification): the decorative primary-colored icon chip
// is gone — pure-type section rhythm; the `icon` prop stays accepted so no
// call site changes, it just no longer renders. H2 scale is one size
// (text-2xl, no responsive bump) so every landing section reads the same.
export function SectionHead({
  title,
  sub,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-3", className)}>
      <div className="min-w-0">
        <h2 className="font-display text-2xl font-bold tracking-tight">
          <span>{title}</span>
        </h2>
        {sub ? (
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">{sub}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
