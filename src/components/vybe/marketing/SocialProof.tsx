"use client";

// R22-B marketing section: social proof, upgraded from DiscoverView. Two
// sections live here now:
//   1. ReviewsSection ("Loved out there"): featured-quote hierarchy instead of
//      three equal cards. The newest real review gets a display-type quote
//      card spanning two thirds on lg; the rest stack compactly beside it.
//   2. FaqSection ("Good to know"): two-column layout with the accordion in a
//      card treatment matching the module.
// Honesty rules (docs/archive/rounds/R20.md — UX research section 8) carry over unchanged: only real
// API reviews, dates via relativeTime, no fabricated counts, and every money
// number derives from the pricing constants. Motion goes through the shared
// R29: renders statically — the per-section scroll-reveal motion was removed
// as decorative noise.

import { MessageCircleQuestion, Quote } from "lucide-react";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Avatar } from "@/components/vybe/Brand";
import { CategoryChip, RatingStars, relativeTime, SAR_PER_USD } from "@/components/vybe/bits";
import { SectionHead } from "@/components/vybe/marketing/primitives";
import { HOST_SHARE_RATE, SERVICE_FEE_RATE } from "@/lib/constants";

// shape /api/reviews/recent returns (moved verbatim from DiscoverView; the
// section hides itself entirely on error or empty payload, so drift degrades
// gracefully)
export interface SocialProofReview {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  author: { name: string; avatarColor: string };
  experience: { id: string; title: string; city: string; category: string };
}

// real, computed claims (no hardcoded marketing numbers): the host share and
// checkout fee come straight from the pricing constants
const HOST_SHARE_PCT = Math.round(HOST_SHARE_RATE * 100); // 88
const SERVICE_FEE_PCT = Math.round(SERVICE_FEE_RATE * 100); // 12

// FAQ answers describe real product behavior only: refund tiers mirror
// refundFor()/REFUND_POLICIES in src/lib/constants.ts, the fee matches
// SERVICE_FEE_RATE, payouts mirror the host dashboard (share rate, $10 minimum,
// payout history), listings review mirrors the create flow (status PENDING),
// and reports mirror the experience-page report dialog. Copy is honesty-locked:
// keep it character-identical when editing.
const FAQ_ITEMS = [
  {
    q: "Can I cancel a booking?",
    a: "Cancel up to 24 hours before the start for a full refund, service fee included. Inside 24 hours you get 50% of the experience price back (the service fee is excluded). Once the experience starts, the booking is non-refundable.",
  },
  {
    q: "What is the service fee?",
    a: `Bookings carry a ${SERVICE_FEE_PCT}% service fee added at checkout. It shows as its own line with your total before you pay.`,
  },
  {
    q: "How do host payouts work?",
    a: `Hosts keep ${HOST_SHARE_PCT}% of every booking. Request a payout from the host dashboard once your available balance reaches $10, and track requests in your payout history.`,
  },
  {
    q: "What happens after I book?",
    // [R36/QA1-2] honest copy: the meeting point, map and coordinates are public
    // on the experience page — no post-booking reveal exists
    a: "Your booking shows up in Trips with the start time and guest count. The meeting point and map are on the experience page, and your confirmation includes a directions link.",
  },
  {
    q: "How do I report something?",
    a: "Every experience page has a Report button. Pick a reason, add details, and it goes straight to the moderation queue for review.",
  },
  {
    q: "What currency are prices in?",
    // [N3/R52] peg rides the SAR_PER_USD constant (bits.tsx) — toFixed(2)
    // renders "3.75", so the honesty-locked copy stays character-identical
    a: `Prices are listed in SAR — converted at the official ${SAR_PER_USD.toFixed(2)} peg — and charged in USD, whatever city the experience is in. The full total — price times guests plus the service fee — is shown before you pay.`,
  },
  {
    q: "How do I become a host?",
    a: "Sign in, open your profile, and choose Become a host. You set the price, group size, and meeting point; new listings go into the approval queue before they appear in search.",
  },
];

// same contract as WhyVybeBento's interactive cells: visible focus ring on
// plain (non-Button) interactive elements
const FOCUS_RING =
  "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

