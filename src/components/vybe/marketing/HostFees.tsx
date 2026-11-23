"use client";

// R20-4b-D: Host CTA (upgraded from the DiscoverView flame banner, keeps its
// proven copy and the id="host" anchor) + the pricing honesty band. All money
// numbers derive from the pricing constants, never hardcoded, per the honesty
// rules in docs/archive/rounds/R20.md (UX research, section 8).
//
// Motion contract: static render (R29 removed the Reveal scroll-reveal; the
// left flame panel and right diagram render together, deliberately without
// entrance motion).

import { ArrowRight, BadgePercent, Banknote, CalendarClock, Clock, Users2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HOST_SHARE_RATE, SERVICE_FEE_RATE } from "@/lib/constants";

// real, computed claims (no hardcoded marketing numbers): the host share and
// checkout fee come straight from the pricing constants
const HOST_SHARE_PCT = Math.round(HOST_SHARE_RATE * 100); // 88
const SERVICE_FEE_PCT = Math.round(SERVICE_FEE_RATE * 100); // 12

// R29: FeesBand removed — the guest-facing fee facts live in the FAQ (service
// fee, cancellation, SAR/USD note) and the footer's pricing line; repeating
// them in a third band was the redundancy the audit flagged.

export interface HostSectionProps {
  onBecomeHost: () => void;
}

export function HostSection({ onBecomeHost }: HostSectionProps) {
  return (
    <section id="host" className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
      <div className="grid overflow-hidden rounded-3xl lg:grid-cols-2">
        {/* LEFT: the page's deliberate color-block device. Static (no Reveal):
            it sits beside the revealed right panel, so animating both would
            fade the columns out of sync. */}
        <div className="bg-flame-gradient p-8 text-white sm:p-12">
          <p className="font-display text-xs font-bold uppercase tracking-widest text-white">Host on VYBE</p>
          <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">You know something the city wants to learn.</h2>
          <p className="mt-3 text-white">
            Host your own experience, set your price, meet new people. VYBE handles
            payments, scheduling, and the boring stuff.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button
              size="lg"
              className="h-11 rounded-full bg-volt font-bold text-volt-ink hover:bg-volt"
              onClick={onBecomeHost}
            >
              Become a host <ArrowRight size={16} className="rtl:rotate-180" />
            </Button>
          </div>
          {/* real claims only: the share rate and cancellation policy come from
              the pricing constants, no fabricated rating. [R23] the 88% claim
              lives ONCE here in the diagram + benefit row; the left chips carry
              different facts instead of repeating it a third time. */}
          <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold text-white">
            <span className="inline-flex items-center gap-1.5">
              <BadgePercent size={15} aria-hidden /> Free to list
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock size={15} aria-hidden /> Free cancellation up to 24 hours before start
            </span>
          </div>
        </div>

        {/* RIGHT: the fee diagram is a real data visual built from the
            constants, plus the three host benefits. R29: renders statically —
            the per-section scroll-reveal motion was removed as decorative
            noise. */}
        <div className="bg-card p-8 sm:p-12">
          <div className="rounded-2xl border border-border bg-background p-5">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Where the money goes</p>
            {/* a diagram, not a screenshot: role="img" + one spoken sentence so
                screen readers get the split without reading bare div widths */}
            <div
              role="img"
              aria-label={`For every 100 dollars booked, the host keeps ${HOST_SHARE_PCT} dollars and VYBE charges a ${SERVICE_FEE_PCT} percent service fee.`}
            >
              <div className="mt-3 flex h-10 overflow-hidden rounded-full">
                <div className="bg-primary" style={{ width: `${HOST_SHARE_PCT}%` }} />
                <div className="bg-muted" style={{ width: `${SERVICE_FEE_PCT}%` }} />
              </div>
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-primary" aria-hidden />
                  You keep {HOST_SHARE_PCT}%
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-muted-foreground/40" aria-hidden />
                  Service fee {SERVICE_FEE_PCT}%
                </span>
              </div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Illustrative: for every $100 booked (USD).</p>
          </div>

          <div className="mt-6 flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground">
                <Banknote size={18} aria-hidden />
              </span>
              <div>
                <p className="font-semibold">Keep {HOST_SHARE_PCT}% of every booking</p>
                <p className="text-sm text-muted-foreground">
                  Tracked automatically in your host dashboard, withdrawable from $10 (USD).
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground">
                <CalendarClock size={18} aria-hidden />
              </span>
              <div>
                <p className="font-semibold">Your schedule, your price</p>
                <p className="text-sm text-muted-foreground">
                  Set the group size, meeting point and dates per experience.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground">
                <Users2 size={18} aria-hidden />
              </span>
              <div>
                <p className="font-semibold">Meet people who share your vibe</p>
                <p className="text-sm text-muted-foreground">
                  Hosting builds your crew and your reputation with reviews.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
