"use client";

// R20-4b-D: Host CTA (upgraded from the DiscoverView flame banner, keeps its
// proven copy and the id="host" anchor) + the pricing honesty band. All money
// numbers derive from the pricing constants, never hardcoded, per the honesty
// rules in docs/archive/rounds/R20.md (UX research, section 8).
//
// Motion contract: static render (R29 removed the Reveal scroll-reveal; the
// left flame panel and right diagram render together, deliberately without
// entrance motion).

import { ArrowRight, BadgePercent, CalendarClock, Users2 } from "lucide-react";
import { VybeImage } from "../bits";
import { PageSection } from "./primitives";
import { Button } from "@/components/ui/button";
import { HOST_SHARE_RATE, SERVICE_FEE_RATE } from "@/lib/constants";

// real, computed claims (no hardcoded marketing numbers): the host share and
// checkout fee come straight from the pricing constants
const HOST_SHARE_PCT = Math.round(HOST_SHARE_RATE * 100); // 88
const SERVICE_FEE_PCT = Math.round(SERVICE_FEE_RATE * 100); // 12

// R29: FeesBand removed — the guest-facing fee facts live in the FAQ (service
// fee, cancellation, SAR/USD note) and the footer's pricing line; repeating
// them in a third band was the redundancy the audit flagged.

const HOST_PHOTO = "/img/experiences/pottery-4.jpg";

// real product facts only (free listing, own price/dates, reviews build reputation)
const BENEFITS = [
  { icon: BadgePercent, title: "Free to list", body: "No listing fee; payouts from $10." },
  { icon: CalendarClock, title: "Your price, your dates", body: "Set group size and meeting point." },
  { icon: Users2, title: "Build your crew", body: "Reviews grow your reputation." },
] as const;

export interface HostSectionProps {
  onBecomeHost: () => void;
}

export function HostSection({ onBecomeHost }: HostSectionProps) {
  return (
    <PageSection id="host" aria-labelledby="host-heading">
      <div className="grid overflow-hidden rounded-3xl border border-border bg-card md:grid-cols-2">
        {/* photo: card ratio when stacked; from lg it fills the row the copy
            column sets, so the two halves always share one height */}
        <div className="relative aspect-hero md:aspect-auto">
          <VybeImage
            src={HOST_PHOTO}
            alt="A host's hands shaping clay on a pottery wheel"
            sizes="(max-width: 768px) 100vw, 624px"
          />
        </div>

        <div className="p-6 sm:p-10 lg:p-12">
          <h2
            id="host-heading"
            className="max-w-[18ch] font-display text-[1.75rem] font-bold leading-[1.1] tracking-[-0.02em] text-balance sm:text-[2rem]"
          >
            You know something the city wants to learn.
          </h2>
          <p className="mt-3 max-w-[48ch] text-base leading-relaxed text-muted-foreground">
            Host your own experience, set your price, meet new people. VYBE handles
            payments, scheduling, and the boring stuff.
          </p>

          {/* a diagram, not a screenshot: role="img" + one spoken sentence */}
          <div className="mt-8 rounded-2xl border border-border bg-background p-5">
            <div className="flex items-baseline justify-between gap-4">
              <p className="text-sm font-semibold">Where the money goes</p>
              <p className="text-xs text-muted-foreground">Illustrative, per $100 booked (USD)</p>
            </div>
            <div
              role="img"
              aria-label={`For every 100 dollars booked, the host keeps ${HOST_SHARE_PCT} dollars and VYBE charges a ${SERVICE_FEE_PCT} percent service fee.`}
            >
              <div className="mt-4 flex h-3 gap-1 overflow-hidden rounded-full">
                <div className="rounded-full bg-foreground" style={{ width: `${HOST_SHARE_PCT}%` }} />
                <div className="rounded-full bg-muted-foreground/30" style={{ width: `${SERVICE_FEE_PCT}%` }} />
              </div>
              <div className="mt-3 flex flex-wrap justify-between gap-x-6 gap-y-1 text-sm">
                <span>
                  <span className="font-display text-lg font-bold">{HOST_SHARE_PCT}%</span>{" "}
                  <span className="text-muted-foreground">you keep</span>
                </span>
                <span>
                  <span className="font-display text-lg font-bold">{SERVICE_FEE_PCT}%</span>{" "}
                  <span className="text-muted-foreground">service fee</span>
                </span>
              </div>
            </div>
          </div>

          <ul className="mt-6 grid gap-4 sm:grid-cols-3 md:grid-cols-1 xl:grid-cols-3">
            {BENEFITS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-3 xl:flex-col xl:gap-2">
                <Icon size={18} aria-hidden className="mt-0.5 shrink-0 text-muted-foreground" />
                <span>
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-sm text-muted-foreground">{body}</span>
                </span>
              </li>
            ))}
          </ul>

          <Button variant="flame" size="lg" className="mt-8 h-12 rounded-full px-7 font-semibold" onClick={onBecomeHost}>
            Become a host <ArrowRight size={16} className="rtl:rotate-180" aria-hidden />
          </Button>
        </div>
      </div>
    </PageSection>
  );
}
