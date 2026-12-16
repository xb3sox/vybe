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

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Avatar } from "@/components/vybe/Brand";
import { RatingStars, relativeTime, SAR_PER_USD } from "@/components/vybe/bits";
import { PageSection, SectionHead } from "@/components/vybe/marketing/primitives";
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

// Reviews: one equal-column row (1, 2 or 3 columns by count), so no column
// ever holds dead space beside a taller featured card. Each card is a flat
// bordered quote: stars, the quote in the display face, author and the
// reviewed experience. The skeleton is the same grid in the same shape.
function reviewCols(n: number) {
  return n >= 3 ? "lg:grid-cols-3" : n === 2 ? "md:grid-cols-2" : "";
}

export function ReviewsSkeleton() {
  return (
    <PageSection aria-busy="true" aria-label="Loading recent reviews">
      <SectionHead title="Loved out there" sub="Recent reviews from completed bookings" />
      <div className={`mt-6 grid gap-4 sm:gap-6 ${reviewCols(3)}`}>
        {[0, 1, 2].map((i) => (
          <figure key={i} aria-hidden="true" className="flex min-h-[248px] flex-col rounded-2xl border border-border bg-card p-6">
            <span className="vybe-skeleton h-4 w-24 rounded" />
            <span className="mt-4 block h-5 w-full vybe-skeleton rounded" />
            <span className="mt-2 block h-5 w-11/12 vybe-skeleton rounded" />
            <span className="mt-2 block h-5 w-2/3 vybe-skeleton rounded" />
            <span className="mt-auto flex items-center gap-3 pt-6">
              <span className="vybe-skeleton h-9 w-9 shrink-0 rounded-full" />
              <span className="vybe-skeleton h-3.5 w-36 rounded" />
            </span>
          </figure>
        ))}
      </div>
    </PageSection>
  );
}

export function ReviewsSection({
  reviews,
  onOpenExperience,
}: {
  reviews: SocialProofReview[];
  onOpenExperience: (id: string) => void;
}) {
  if (reviews.length === 0) return null;
  const shown = reviews.slice(0, 3);

  return (
    <PageSection aria-labelledby="reviews-heading">
      <SectionHead titleId="reviews-heading" title="Loved out there" sub="Recent reviews from completed bookings" />
      <div className={`mt-6 grid gap-4 sm:gap-6 ${reviewCols(shown.length)}`}>
        {shown.map((r) => (
          <figure key={r.id} className="flex flex-col rounded-2xl border border-border bg-card p-6">
            <div className="flex items-center justify-between gap-3">
              <RatingStars rating={r.rating} size={15} />
              <span className="truncate text-xs font-medium text-muted-foreground">{r.experience.city}</span>
            </div>
            {/* full text on the title attribute so nothing is truly hidden */}
            <blockquote
              title={r.comment}
              className="mt-4 font-display text-lg font-semibold leading-snug tracking-[-0.01em] line-clamp-5"
            >
              {r.comment}
            </blockquote>
            <figcaption className="mt-auto flex items-center gap-3 pt-6">
              <Avatar name={r.author.name} color={r.author.avatarColor} size={36} />
              <span className="min-w-0 text-sm">
                <span className="block truncate font-semibold">{r.author.name}</span>
                <span className="block text-xs text-muted-foreground">
                  on <ExperienceLink review={r} onOpenExperience={onOpenExperience} />
                  {" · "}
                  {relativeTime(r.createdAt)}
                </span>
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
    </PageSection>
  );
}

export function FaqSection() {
  return (
    // id="faq": the footer's Help & FAQ escape hatch scrolls here (R23)
    <PageSection id="faq" aria-labelledby="faq-heading">
      <div className="grid gap-8 lg:grid-cols-5 lg:gap-16">
        {/* every claim in the paragraph restates copy that already exists in
            the FAQ (cancellation window, fee line, Report button) */}
        <div className="lg:col-span-2">
          <SectionHead titleId="faq-heading" title="Good to know" sub="The short version of fees, refunds and how bookings work." />
          <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground">
            Cancel free up to 24 hours before start, see the full total with the service fee as
            its own line before you pay, and use the Report button on any experience page if
            something feels off.
          </p>
        </div>
        <div className="lg:col-span-3">
          <Accordion type="single" collapsible className="border-t border-border">
            {FAQ_ITEMS.map((f, i) => (
              <AccordionItem key={f.q} value={`faq-${i}`}>
                <AccordionTrigger className="py-5 font-display text-[17px] font-semibold hover:no-underline">{f.q}</AccordionTrigger>
                <AccordionContent>
                  <p className="max-w-[65ch] text-[15px] leading-relaxed text-muted-foreground">{f.a}</p>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </div>
    </PageSection>
  );
}
