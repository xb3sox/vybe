"use client";

// Landing primitives shared by every Discover section (Sunlit Market pass).
//
// One rhythm, one header:
//   - PageSection: the ONE section box. Every landing section opens with the
//     same top gap (64px mobile, 96px from lg) and carries no bottom padding,
//     so the gap between any two sections is identical and nothing leaves dead
//     space below it. The page closes its own last section (see DiscoverView).
//   - SectionHead: title (display face, 28 -> 32px), optional one-line
//     subtitle, optional action on the right ("See all", carousel arrows).
// Type scale on Discover: H1 48 -> 64 (hero), H2 28 -> 32 (SectionHead),
// card titles 15-18, body 16, supporting 14. No eyebrow labels.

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

export function PageSection({
  id,
  className,
  children,
  ...rest
}: {
  id?: string;
  className?: string;
  children: ReactNode;
} & Omit<React.ComponentProps<"section">, "id" | "className" | "children">) {
  return (
    <section id={id} className={cn("mx-auto w-full max-w-7xl scroll-mt-20 px-4 pt-16 sm:px-6 lg:pt-24", className)} {...rest}>
      {children}
    </section>
  );
}

export function SectionHead({
  title,
  sub,
  action,
  titleId,
  className,
}: {
  title: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
  /** id on the h2 itself, for aria-labelledby on the section */
  titleId?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-x-6 gap-y-3", className)}>
      <div className="min-w-0">
        <h2
          id={titleId}
          className="font-display text-[1.75rem] font-bold leading-[1.1] tracking-[-0.02em] text-balance sm:text-[2rem]"
        >
          {title}
        </h2>
        {sub ? <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-muted-foreground sm:text-base">{sub}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}