// Text link to the reviewed experience, shared by the featured and compact
// cards. The invisible ::after expands the hit area to a ~44px touch target
// without inflating the caption row visually. Trade-off, accepted on purpose:
// the vertical expansion overlaps the adjacent (non-interactive) caption text,
// so a slightly off-target tap on that line still lands on the link.
function ExperienceLink({
  review,
  onOpenExperience,
}: {
  review: SocialProofReview;
  onOpenExperience: (id: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpenExperience(review.experience.id)}
      className={`relative font-semibold text-link after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-[''] hover:underline ${FOCUS_RING}`}
    >
      {review.experience.title}
    </button>
  );
}

// [R36] loading-state twin of ReviewsSection: same section container, same
// SectionHead, same grid skeleton (featured span-2 + 2 compact cards, flex-1
// so the column tracks the featured height exactly like the loaded grid).
// Before this, `reviews === null` rendered NOTHING — the whole ~450px section
// (header + featured quote + cards) inserted on arrival and shoved FAQ/host/
// footer down; now the swap is a same-shaped skeleton → content hand-off.
export function ReviewsSkeleton() {
  return (
    <section aria-busy="true" aria-label="Loading recent reviews" className="mx-auto max-w-7xl px-4 pb-16 pt-10 sm:px-6">
      <SectionHead
        icon={Quote}
        title={<span id="reviews-heading">Loved out there</span>}
        sub="Recent reviews from completed bookings"
      />
      <div className="mt-10 grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <figure className="relative flex h-full min-h-[220px] flex-col overflow-hidden rounded-2xl border border-border bg-card p-6 sm:p-8">
            {/* stars row + city/category chips */}
            <div className="relative flex items-center justify-between gap-3">
              <span className="vybe-skeleton h-4 w-24 rounded" />
              <span className="vybe-skeleton h-6 w-36 rounded-full" />
            </div>
            {/* quote: matches the text-xl/2xl blockquote's 2-3 line rhythm */}
            <span className="relative mt-4 block h-8 w-full vybe-skeleton rounded-lg" />
            <span className="relative mt-3 block h-8 w-11/12 vybe-skeleton rounded-lg" />
            <figcaption className="relative mt-auto flex items-center gap-2.5 pt-6">
              <span className="vybe-skeleton h-8 w-8 shrink-0 rounded-full" />
              <span className="min-w-0 space-y-1.5">
                <span className="vybe-skeleton block h-3.5 w-24 rounded" />
                <span className="vybe-skeleton block h-3 w-32 rounded" />
              </span>
            </figcaption>
          </figure>
        </div>
        <div className="flex flex-col gap-4">
          {[0, 1].map((i) => (
            <figure
              key={i}
              className="flex flex-1 flex-col rounded-2xl border border-border bg-card p-5"
              aria-hidden="true"
            >
              <span className="vybe-skeleton h-4 w-20 rounded" />
              <span className="mt-2.5 block h-3.5 w-full vybe-skeleton rounded" />
              <span className="mt-2 block h-3.5 w-2/3 vybe-skeleton rounded" />
              <figcaption className="mt-auto flex items-center gap-2.5 pt-4">
                <span className="vybe-skeleton h-6 w-6 shrink-0 rounded-full" />
                <span className="vybe-skeleton h-3 w-28 rounded" />
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ReviewsSection({
  reviews,
  onOpenExperience,
}: {
  reviews: SocialProofReview[];
  onOpenExperience: (id: string) => void;
}) {
  // keeps the pre-move contract: nothing renders over an empty payload
  // (the landing parent normally guarantees at least one review)
  if (reviews.length === 0) return null;

  // reviews[0] is the newest booking: it earns the featured card, the rest
  // become the compact column (destructure also keeps strict TS happy)
  const [featured, ...rest] = reviews;

  return (
    <section aria-labelledby="reviews-heading" className="mx-auto max-w-7xl px-4 pb-16 pt-10 sm:px-6">
      {/* SectionHead renders the h2 without exposing an id slot, so the
          labelled span rides inside the title: aria-labelledby still points
          at real visible text */}
      <SectionHead
        icon={Quote}
        title={<span id="reviews-heading">Loved out there</span>}
        sub="Recent reviews from completed bookings"
      />

      <div className="mt-10 grid gap-4 lg:grid-cols-3">
        {/* FEATURED: large quote card, never clamped; with no supporting
            reviews it takes the full row instead of leaving a gap column */}
        <div className={`h-full ${rest.length > 0 ? "lg:col-span-2" : "lg:col-span-3"}`}>
          <figure className="relative flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card p-6 sm:p-8">
            {/* decorative oversized quote mark, same device family as the
                bento's BrandVEcho corner echo */}
            <Quote
              aria-hidden
              className="pointer-events-none absolute -bottom-4 -right-4 h-28 w-28 rotate-12 text-primary/10"
            />
            <div className="relative flex flex-wrap items-center justify-between gap-3">
              <RatingStars rating={featured.rating} size={16} />
              <span className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground">
                  {featured.experience.city}
                </span>
                <CategoryChip categoryKey={featured.experience.category} />
              </span>
            </div>
            <blockquote className="relative mt-4 font-display text-xl font-bold leading-snug tracking-tight sm:text-2xl">
              {featured.comment}
            </blockquote>
            <figcaption className="relative mt-auto flex items-center gap-2.5 pt-6">
              <Avatar name={featured.author.name} color={featured.author.avatarColor} size={32} />
              <span className="min-w-0 text-sm">
                <span className="block truncate font-semibold">{featured.author.name}</span>
                <span className="block text-xs text-muted-foreground">
                  on{" "}
                  <ExperienceLink review={featured} onOpenExperience={onOpenExperience} />
                  {" · "}
                  {relativeTime(featured.createdAt)}
                </span>
              </span>
            </figcaption>
          </figure>
        </div>

        {/* SUPPORTING: remaining reviews as compact cards stacked in the last
            column (featured first on mobile, these below it) */}
        {rest.length > 0 && (
          <div className="flex flex-col gap-4">
            {rest.map((r) => (
              <figure key={r.id} className="flex flex-1 flex-col rounded-2xl border border-border bg-card p-5">
                <RatingStars rating={r.rating} />
                {/* compact quote: clamped, with the full text on the title
                    attribute so no content is truly hidden */}
                <blockquote
                  title={r.comment}
                  className="mt-2.5 text-sm leading-relaxed text-muted-foreground line-clamp-4"
                >
                  {r.comment}
                </blockquote>
                <figcaption className="mt-auto flex items-center gap-2.5 pt-4">
                  <Avatar name={r.author.name} color={r.author.avatarColor} size={26} />
                  <span className="min-w-0 text-sm">
                    <span className="block truncate font-semibold">{r.author.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      on{" "}
                      <ExperienceLink review={r} onOpenExperience={onOpenExperience} />
                      {" · "}
                      {relativeTime(r.createdAt)}
                    </span>
                  </span>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function FaqSection() {
  return (
    // id="faq": the footer's Help & FAQ escape hatch scrolls here (R23)
    <section id="faq" aria-labelledby="faq-heading" className="mx-auto max-w-7xl px-4 pb-24 pt-10 sm:px-6">
      <div className="grid gap-8 lg:grid-cols-5 lg:gap-12">
        {/* LEFT: header + one reassurance line. Every claim in the paragraph
            restates copy that already exists in the FAQ (cancellation window,
            fee shown at checkout, Report button); no invented support channels */}
        <div className="lg:col-span-2">
          <SectionHead
            icon={MessageCircleQuestion}
            title={<span id="faq-heading">Good to know</span>}
            sub="The short version of fees, refunds and how bookings work."
          />
          <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground">
            Cancel free up to 24 hours before start, see the full total with the service fee as
            its own line before you pay, and use the Report button on any experience page if
            something feels off.
          </p>
        </div>

        {/* RIGHT: one card holding all six items; items separate on the shared
            border-border rule. Trigger rows keep the built-in chevron, hover
            and focus styles, and clear 44px+ height via their py-4 padding */}
        <div className="lg:col-span-3">
          <div className="rounded-2xl border border-border bg-card px-5 py-2 sm:px-6">
            <Accordion type="single" collapsible>
              {FAQ_ITEMS.map((f, i) => (
                <AccordionItem key={f.q} value={`faq-${i}`}>
                  <AccordionTrigger className="font-display text-base font-bold">{f.q}</AccordionTrigger>
                  <AccordionContent>
                    <p className="text-[15px] leading-relaxed text-muted-foreground">{f.a}</p>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </div>
      </div>
    </section>
  );
}
