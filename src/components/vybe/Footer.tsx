"use client";

import { useEffect, useState } from "react";
import { CircleHelp, LifeBuoy, MapPin } from "lucide-react";
import { Logo } from "./Brand";
import { LegalLink } from "./LegalDialogs";
import { useHelpDialog } from "./HelpDialog";
import { SAR_PER_USD, scrollToId } from "./bits";
import { useVybe } from "@/lib/store";
import { get } from "@/lib/api";
import { CITIES } from "@/lib/constants";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

const FOCUS_LINK =
  "relative before:absolute before:inset-x-0 before:-inset-y-3 before:content-[''] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded";

export function Footer() {
  // per-field selectors (same pattern as Navbar): whole-store destructuring
  // would re-render the footer on every store change
  const navigate = useVybe((s) => s.navigate);
  const requireAuth = useVybe((s) => s.requireAuth);
  const setSearch = useVybe((s) => s.setSearch);
  const user = useVybe((s) => s.user);
  const viewName = useVybe((s) => s.view.name);
  // [B-13/R42] the support dialog is deliberately NOT auth-gated: guests
  // (and the suspended-login dead end, which points at this same address)
  // must be able to reach support pre-auth
  const showHelp = useHelpDialog((s) => s.show);
  // on the experience view the mobile sticky booking bar stacks on top of the
  // tab bar (~64px), so the footer needs the taller mobile clearance there
  const hasBookingBar = useVybe((s) => s.view.name === "experience");
  const year = new Date().getFullYear();
  // [R23] real popularity: the city list comes from /api/meta's topCities (live
  // listing counts), not CITIES array order — the two previously disagreed.
  // Falls back to the constant order while loading or on failure.
  const [topCities, setTopCities] = useState<{ city: string; count: number }[] | null>(null);
  useEffect(() => {
    let alive = true;
    get<{ topCities: { city: string; count: number }[] }>("/api/meta")
      .then((m) => {
        if (alive) setTopCities(m.topCities ?? []);
      })
      .catch(() => {
        /* keep fallback */
      });
    return () => {
      alive = false;
    };
  }, []);
  const gated = (name: "communities" | "trips" | "wishlist" | "host" | "host-create", reason: string) => () => {
    // [R36/QA] requireAuth returns true for a signed-in user WITHOUT running
    // the action — the old unconditional call made these footer links dead
    // buttons for signed-in users (guests still get the auth dialog + replay).
    // Same boolean-gate shape as the Navbar nav pills.
    if (!requireAuth(reason, () => navigate({ name }))) return;
    navigate({ name });
  };
  // R20 guest dead-end repair: profile/become-host is signed-in-only (the
  // signed-out profile shows a generic card), so guests get routed to the
  // public host pitch on the discover landing instead
  const goBecomeHost = () => {
    if (user) {
      navigate({ name: "profile", id: "become-host" });
      return;
    }
    if (viewName === "discover") {
      scrollToId("host");
    } else {
      navigate({ name: "discover" });
      // one frame for the landing to mount, then land on the host section
      window.setTimeout(() => scrollToId("host"), 50);
    }
  };
  // city shortcuts genuinely filter the discover grid; like the hero chips but
  // stricter: stale query/category are cleared too (columns read as "clean starts")
  const goCity = (city: string) => () => {
    setSearch({ city, query: "", category: "" });
    navigate({ name: "discover" });
  };
  // [R23] help escape hatch: the FAQ lives on the discover landing
  const goFaq = () => {
    if (viewName === "discover") {
      scrollToId("faq");
    } else {
      navigate({ name: "discover" });
      window.setTimeout(() => scrollToId("faq"), 50);
    }
  };
  const cities =
    topCities && topCities.length >= 3 ? topCities.slice(0, 6).map((c) => c.city) : CITIES.slice(0, 6);
  return (
    <footer className={cn("mt-auto border-t border-border/70 bg-card lg:pb-0", hasBookingBar ? "pb-40" : "pb-16")}>
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-16">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-sm">
            <Logo size="sm" onClick={() => navigate({ name: "discover" })} />
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Small-group experiences hosted by locals. Book a spot for tonight,
              meet your people, and see your city from a new angle.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 text-sm md:grid-cols-4">
            <div>
              <h3 className="font-display font-bold">Explore</h3>
              <ul className="mt-3 flex flex-col gap-2 text-muted-foreground">
                <li><button className={cn("hover:text-foreground", FOCUS_LINK)} onClick={() => navigate({ name: "discover" })}>All experiences</button></li>
                {/* [R23] guest browsing is public read-only now */}
                <li><button className={cn("hover:text-foreground", FOCUS_LINK)} onClick={() => navigate({ name: "communities" })}>Communities</button></li>
                <li><button className={cn("hover:text-foreground", FOCUS_LINK)} onClick={gated("trips", "Sign in to see your bookings")}>Trips</button></li>
                <li><button className={cn("hover:text-foreground", FOCUS_LINK)} onClick={gated("wishlist", "Sign in to see your saved experiences")}>Wishlist</button></li>
              </ul>
            </div>
            <div>
              <h3 className="font-display font-bold">Host</h3>
              <ul className="mt-3 flex flex-col gap-2 text-muted-foreground">
                <li><button className={cn("hover:text-foreground", FOCUS_LINK)} onClick={goBecomeHost}>Become a host</button></li>
                <li><button className={cn("hover:text-foreground", FOCUS_LINK)} onClick={gated("host", "Sign in to open your host dashboard")}>Host dashboard</button></li>
                <li><button className={cn("hover:text-foreground", FOCUS_LINK)} onClick={gated("host-create", "Sign in to create an experience")}>Create an experience</button></li>
              </ul>
            </div>
            <div>
              <h3 className="font-display font-bold">Trust</h3>
              {/* R20: the three trust-promise rows are gone — each only opened the
                  terms doc and "Secure payments" claimed an unimplemented feature
                  (Stripe is deferred). The canonical legal links stay. */}
              <ul className="mt-3 flex flex-col gap-2 text-muted-foreground">
                <li><button className={cn("inline-flex items-center gap-1.5 hover:text-foreground", FOCUS_LINK)} onClick={goFaq}><CircleHelp size={14} aria-hidden /> Help & FAQ</button></li>
                {/* [B-13/R42] contact support — the dialog prefills the signed-in
                    user's latest booking code (see HelpDialog) */}
                <li>
                  <button className={cn("inline-flex items-center gap-1.5 hover:text-foreground", FOCUS_LINK)} onClick={() => showHelp()}>
                    <LifeBuoy size={14} aria-hidden /> Contact support
                  </button>
                </li>
                <li><LegalLink doc="terms" className={cn("inline-flex items-center gap-1 hover:text-foreground", FOCUS_LINK)}>Terms of Service</LegalLink></li>
                <li><LegalLink doc="privacy" className={cn("inline-flex items-center gap-1 hover:text-foreground", FOCUS_LINK)}>Privacy Policy</LegalLink></li>
              </ul>
            </div>
            <div>
              <h3 className="font-display font-bold">Top cities</h3>
              <ul className="mt-3 flex flex-col gap-2 text-muted-foreground">
                {cities.map((city) => (
                  <li key={city}>
                    <button
                      className={cn("inline-flex items-center gap-1.5 hover:text-foreground", FOCUS_LINK)}
                      onClick={goCity(city)}
                    >
                      <MapPin size={13} aria-hidden />
                      {city}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
        <Separator className="my-8" />
        <div className="flex flex-col items-center justify-between gap-3 text-xs text-muted-foreground sm:flex-row">
          <p>© {year} VYBE Technologies. All vibes reserved.</p>
          {/* [R23] was an infra liveness dot ("All systems vibing" / "Degraded,
              hang tight") polling /api every 25s per visitor — internal ops
              framing on a marketing surface. User-relevant info now. */}
          {/* [N3/R52] peg rides the SAR_PER_USD constant (bits.tsx) —
              toFixed(2) keeps the "3.75" copy verbatim */}
          <p>Prices are listed in SAR (at the official {SAR_PER_USD.toFixed(2)} peg) and charged in USD.</p>
        </div>
      </div>
    </footer>
  );
}
