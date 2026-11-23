"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { create } from "zustand";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ShieldCheck } from "lucide-react";
import { REFUND_POLICIES, SERVICE_FEE_RATE, HOST_SHARE_RATE } from "@/lib/constants";
import { useHelpDialog } from "./HelpDialog";

// ---------- tiny module store so Footer / AuthModal / BookingModal can all open these ----------

type LegalDoc = "terms" | "privacy" | null;

interface LegalState {
  open: LegalDoc;
  show: (doc: Exclude<LegalDoc, null>) => void;
  hide: () => void;
}

export const useLegalDialog = create<LegalState>((set) => ({
  open: null,
  show: (doc) => set({ open: doc }),
  hide: () => set({ open: null }),
}));

export function LegalLink({ doc, children, className }: { doc: Exclude<LegalDoc, null>; children: React.ReactNode; className?: string }) {
  const show = useLegalDialog((s) => s.show);
  return (
    <button
      type="button"
      onClick={() => show(doc)}
      className={className ?? "font-semibold text-link underline-offset-2 hover:underline"}
    >
      {children}
    </button>
  );
}

// ---------- shared shell ----------

function LegalShell({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: React.ReactNode;
}) {
  // [B-13/R42] loop-closure: this footer line WAS the entire support surface —
  // a plain-text address. The address now opens the help dialog (code prefill,
  // copy buttons) instead of dead-ending.
  const showHelp = useHelpDialog((s) => s.show);
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 font-display">
          <ShieldCheck size={18} className="text-primary" /> {title}
        </DialogTitle>
        <DialogDescription>{intro}</DialogDescription>
      </DialogHeader>
      <div className="vybe-scroll -mx-1 max-h-[52vh] space-y-4 overflow-y-auto px-1 text-sm leading-relaxed text-foreground/90">
        {children}
      </div>
      <p className="border-t border-border pt-3 text-xs text-muted-foreground">
        Questions?{" "}
        <button
          type="button"
          onClick={() => showHelp()}
          className="font-semibold text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          Reach the team at support@vybe.io
        </button>
        .
      </p>
    </>
  );
}

function Section({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="font-display text-sm font-bold text-foreground">{heading}</h3>
      <p className="mt-1">{children}</p>
    </section>
  );
}

// ---------- the two documents ----------

// real, computed claims (SocialProof.tsx pattern): fee/share percents derive
// from the pricing constants, never hardcoded
const SERVICE_FEE_PCT = Math.round(SERVICE_FEE_RATE * 100); // 12
const HOST_SHARE_PCT = Math.round(HOST_SHARE_RATE * 100); // 88

const TERMS_SECTIONS = [
  {
    heading: "1. Accounts",
    body: "You must be 18+ to book or host. Keep your sign-in credentials private: you're responsible for activity on your account. We may suspend accounts that break these terms or endanger the community.",
  },
  {
    heading: "2. Bookings & payment",
    // [R36/QA1-1] honest copy: the flow charges the full total at booking —
    // the old authorize-then-capture wording described a flow that doesn't exist.
    body: `When you book, your card is charged the full total right away (experience price + ${SERVICE_FEE_PCT}% service fee). We store just the card brand and last four digits. Full card data never touches our servers.`,
  },
  {
    heading: "3. Cancellations & refunds",
    body: `Free cancellation up to 24h before start: ${REFUND_POLICIES.FULL}. Within 24h of start: ${REFUND_POLICIES.PARTIAL}. After it starts: ${REFUND_POLICIES.NONE}. Approved refunds return to your original payment method within 5 to 10 business days.`,
  },
  {
    heading: "4. Hosting on VYBE",
    body: `Hosts must deliver what the listing promises, hold required permits and insurance, and keep availability accurate. Listings that mislead guests are paused or removed. Hosts keep ${HOST_SHARE_PCT}% of every booking.`,
  },
  {
    heading: "5. Community rules",
    body: "Be real, be kind, be safe. Reviews must come from completed guests and reflect genuine experiences. Harassment, spam, and fake listings aren't tolerated: report anything that feels off and our trust & safety team will review it within 24 hours.",
  },
  {
    heading: "6. Liability",
    body: "VYBE is a marketplace: experiences are provided by independent hosts. We facilitate bookings and payments and step in when things go wrong, but we don't own or operate the experiences themselves. Our liability is limited to the amount you paid for the affected booking.",
  },
];

