"use client";

// R45 (remove-all-noise pass, user mandate: "improve experience cards, remove
// all noise, use big empty spaces"): the hero is now the canonical Airbnb
// home-hero shape — headline, one line of subcopy, and the search bar. Gone:
// the decorative desktop collage (browser-verified defect: its two overlapping
// preview cards clipped each other's text and read as noise, not inspiration —
// and the photo grid below already carries the imagery job), the platform
// stats row, and the hero's "Become a host" link (the HostSection band at the
// bottom of this same page, id="host", and the Navbar keep that path). The
// search band widens to max-w-3xl so the WHAT placeholder no longer truncates
// (browser-measured: 145px input vs a 176px placeholder at max-w-2xl).
// SearchBar draft-commit semantics and the submit → #explore scroll are
// untouched (see the R29/R44 header history for what earlier rounds removed).

import { SearchBar } from "../SearchBar";
import { MarketingMeta } from "./primitives";

export interface HeroSectionProps {
  meta: MarketingMeta | null;
}

export function HeroSection({ meta }: HeroSectionProps) {
  return (
    <section className="relative">
      <div className="mx-auto max-w-7xl px-4 pb-8 pt-8 sm:px-6">
        <div className="flex flex-col justify-center">
          <h1 className="font-display text-3xl font-bold leading-[1.08] tracking-tight sm:text-4xl">
            Your city. Your people. <span className="text-(--flame-deep)">Tonight.</span>
          </h1>
          <p className="mt-2 max-w-none text-sm leading-relaxed text-muted-foreground">
            Book small-group experiences led by locals — then keep the crew going in communities.
          </p>

          {/* the SearchBar IS the primary CTA (submit scrolls to results);
              max-w-3xl keeps the WHAT field wide enough for its placeholder
              while the band still reads as one quiet line */}
          <div className="mt-4 max-w-3xl">
            <SearchBar topCities={meta?.topCities} />
          </div>
        </div>
      </div>
    </section>
  );
}
