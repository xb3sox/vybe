"use client";

// Sunlit Market hero: photography carries the page. One warm, social photo
// (a table raising glasses: "your people") fills a rounded panel; the display
// headline sits on a bottom-weighted scrim, and the search bar overlaps the
// panel's lower edge so it reads as part of the image and the page at once.
// The photo is the same in both themes (it is a photo, not a surface), so the
// headline is white-on-scrim everywhere; the search card below is token-styled
// and follows the theme. Height is content-driven (padding), never a fixed
// photo height. One orchestrated entrance (photo settles, copy then search
// rise), skipped under prefers-reduced-motion.
//
// SearchBar draft-commit semantics and the submit -> #explore scroll are
// untouched.

import { motion, useReducedMotion } from "framer-motion";
import { SearchBar } from "../SearchBar";
import { VybeImage } from "../bits";
import type { MarketingMeta } from "./primitives";

export interface HeroSectionProps {
  meta: MarketingMeta | null;
}

const HERO_PHOTO = "/img/experiences/wine-tasting-4.jpg";
const EASE = [0.22, 1, 0.36, 1] as const;

export function HeroSection({ meta }: HeroSectionProps) {
  const reduce = useReducedMotion();
  const rise = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 18 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.7, delay, ease: EASE },
        };

  return (
    <section aria-labelledby="hero-heading" className="mx-auto w-full max-w-7xl px-4 pt-4 sm:px-6 sm:pt-6">
      <div className="relative isolate overflow-hidden rounded-3xl bg-ink">
        <motion.div
          aria-hidden
          className="absolute inset-0 -z-10"
          {...(reduce
            ? {}
            : {
                initial: { scale: 1.06, opacity: 0.6 },
                animate: { scale: 1, opacity: 1 },
                transition: { duration: 1.4, ease: EASE },
              })}
        >
          <VybeImage
            src={HERO_PHOTO}
            alt=""
            priority
            sizes="(max-width: 1280px) 100vw, 1248px"
            className="object-[60%_40%]"
          />
          {/* legibility: a bottom-weighted scrim plus a start-side wash; the
              headline sits where both overlap */}
          <div className="absolute inset-0 bg-linear-to-t from-black/80 via-black/35 to-black/5" />
          <div className="absolute inset-0 bg-linear-to-r from-black/55 via-black/15 to-transparent rtl:bg-linear-to-l" />
        </motion.div>

        <div className="px-6 pb-16 pt-16 sm:px-10 sm:pb-24 sm:pt-48 lg:px-14 lg:pb-28 lg:pt-56">
          <motion.h1
            id="hero-heading"
            {...rise(0.15)}
            className="font-display text-[2.5rem] font-bold leading-[1] tracking-[-0.03em] text-white sm:text-[3.5rem] lg:text-[4rem]"
          >
            <span className="block sm:inline">Your city.</span>{" "}
            <span className="block sm:inline">Your people.</span>{" "}
            <span className="block">Tonight.</span>
          </motion.h1>
          <motion.p
            {...rise(0.25)}
            className="mt-3 max-w-[34rem] text-base leading-relaxed text-white/85 sm:text-lg"
          >
            Book small-group experiences led by locals, then keep the crew going in communities.
          </motion.p>
        </div>
      </div>

      {/* the SearchBar IS the primary CTA; it overlaps the photo's lower edge */}
      <motion.div {...rise(0.35)} className="relative z-10 -mt-12 px-3 sm:-mt-14 sm:px-10 lg:px-14">
        <div className="max-w-4xl">
          <SearchBar topCities={meta?.topCities} />
        </div>
      </motion.div>
    </section>
  );
}