const PRIVACY_SECTIONS = [
  {
    heading: "1. What we collect",
    body: "Account basics (name, email, city, interests, avatar color), the content you post, booking and message history, and standard technical logs (device, browser, approximate location from IP).",
  },
  {
    heading: "2. Payments",
    body: "Card details are handled by our payment processor. We only ever store the card brand and last four digits so you can recognize your saved method, never the full number, CVC, or authorization codes.",
  },
  {
    heading: "3. Cookies & session",
    body: "We use a single first-party session cookie to keep you signed in, plus local preferences like your theme choice. No third-party ad trackers, no cross-site profiling.",
  },
  {
    heading: "4. How we use it",
    body: "To run the marketplace: personalize your feed, process bookings and payouts, send you booking and message notifications, and keep the community safe. We never sell your personal data.",
  },
  {
    heading: "5. Your rights",
    body: "You can view, edit, and correct your profile anytime, download your data on request, and delete your account, which removes your personal data within 30 days (except records we must keep for payments and legal compliance).",
  },
  {
    heading: "6. Contact",
    body: "Privacy questions or data requests: privacy@vybe.io. We respond to all verified requests within 30 days.",
  },
];

export function LegalDialogs() {
  const open = useLegalDialog((s) => s.open);
  const hide = useLegalDialog((s) => s.hide);
  const terms = open === "terms";
  const privacy = open === "privacy";

  // [R50, R48-c propagation] both documents are controlled from the module
  // store and never render DialogTriggers, so Radix's default close-focus
  // path is a no-op on both and Escape/X strands keyboard users on <body>.
  // One capture serves whichever doc opens (the store holds a single doc
  // key — terms and privacy are mutually exclusive). The capture runs in a
  // layout effect so it beats Radix's passive mount-focus to activeElement;
  // the restore no-ops gracefully if the opener unmounted meanwhile (an
  // AuthModal consent link that completed a login). preventScroll keeps the
  // restore from fighting dialog-close scroll. The iso pattern keeps SSR
  // clean (useLayoutEffect warns when server-rendered).
  const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
  const openerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!open) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  // [R50, R48-c propagation] shared by both DialogContent instances below —
  // replace Radix's no-trigger no-op (focus lands on <body>) with the
  // captured opener; composeEventHandlers skips Radix's own handler once we
  // preventDefault
  const restoreOpenerFocus = (e: { preventDefault: () => void }) => {
    e.preventDefault();
    const opener = openerRef.current;
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  };

  return (
    <>
      {/* Terms of Service */}
      <Dialog open={terms} onOpenChange={(o) => !o && hide()}>
        <DialogContent
          aria-describedby="legal-terms-desc"
          onCloseAutoFocus={restoreOpenerFocus}
          className="vybe-scroll max-h-[92dvh] overflow-y-auto rounded-3xl sm:max-w-lg"
        >
          <p id="legal-terms-desc" className="sr-only">
            The full Terms of Service for VYBE.
          </p>
          {terms && (
            <LegalShell
              title="Terms of Service"
              intro="The short version of the deal between you and VYBE, effective for all bookings and listings."
            >
              {TERMS_SECTIONS.map((s) => (
                <Section key={s.heading} heading={s.heading}>{s.body}</Section>
              ))}
            </LegalShell>
          )}
        </DialogContent>
      </Dialog>

      {/* Privacy Policy */}
      <Dialog open={privacy} onOpenChange={(o) => !o && hide()}>
        <DialogContent
          aria-describedby="legal-privacy-desc"
          onCloseAutoFocus={restoreOpenerFocus}
          className="vybe-scroll max-h-[92dvh] overflow-y-auto rounded-3xl sm:max-w-lg"
        >
          <p id="legal-privacy-desc" className="sr-only">
            The full Privacy Policy for VYBE.
          </p>
          {privacy && (
            <LegalShell
              title="Privacy Policy"
              intro="What we collect, why we collect it, and the controls you always keep."
            >
              {PRIVACY_SECTIONS.map((s) => (
                <Section key={s.heading} heading={s.heading}>{s.body}</Section>
              ))}
            </LegalShell>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
