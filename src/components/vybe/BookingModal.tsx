"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
// [R60-D] mobile checkout shell: the app's (until now booking-unused) Radix
// Sheet — same primitive family as the Dialog, so the close-guard and
// opener-restore contracts below transfer one-to-one.
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  ArrowLeft, Lock, CreditCard, ShieldCheck, CalendarDays, Users, MapPin,
  CheckCircle2, PartyPopper, Ticket, Copy, XCircle, RefreshCw,
} from "lucide-react";
import { VybeImage } from "@/components/vybe/bits";
import { useVybe } from "@/lib/store";
import { get, api, post } from "@/lib/api";
import type { BookingDTO, ExperienceDTO, SlotDTO } from "@/lib/types";
import { Avatar } from "./Brand";
import { formatDateLong, formatDuration, formatMoney, formatUsd, SAR_PER_USD } from "./bits";
import { REFUND_POLICIES, SERVICE_FEE_RATE } from "@/lib/constants";
// [R61/⑤] the shared guests-stepper + slot-picker widget (unified with the
// listing aside); its exported pure helpers ARE the [R60-D]/[D-5] capacity
// math — this flow's derivations and clamp effect call them so both surfaces
// share ONE implementation.
import { BookingWidget, noSatisfiableSlotExists, partyCeiling, slotUnsatisfiableFor } from "./BookingWidget";
// [R61/⑦] the ONE shared tokenized Stepper (the same component the host
// wizard renders) — checkout's step indicator.
import { Stepper } from "./Stepper";
// [R60-D] <sm viewport gate for the checkout Sheet (640px — see the hook)
import { useIsMobile } from "./use-is-mobile";

type Step = "details" | "payment" | "processing" | "success";

// [R61/⑦] checkout's two USER steps for the shared Stepper (processing and
// success are transient/terminal screens, not stepper destinations — the
// same "of 2" shape the sr-only live line and the old quiet step line both
// announced). Labels match the h2 + live-line copy exactly.
const CHECKOUT_STEPS = ["Date & guests", "Payment"] as const;

interface CardForm {
  number: string;
  name: string;
  expiry: string;
  cvc: string;
}

// [R50, R48-c propagation] both dialogs in this file are controlled without
// a DialogTrigger (the checkout root is store-driven; the policy dialog is
// setState-driven from inline links), so Radix's default close-focus path
// (trigger.focus()) is a no-op on both and Escape/X/cancel strand keyboard
// users on <body>. The AuthModal iso-layout-effect alias is hoisted to
// module scope so both components below share it; it keeps SSR clean
// (useLayoutEffect warns when server-rendered).
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function BookingModal() {
  const bookingExpId = useVybe((s) => s.bookingExpId);
  const bookingSlotId = useVybe((s) => s.bookingSlotId);
  const bookingGuests = useVybe((s) => s.bookingGuests);
  const closeBooking = useVybe((s) => s.closeBooking);
  const open = !!bookingExpId;
  // shared with BookingFlow so the overlay-close guard knows the current step
  const stepRef = useRef<Step>("details");
  // [R60-D] mobile-shell gate: checkout renders as a bottom Sheet below sm
  // (640px — the Dialog's own sm:max-w-lg boundary) and as the same centered
  // Dialog otherwise — ONE rendered instance, never two mounted shells.
  const isMobile = useIsMobile();

  // [R50, R48-c propagation] capture the opener while the checkout opens
  // (layout effect: it runs before Radix's passive mount-focus steals
  // activeElement) and refocus it on close if it still exists. The opener is
  // usually the experience page's Reserve CTA — the success-step "View my
  // trips" CTA closes + navigates, unmounting it, and the restore no-ops
  // gracefully (the accepted R48 W2 behavior, same as AuthModal's navbar
  // Sign-in path). preventScroll keeps the restore from fighting the
  // modal-close or post-navigation scroll.
  const openerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!open) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  // [R60-D] shared close contract for BOTH shells (the Sheet wraps the same
  // Radix Dialog primitive, so X / overlay / Esc all funnel here): never close
  // while payment is processing — and now SAY it instead of swallowing the
  // attempt with zero feedback, which left Esc/X feeling broken during the
  // processing step (the in-step "Cancel payment" remains the real escape).
  const guardClose = (o: boolean) => {
    if (o) return;
    if (stepRef.current === "processing") {
      toast("Payment in progress — choose 'Cancel payment' to stop.");
      return;
    }
    closeBooking();
  };

  // [R50, R48-c propagation] opener-restore shared by both shells: replaces
  // Radix's no-trigger no-op (focus lands on <body>) with the captured
  // opener; composeEventHandlers skips Radix's own handler once we
  // preventDefault.
  const restoreOpener = (e: Event) => {
    e.preventDefault();
    const opener = openerRef.current;
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  };

  // [R60-D] one flow instance, mounted under whichever shell the viewport
  // gets — all step state lives inside BookingFlow (keyed per experience),
  // so a mid-checkout viewport flip just re-runs from the details step.
  const flow = bookingExpId && (
    <BookingFlow
      key={bookingExpId}
      expId={bookingExpId}
      presetSlotId={bookingSlotId}
      presetGuests={bookingGuests}
      stepRef={stepRef}
      close={closeBooking}
    />
  );

  // [R60-D] mobile path: bottom Sheet, rounded-t-3xl to match the dialog's
  // rounded-3xl family, same vybe-scroll / max-h-[94dvh] scroll body and p-0
  // padding contract (BookingFlow carries its own px-6 padding), so the
  // on-screen keyboard case keeps inputs reachable in the scrollable body.
  // Radix warns without a Title — the sr-only "Complete your booking" sheet
  // title satisfies it. The [&>button:last-child]:z-20 lifts the sheet's
  // built-in X above the flow's sticky z-10 header: the Dialog's close button
  // ships z-20 for exactly this, but the stock sheet.tsx omits it, so the
  // class is applied from here (the last child IS the built-in Close) without
  // editing the shared ui file.
  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={guardClose}>
        <SheetContent
          side="bottom"
          className="vybe-scroll max-h-[94dvh] overflow-y-auto rounded-t-3xl p-0 [&>button:last-child]:z-20"
          // [R46-B1] same accessible-description contract as the Dialog: the
          // live step line BookingFlow renders (#booking-step-desc)
          aria-describedby="booking-step-desc"
          // [R50, R48-c propagation] same opener-restore as the Dialog path
          onCloseAutoFocus={restoreOpener}
        >
          <SheetTitle className="sr-only">Complete your booking</SheetTitle>
          {flow}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={guardClose}>
      <DialogContent
        className="vybe-scroll max-h-[94dvh] overflow-y-auto rounded-3xl p-0 sm:max-w-lg"
        // [R46-B1] the dialog's accessible description is the live step line
        // BookingFlow renders (#booking-step-desc) — SRs hear checkout
        // progress alongside the sr-only "Checkout" title
        aria-describedby="booking-step-desc"
        // [R50, R48-c propagation] the shared restoreOpener above (focus
        // lands on <body> otherwise)
        onCloseAutoFocus={restoreOpener}
      >
        <DialogTitle className="sr-only">Checkout</DialogTitle>
        {flow}
      </DialogContent>
    </Dialog>
  );
}

function BookingFlow({
  expId,
  presetSlotId,
  presetGuests,
  stepRef,
  close,
}: {
  expId: string;
  presetSlotId: string | null;
  presetGuests: number;
  stepRef: React.MutableRefObject<Step>;
  close: () => void;
}) {
  // per-field selectors keep re-renders scoped to what the flow actually uses
  const navigate = useVybe((s) => s.navigate);
  const refreshUser = useVybe((s) => s.refreshUser);
  const user = useVybe((s) => s.user);
  // [R60-D] auth gate for the empty-state "Message the host instead" CTA
  // (ExperienceView.messageHost precedent, incl. the post-login replay)
  const requireAuth = useVybe((s) => s.requireAuth);
  const [exp, setExp] = useState<ExperienceDTO | null>(null);
  const [slotId, setSlotId] = useState<string | null>(presetSlotId);
  const [guests, setGuests] = useState(Math.max(1, presetGuests || 1));
  const [slots, setSlots] = useState<SlotDTO[]>([]);
  const [step, setStep] = useState<Step>("details");
  const [card, setCard] = useState<CardForm>({ number: "", name: "", expiry: "", cvc: "" });
  const [agree, setAgree] = useState(false); // explicit opt-in required (D-25)
  const [policyOpen, setPolicyOpen] = useState(false);
  // [R50, R48-c propagation] the cancellation-policy dialog is also
  // controlled-from-state (opened by inline links, no DialogTrigger) — same
  // close-to-body gap as the checkout root above. Its opener is the inline
  // "cancellation policy" link on the details or payment step, which lives
  // inside the still-open checkout dialog, so the restore target stays
  // mounted for the dialog's whole life.
  const policyOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!policyOpen) return;
    policyOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [policyOpen]);
  const [error, setError] = useState<string | null>(null);
  // [R23] validate-all pass results, keyed by field (cleared on any edit)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [booking, setBooking] = useState<BookingDTO | null>(null);
  // [R23-W3] the preset slot vanished between page and checkout: we adopt the
  // first open slot, and this flag surfaces that swap instead of hiding it
  const [slotSwapped, setSlotSwapped] = useState(false);
  // [R60-D] busy-state for the empty-state message-host CTA (HostDashboard
  // messageGuest pattern: disable + aria-busy while the POST is in flight)
  const [msgBusy, setMsgBusy] = useState(false);
  // Round-4 [C-F12]: experience/slot fetch failure: keep the modal open with an
  // inline retry instead of self-closing behind a toast
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // [B-8] true while the details→payment transition re-checks live availability
  const [revalidating, setRevalidating] = useState(false);
  // Cancel-payment escape hatch: the in-flight booking POST runs on its own
  // AbortController so the processing step can abort it and walk back
  const abortRef = useRef<AbortController | null>(null);
  // true once the request settled (success or real failure); lets cancelPayment
  // ignore clicks that land after the request already resolved
  const settledRef = useRef(false);
  const [idemKey] = useState(() =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `bk-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );

  // keep the overlay-close guard (in BookingModal) in sync with the step
  useEffect(() => {
    stepRef.current = step;
  }, [step, stepRef]);

  // load experience + slots in parallel (independent fetches); all state updates happen after awaits
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [data, s] = await Promise.all([
          get<ExperienceDTO>(`/api/experiences/${expId}`),
          get<SlotDTO[]>(`/api/experiences/${expId}/availability`),
        ]);
        if (cancelled) return;
        setLoadError(null);
        setExp(data);
        setSlots(s);
        // [R23-W3] if the guest's picked slot no longer exists, the fallback
        // below adopts the first open slot — flag it so checkout can say so
        if (presetSlotId && !s.some((x) => x.id === presetSlotId)) setSlotSwapped(true);
        setSlotId((cur) => (cur && s.some((x) => x.id === cur) ? cur : s[0]?.id ?? null));
        // respect the host's minimum group size (A4-6)
        const party = Math.max(data.minGuests || 1, presetGuests || 1);
        setGuests(party);
        // widget already chose slot + party: this fresh availability fetch is the
        // goToPayment re-check (same guards), so skip the redundant step 1
        const fresh = presetSlotId ? s.find((x) => x.id === presetSlotId) : undefined;
        if (fresh && fresh.spotsLeft >= party) setStep("payment");
      } catch (e) {
        if (cancelled) return;
        // Round-4 [C-F12]: inline error state (retried via `attempt`), no toast-and-close
        setLoadError(e instanceof Error ? e.message : "Could not load experience");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [expId, attempt, close, presetSlotId, presetGuests]);

  const selectedSlot = useMemo(() => slots.find((s) => s.id === slotId) || null, [slots, slotId]);

  // [R60-D] party-clamp bug fix: a slot whose remaining seats cannot seat the
  // listing's minimum party is UNSATISFIABLE for this listing. The old clamp
  // floored its ceiling at minGuests (maxHere = Math.max(min, …)), which let
  // `guests` ride ABOVE spotsLeft whenever spotsLeft < minGuests — the chips
  // showed disabled, but Continue stayed enabled and goToPayment silently
  // no-op'd: a silent dead-end. The derived values drive the honest UI: an
  // unsatisfiable selection is spoken inline near the slot list, the stepper
  // is wholly disabled with its reason, and Continue either auto-escapes (a
  // satisfiable time exists — goToPayment adopts it) or disables with a
  // reason (none does).
  const minGuests = exp ? Math.max(exp.minGuests || 1, 1) : 1;
  // [R61/⑤] the derivations call the BookingWidget's shared pure helpers — the
  // same ONE implementation the widget's own stepper/chips run on
  const slotUnsatisfiable = slotUnsatisfiableFor(selectedSlot, minGuests);
  const noSatisfiableSlot = noSatisfiableSlotExists(slots, minGuests);

  // [R25] keep the party inside the selected slot's REAL capacity: the preset
  // slot can be swapped to a smaller fallback, and checkout must never submit
  // an over-capacity party that only fails after the guest typed their card.
  // When the clamp fires we say so out loud (partyAdjusted notice below).
  // [R60-D] the ceiling is now the honest Math.min(maxGuests, spotsLeft) with
  // NO minGuests floor — guests must never ride above spotsLeft; a slot below
  // the minimum is unsatisfiable (not clampable), so the effect skips it and
  // the disabled stepper + inline alert carry that case instead.
  const [partyAdjusted, setPartyAdjusted] = useState(false);
  useEffect(() => {
    if (!selectedSlot || !exp) return;
    if (selectedSlot.spotsLeft < minGuests) return; // unsatisfiable: never clamp above real capacity
    const maxHere = partyCeiling(exp.maxGuests, selectedSlot.spotsLeft);
    if (guests > maxHere) {
      setGuests(maxHere);
      setPartyAdjusted(true);
    }
  }, [selectedSlot, exp, guests, minGuests]);
  const subtotal = exp ? exp.price * guests : 0;
  // [R23-W1] rate from the pricing constant, same source as the server math
  const serviceFee = exp ? Math.round(subtotal * SERVICE_FEE_RATE * 100) / 100 : 0;
  const serviceFeePct = Math.round(SERVICE_FEE_RATE * 100);
  const total = Math.round((subtotal + serviceFee) * 100) / 100;

  const luhn = (num: string) => {
    let sum = 0, alt = false;
    for (let i = num.length - 1; i >= 0; i--) {
      let d = parseInt(num[i], 10);
      if (alt) { d *= 2; if (d > 9) d -= 9; }
      sum += d; alt = !alt;
    }
    return sum % 10 === 0;
  };

  const formatCardNumber = (v: string) =>
    v.replace(/\D/g, "").slice(0, 19).replace(/(\d{4})(?=\d)/g, "$1 ");
  const formatExpiry = (v: string) => {
    const digits = v.replace(/\D/g, "").slice(0, 4);
    return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
  };

  const submitBooking = async () => {
    if (!exp) return;
    setError(null);
    const digits = card.number.replace(/\s/g, "");
    // [R23] validate-all-and-mark: every offending field is flagged at once
    // instead of surfacing one error per submit (sequential whack-a-mole).
    // The alert carries the first message; the red fields carry the rest.
    const invalid: Record<string, string> = {};
    if (digits.length < 13 || !luhn(digits)) invalid.number = "Card number looks invalid: try 4242 4242 4242 4242 (sandbox)";
    if (card.name.trim().length < 2) invalid.name = "Enter the name on the card";
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(card.expiry)) {
      invalid.expiry = "Expiry must be MM/YY";
    } else {
      // client-side parity with the server's expired-card check (A4-9)
      const [expMonth, expYear] = card.expiry.split("/").map(Number);
      const now = new Date();
      const expired =
        2000 + expYear < now.getFullYear() ||
        (2000 + expYear === now.getFullYear() && expMonth < now.getMonth() + 1);
      if (expired) invalid.expiry = "This card has expired";
    }
    if (!/^\d{3,4}$/.test(card.cvc)) invalid.cvc = "CVC must be 3 to 4 digits";
    if (!agree) invalid.agree = "Please accept the cancellation policy to continue";
    const problems = Object.keys(invalid).length;
    if (problems > 0) {
      setFieldErrors(invalid);
      setError(problems > 1 ? `${Object.values(invalid)[0]} (${problems} fields need attention)` : Object.values(invalid)[0]);
      return;
    }
    setFieldErrors({});

    setStep("processing");
    // The booking POST is idempotent per idempotencyKey (replays return the same
    // booking, see src/app/api/bookings/route.ts), so aborting mid-flight is
    // safe: a server-side completion either replays on retry or never happened.
    const controller = new AbortController();
    abortRef.current = controller;
    settledRef.current = false;
    try {
      const result = await api<BookingDTO>("/api/bookings", {
        method: "POST",
        json: {
          experienceId: exp.id,
          slotId,
          guests,
          card: { number: digits, name: card.name.trim(), expiry: card.expiry, cvc: card.cvc },
          idempotencyKey: idemKey,
        },
        signal: controller.signal,
      });
      settledRef.current = true;
      abortRef.current = null;
      setBooking(result);
      setStep("success");
      refreshUser();
    } catch (e) {
      settledRef.current = true;
      abortRef.current = null;
      if (controller.signal.aborted) return; // cancelPayment already restored the step
      setStep("payment");
      setError(e instanceof Error ? e.message : "Payment failed, please try again");
    }
  };

  // [B-8] checkout stale-availability re-validation: the slot list is fetched
  // once at modal mount, so a slot can sell out while the guest is still on the
  // details step (or while another device books the last seats). The booking
  // POST re-validates authoritatively inside its transaction, but that only
  // helps AFTER the guest has typed their card. Re-fetch availability at the
  // details→payment transition, converge the UI with the fresh data, and only
  // then continue. If the re-check itself fails (network blip) we still
  // continue: the server-side transaction guard is the authoritative backstop
  // and its 409 path already walks the guest back with a clear message.
  const goToPayment = async () => {
    if (!exp || !slotId || revalidating) return;
    setRevalidating(true);
    try {
      const fresh = await get<SlotDTO[]>(`/api/experiences/${expId}/availability`);
      setSlots(fresh);
      const freshSlot = fresh.find((s) => s.id === slotId);
      // [R60-D] the picked slot vanished OR can no longer seat even the
      // listing's minimum party: the old code let the shrunk-below-minimum
      // case fall through to a SILENT no-op (Continue pressed, nothing
      // happened, nothing said). Auto-adopt the first slot that seats the
      // whole current party, else the first that seats the minimum party, and
      // surface the swap with the [R23-W3] slotSwapped banner. If neither
      // exists, slotId lands on null and the no-satisfiable-slot empty state
      // + disabled Continue below carry it.
      if (!freshSlot || freshSlot.spotsLeft < minGuests) {
        const fallback =
          fresh.find((s) => s.spotsLeft >= Math.max(guests, minGuests)) ??
          fresh.find((s) => s.spotsLeft >= minGuests);
        setSlotId(fallback?.id ?? null);
        if (fallback) setSlotSwapped(true);
        return; // stay on details — the guest confirms the new time before paying
      }
      if (freshSlot.spotsLeft < guests) {
        // too few seats for the current party: stay on details — the [R25]
        // clamp effect reacts to the fresh slot data and the partyAdjusted
        // banner tells the guest what happened
        return;
      }
      setStep("payment");
    } catch {
      // fail-open to the authoritative server guard (see the comment above)
      setStep("payment");
    } finally {
      setRevalidating(false);
    }
  };

  // explicit escape hatch from the processing spinner: abort the in-flight
  // booking POST and restore the payment step. [R62-A/3] the old toast claimed
  // "Nothing was charged", which can be false — the abort only stops waiting on
  // the response, and the server may already have committed (the POST is
  // idempotent, so a replay returns the same booking). Honest copy instead.
  const cancelPayment = () => {
    const controller = abortRef.current;
    if (!controller || settledRef.current) return; // request already settled
    controller.abort();
    abortRef.current = null;
    setStep("payment");
    toast("Checkout canceled. If your payment still went through, you'll find the booking under Trips.");
  };

  // [R60-D] the empty-state CTA made real: "Close & message the host" used
  // to ONLY close the modal — it neither scrolled to the host card nor
  // opened messaging. It now starts (or reuses — POST /api/conversations is
  // find-or-create + deduped server-side) the real conversation with this
  // listing's host, closes checkout, and navigates to the thread: the exact
  // ExperienceView.messageHost flow (requireAuth gate with post-login
  // replay → POST → navigate) plus TripsView/HostDashboard's busy-state and
  // toast-error pattern. 429 (rate limit) / validation failures come back as
  // envelope errors → api() throws → the toast carries the server message.
  const messageHost = async () => {
    if (!exp || msgBusy) return;
    if (!requireAuth("Sign in to message the host", () => { void messageHost(); })) return;
    setMsgBusy(true);
    try {
      const { conversationId } = await post<{ conversationId: string }>("/api/conversations", {
        partnerId: exp.hostId,
        experienceId: exp.id,
        firstMessage: "Hi! I'd like to ask about alternate times.",
      });
      close();
      navigate({ name: "messages", id: conversationId });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not start chat");
    } finally {
      setMsgBusy(false);
    }
  };

  // [R45-A2] move focus with each checkout step transition (the AuthModal
  // switchMode pattern): the focused Continue/Pay button unmounts at every
  // step change, which used to drop keyboard/SR focus to <body>
  useEffect(() => {
    if (step === "payment") {
      requestAnimationFrame(() => document.getElementById("cc-number")?.focus());
    } else if (step === "success") {
      requestAnimationFrame(() => document.getElementById("booking-code")?.focus());
    }
  }, [step]);

  // [R23] per-field invalid flags from the validate-all pass (G1-10): SR users
  // hear which input is wrong; aria-describedby binds the shared alert
  const fieldInvalid = {
    number: !!fieldErrors.number,
    name: !!fieldErrors.name,
    expiry: !!fieldErrors.expiry,
    cvc: !!fieldErrors.cvc,
  };
  // [R62-A/7] the R23 fieldErrors finally render: each input's describedby is
  // its own inline error id plus the shared payment-error alert (when set) —
  // the same G1-10 wiring the red borders already ride on
  const fieldIds = (key: keyof CardForm) =>
    [fieldErrors[key] ? `cc-${key}-error` : null, error ? "payment-error" : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <>
      {/* header */}
      <div className="sticky top-0 z-10 border-b border-border bg-card/95 px-6 py-4 backdrop-blur">
          {/* [R46-B1] SR step progress: this live line doubles as the dialog's
              accessible description (aria-describedby above points at its id)
              so screen readers announce each checkout step; the R45
              focus-follows-step manager is untouched */}
          <span id="booking-step-desc" className="sr-only" aria-live="polite">
            {step === "details" && "Step 1 of 2 · Date & guests"}
            {step === "payment" && "Step 2 of 2 · Payment"}
          </span>
          <div className="flex items-center gap-3">
            {step === "payment" && (
              <button
                onClick={() => setStep("details")}
                className="grid h-11 w-11 place-items-center rounded-full hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                aria-label="Back"
              >
                <ArrowLeft size={16} className="rtl:rotate-180" />
              </button>
            )}
            <h2 className="font-display font-bold">
              {step === "details" && "Date & guests"}
              {step === "payment" && "Payment"}
              {step === "processing" && "Processing…"}
              {step === "success" && (
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 size={18} className="shrink-0 text-success-strong" aria-hidden />
                  You're booked!
                </span>
              )}
            </h2>
          </div>
          {/* [R61/⑦] the ONE shared tokenized Stepper replaces the [R46-B1]
              quiet "Step N of 2" text line (the same component the host wizard
              renders). Keeps that ruling's semantics: no chrome on the
              processing/success screens, and the step labels collapse below
              sm — the h2 beside it says the step name there; the sr-only live
              line above still announces "Step N of 2 · <step>". Display-only
              (no onStepSelect): the Back button owns backward navigation.
              Sits under the title row in BOTH shells (Dialog ≥sm, mobile
              Sheet) — display pills are py-1.5 compact, so the sticky header
              stays short inside the Sheet's 94dvh scroll area. */}
          {(step === "details" || step === "payment") && (
            <Stepper
              steps={CHECKOUT_STEPS}
              currentStep={step === "payment" ? 1 : 0}
              hideLabelsBelowSm
              className="mt-3"
            />
          )}
        </div>

        {/* [R5-C-2] loading skeleton while the checkout payload fetches: the
            modal previously rendered an empty body with just the sticky header */}
        {!exp && !loadError && (
          <div className="px-6 py-5" aria-busy="true" aria-live="polite">
            <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-muted/40 p-3.5">
              <Skeleton className="h-16 w-16 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="h-6 w-16 shrink-0 rounded-full" />
            </div>
            <div className="mt-5">
              <Skeleton className="h-4 w-28" />
              <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-10 rounded-lg" />
                ))}
              </div>
            </div>
            <div className="mt-6 space-y-2.5">
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-11 w-full rounded-full" />
            </div>
          </div>
        )}

        {/* Round-4 [C-F12]: inline load-failure state: Retry re-runs the load,
            Close leaves the modal; only reachable before any data arrived, so
            the processing close-guard is unaffected */}
        {!exp && loadError && (
          <div className="flex flex-col items-center px-6 py-14 text-center" role="alert">
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-destructive/10">
              <XCircle size={24} className="text-destructive-strong" aria-hidden />
            </span>
            <h3 className="mt-4 font-display text-xl font-bold">Couldn&apos;t load checkout</h3>
            <p className="mx-auto mt-1.5 max-w-xs text-sm text-muted-foreground">{loadError}</p>
            <div className="mt-5 flex items-center gap-2">
              <Button
                variant="flame"
                className="rounded-full"
                onClick={() => { setLoadError(null); setAttempt((a) => a + 1); }}
              >
                <RefreshCw size={15} className="me-1.5" /> Retry
              </Button>
              <Button variant="outline" className="rounded-full" onClick={close}>
                Close
              </Button>
            </div>
          </div>
        )}

        {exp && (
          <div className="px-6 py-5">
            {/* experience summary: visible on the checkout steps; the success
                step ([P1-a/R44]) carries the booked facts itself, so the card
                is not rendered there to avoid duplicating the confirmation */}
            {step !== "success" && (
              <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-muted/40 p-3.5">
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl">
                  <VybeImage
                    src={exp.images[0] || "/img/hero-fallback.jpg"}
                    alt={exp.title}
                    sizes="64px"
                  />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-bold">{exp.title}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <MapPin size={11} /> {exp.city} · <CalendarDays size={11} /> {formatDuration(exp.durationMins)}
                  </p>
                  {exp.host && (
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Avatar name={exp.host.name} color={exp.host.avatarColor} size={16} /> Hosted by {exp.host.name}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* [R45-A1] order recap on the payment step: the guest previously
                typed card details with no visible proof of what they were paying
                for (date/time/guests all lived on the unmounted details step) */}
            {step === "payment" && selectedSlot && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-muted/60 px-3.5 py-2.5 text-xs">
                <span className="min-w-0 truncate font-semibold text-foreground">
                  {/* formatDateLong carries the time (weekday, date + hh:mm) */}
                  {formatDateLong(selectedSlot.startAt)} · {guests} {guests === 1 ? "guest" : "guests"}
                </span>
                <span className="shrink-0 font-display text-sm font-bold">
                  {formatMoney(total)}
                  <span className="ms-1.5 font-sans text-[11px] font-normal text-muted-foreground">{formatUsd(total)}</span>
                </span>
              </div>
            )}

            {/* ---------- STEP: details ---------- */}
            {step === "details" && (
              <div className="mt-5 space-y-5">
                {/* [R61/⑤] the slot-picker chips + guests stepper = the shared
                    BookingWidget (the same component the listing aside renders;
                    chipDialect="range" keeps this surface's [R46-B2] start–end
                    chip grammar). Checkout's own chrome stays HERE around it:
                    the slotSwapped / partyAdjusted / unsatisfiable-slot banners
                    (slotsHeading), the empty-state box with its message-host
                    CTA and no-fit alert (slotsEmpty), the price breakdown, the
                    policy link, and the Continue CTA below. The [R60-D] capacity
                    math (unsatisfiable derivations, party clamp, stepper
                    whole-disable) lives in the widget and its exported helpers. */}
                <BookingWidget
                  order="slots-first"
                  slots={slots}
                  selectedSlotId={slotId}
                  onSelectSlot={(s) => setSlotId(s.id)}
                  guests={guests}
                  onGuestsChange={setGuests}
                  minGuests={exp.minGuests}
                  maxGuests={exp.maxGuests}
                  spotsLeft={selectedSlot ? selectedSlot.spotsLeft : null}
                  chipDialect="range"
                  durationMins={exp.durationMins}
                  stepperDisabled={slotUnsatisfiable}
                  emptyWhenUnsatisfiable
                  stepperDisabledClassName="disabled:cursor-not-allowed disabled:opacity-40"
                  guestsHeading={
                    <Label className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                      <Users size={12} className="me-1 inline" /> Guests
                    </Label>
                  }
                  slotsHeading={
                    <>
                      <Label className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Date & time</Label>
                      {/* [R23-W3] the preset slot was re-adopted: say it out loud */}
                      {slotSwapped && (
                        <p role="status" className="mt-2 rounded-lg bg-warning/10 px-3 py-2 text-xs font-semibold text-warning-strong">
                          That time just sold out — we picked the next one below. Double-check before paying.
                        </p>
                      )}
                      {/* [R25] the swap (or a concurrent booking) left fewer spots than
                          the party size carried in from the listing page: we clamped
                          the party to what the slot can seat — say it out loud too. */}
                      {partyAdjusted && selectedSlot && (
                        <p role="status" className="mt-2 rounded-lg bg-warning/10 px-3 py-2 text-xs font-semibold text-warning-strong">
                          Only {selectedSlot.spotsLeft} {selectedSlot.spotsLeft === 1 ? "spot" : "spots"} left at that time — party set to {guests}.
                        </p>
                      )}
                      {/* [R60-D] the (usually auto-adopted) selected slot cannot seat
                          the listing's minimum party — the exact case the old party
                          clamp papered over. role="alert" (not the softer
                          role="status" notices above) because this blocks the money
                          path; Continue below still works and auto-escapes to the
                          first satisfiable slot via goToPayment. */}
                      {slotUnsatisfiable && !noSatisfiableSlot && (
                        <p id="slot-no-fit" role="alert" className="mt-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive-strong">
                          This time can&apos;t fit your party (min {minGuests} {minGuests === 1 ? "guest" : "guests"}) — pick another time.
                        </p>
                      )}
                    </>
                  }
                  slotsEmpty={
                    // [R25] no longer a dead-end: the disabled CTA left the guest
                    // trapped. They are on the listing page underneath this modal,
                    // where the "Message the host to request one" affordance
                    // lives — the button hands them back to it explicitly.
                    // [R60-D] two fixes: (1) the box ALSO covers "slots exist but
                    // none can seat the minimum party" (empty-state message +
                    // Continue disabled below); (2) the CTA was mislabeled — it
                    // only closed the modal. It now really starts the host
                    // conversation and navigates to it (messageHost above) with
                    // an honest label and busy state.
                    <div className="mt-2 rounded-xl border border-dashed border-border p-3 text-sm text-muted-foreground">
                      {slots.length === 0 ? (
                        <p>No dates available.</p>
                      ) : (
                        <p id="no-fit-warning" role="alert">
                          No available time can seat {minGuests} {minGuests === 1 ? "guest" : "guests"} right now.
                        </p>
                      )}
                      <Button
                        variant="outline"
                        className="mt-2 h-10 w-full rounded-full"
                        onClick={() => void messageHost()}
                        disabled={msgBusy}
                        aria-busy={msgBusy}
                      >
                        {msgBusy ? "Starting chat…" : "Message the host instead"}
                      </Button>
                    </div>
                  }
                />

                <div className="space-y-1.5 rounded-2xl bg-muted/60 p-4 text-sm">
                  <div className="flex justify-between"><span className="text-muted-foreground">{formatMoney(exp.price)} × {guests}</span><span>{formatMoney(subtotal)}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">Service fee ({serviceFeePct}%)</span><span>{formatMoney(serviceFee)}</span></div>
                  <div className="flex justify-between border-t border-border pt-2 font-display text-base font-bold"><span>Total</span><span>{formatMoney(total)}</span></div>
                  {/* [R23] display currency is SAR at the official 3.75 peg; the
                      charge itself is always in USD — show the actual figure.
                      [N3/R52] peg rides the SAR_PER_USD constant (bits.tsx) —
                      toFixed(2) keeps the "3.75" copy verbatim */}
                  <p className="text-xs text-muted-foreground">
                    Charged in USD · {formatUsd(total)} (SAR shown at the official {SAR_PER_USD.toFixed(2)} peg)
                  </p>
                </div>

                {/* [R45-A4] progressive disclosure: the headline stays; the full
                    refund math moves behind the existing policy dialog link —
                    it previously dumped the whole PARTIAL clause inline AND kept
                    the dialog unreachable from this step */}
                <div className="flex items-start gap-2 rounded-xl border border-dashed border-primary/40 bg-accent/40 p-3 text-xs">
                  <ShieldCheck size={16} className="mt-0.5 shrink-0 text-primary" />
                  <p className="text-muted-foreground">
                    Free cancellation up to 24h before start · safe payments via VYBE Pay ·{" "}
                    <button
                      type="button"
                      onClick={() => setPolicyOpen(true)}
                      className="font-semibold text-foreground underline hover:text-link"
                    >
                      cancellation policy
                    </button>
                  </p>
                </div>

                {/* [R60-D] no listed time can seat the minimum party: the CTA
                    gets disabled + aria-disabled + its reason (the
                    #no-fit-warning alert above, wired via aria-describedby) —
                    never a silently dead Continue. With an unsatisfiable
                    SELECTION but satisfiable alternatives, the button stays
                    enabled: goToPayment auto-adopts the first satisfiable slot
                    and the slotSwapped banner says so. */}
                <Button
                  onClick={() => void goToPayment()}
                  disabled={!slotId || revalidating || noSatisfiableSlot}
                  aria-disabled={!slotId || revalidating || noSatisfiableSlot}
                  aria-describedby={noSatisfiableSlot ? "no-fit-warning" : undefined}
                  aria-busy={revalidating}
                  variant="flame"
                  className="h-12 w-full rounded-full"
                >
                  {revalidating ? (
                    "Checking availability…"
                  ) : (
                    <>Continue to payment · {formatMoney(total)}</>
                  )}
                </Button>
              </div>
            )}

            {/* ---------- STEP: payment ---------- */}
            {step === "payment" && (
              <form
                className="mt-5 space-y-4"
                onSubmit={(e) => { e.preventDefault(); submitBooking(); }}
              >
                <div className="flex items-center gap-2 rounded-xl bg-muted/60 px-3.5 py-2.5 text-xs font-semibold text-muted-foreground">
                  <Lock size={14} className="text-success-strong" />
                  {/* [R45-A8] the sandbox clause is dev-only copy — a production
                      build must not tell paying guests nothing will charge */}
                  Secured by VYBE Pay{process.env.NODE_ENV !== "production" && " · sandbox mode, no real charge"}
                  {process.env.NODE_ENV !== "production" && (
                    <button
                      type="button"
                      onClick={() => setCard({ number: "4242 4242 4242 4242", name: user?.name || "Test User", expiry: "12/29", cvc: "424" })}
                      className="ms-auto rounded-full bg-volt px-2.5 py-1 font-bold text-volt-ink transition hover:brightness-95"
                    >
                      Autofill test card
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cc-number">Card number</Label>
                  <div className="relative">
                    <CreditCard size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="cc-number"
                      inputMode="numeric"
                      value={card.number}
                      onChange={(e) => { setCard({ ...card, number: formatCardNumber(e.target.value) }); setFieldErrors({}); }}
                      placeholder="Card number"
                      className="h-12 rounded-xl ps-10 font-mono tracking-wider"
                      autoComplete="cc-number"
                      aria-invalid={fieldInvalid.number}
                      aria-describedby={fieldIds("number")}
                    />
                  </div>
                  {/* [R62-A/7] the per-field error renders under its input */}
                  {fieldErrors.number && (
                    <p id="cc-number-error" className="text-xs font-medium text-destructive-strong">{fieldErrors.number}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cc-name">Name on card</Label>
                  <Input
                    id="cc-name"
                    value={card.name}
                    onChange={(e) => { setCard({ ...card, name: e.target.value }); setFieldErrors({}); }}
                    placeholder="Name on card"
                    className="h-12 rounded-xl"
                    autoComplete="cc-name"
                    aria-invalid={fieldInvalid.name}
                    aria-describedby={fieldIds("name")}
                  />
                  {fieldErrors.name && (
                    <p id="cc-name-error" className="text-xs font-medium text-destructive-strong">{fieldErrors.name}</p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="cc-exp">Expiry</Label>
                    <Input
                      id="cc-exp"
                      inputMode="numeric"
                      value={card.expiry}
                      onChange={(e) => { setCard({ ...card, expiry: formatExpiry(e.target.value) }); setFieldErrors({}); }}
                      placeholder="MM/YY"
                      className="h-12 rounded-xl font-mono"
                      autoComplete="cc-exp"
                      aria-invalid={fieldInvalid.expiry}
                      aria-describedby={fieldIds("expiry")}
                    />
                    {fieldErrors.expiry && (
                      <p id="cc-exp-error" className="text-xs font-medium text-destructive-strong">{fieldErrors.expiry}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cc-cvc">CVC</Label>
                    <Input
                      id="cc-cvc"
                      inputMode="numeric"
                      value={card.cvc}
                      onChange={(e) => { setCard({ ...card, cvc: e.target.value.replace(/\D/g, "").slice(0, 4) }); setFieldErrors({}); }}
                      placeholder="•••"
                      className="h-12 rounded-xl font-mono"
                      autoComplete="cc-csc"
                      aria-invalid={fieldInvalid.cvc}
                      aria-describedby={fieldIds("cvc")}
                    />
                    {fieldErrors.cvc && (
                      <p id="cc-cvc-error" className="text-xs font-medium text-destructive-strong">{fieldErrors.cvc}</p>
                    )}
                  </div>
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                  <Checkbox
                    checked={agree}
                    onCheckedChange={(v) => { setAgree(v === true); setFieldErrors({}); }}
                    className="mt-0.5"
                    aria-label="Accept cancellation policy and house rules"
                    aria-invalid={!!fieldErrors.agree}
                    aria-describedby={fieldErrors.agree ? "cc-agree-error" : undefined}
                  />
                  <span className="text-muted-foreground">
                    I accept the{" "}
                    <button
                      type="button"
                      onClick={() => setPolicyOpen(true)}
                      className="font-semibold text-foreground underline hover:text-link"
                    >
                      cancellation policy
                    </button>{" "}
                    and house rules.
                  </span>
                </label>
                {/* [R62-A/7] the agree field's error rides under the checkbox
                    row (the same under-its-control pattern as the card fields) */}
                {fieldErrors.agree && (
                  <p id="cc-agree-error" className="-mt-2 text-xs font-medium text-destructive-strong">{fieldErrors.agree}</p>
                )}

                {error && (
                  <p id="payment-error" className="rounded-xl bg-destructive/10 px-3.5 py-2.5 text-sm font-medium text-destructive-strong" role="alert">{error}</p>
                )}

                <Button type="submit" variant="flame" className="h-12 w-full rounded-full">
                  <Lock size={15} className="me-2" /> Pay {formatMoney(total)}
                </Button>
              </form>
            )}

            {/* ---------- STEP: processing ---------- */}
            {step === "processing" && (
              <div className="flex flex-col items-center py-14" role="status" aria-busy="true">
                <div className="relative">
                  <div className="h-16 w-16 animate-spin rounded-full border-4 border-muted border-t-primary" />
                  <CreditCard size={24} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-primary" />
                </div>
                <p className="mt-6 font-display font-bold">Securing your spots…</p>
                {/* explicit escape hatch: the user is never locked behind the spinner
                    for the full 15s timeout; aborts the in-flight booking POST */}
                <Button
                  type="button"
                  variant="ghost"
                  className="mt-6 h-11 rounded-full px-4 text-muted-foreground"
                  onClick={cancelPayment}
                >
                  Cancel payment
                </Button>
              </div>
            )}

            {/* ---------- STEP: success ---------- */}
            {step === "success" && booking && (
              <div className="pb-2">
                {/* [P1-a/R44] success diet — the confirmed-booking essentials
                    only: celebration header, the booked facts, the reference,
                    what was paid, ONE primary CTA, and at most two quiet
                    links. Everything cut here (icon action row, second CTA
                    button, receipt disclosure, refund restatement, community
                    cross-sell) stays reachable from Trips and Messages — this
                    screen's only job is to close the loop. */}
                <div className="flex flex-col items-center pt-2 text-center">
                  <span className="grid h-20 w-20 place-items-center rounded-full bg-volt">
                    <PartyPopper size={34} className="text-volt-ink" aria-hidden />
                  </span>
                  <h3 className="mt-4 font-display text-2xl font-bold">Booking confirmed!</h3>
                  {/* experience + the facts that matter at confirmation — 2 lines */}
                  <p className="mt-3 max-w-xs text-sm text-muted-foreground">
                    <span className="font-semibold text-foreground">{booking.experience.title}</span>
                    <br />
                    {booking.slot?.startAt ? formatDateLong(booking.slot.startAt) : "your booked date"}
                    {" · "}
                    {booking.guests} {booking.guests === 1 ? "guest" : "guests"}
                  </p>
                  {/* booking reference — still copyable, and still the
                      #booking-code focus target the step manager (R45-A2)
                      lands keyboard/SR focus on after payment */}
                  <button
                    id="booking-code"
                    onClick={async () => {
                      // Round-4 [C-F6]: clipboard writes can fail or be absent: verify before toasting
                      try {
                        if (!navigator.clipboard) throw new Error("Clipboard unavailable");
                        await navigator.clipboard.writeText(booking.code);
                        toast.success("Booking code copied");
                      } catch {
                        toast.error("Couldn't copy the booking code");
                      }
                    }}
                    className="mt-5 flex items-center gap-2 rounded-xl border-2 border-dashed border-primary/50 bg-accent/40 px-5 py-3 font-display text-xl font-bold tracking-wider transition hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <Ticket size={18} className="text-primary" /> {booking.code} <Copy size={14} className="text-muted-foreground" />
                  </button>
                  {/* total paid — the SAR display figure, same money formatter as checkout */}
                  <p className="mt-4 text-sm text-muted-foreground">
                    Total paid · <span className="font-display text-base font-bold text-foreground">{formatMoney(booking.totalAmount)}</span>
                  </p>
                </div>

                {/* ONE primary CTA — the existing one, full-width like every
                    other money-path CTA in this modal */}
                <Button
                  variant="flame"
                  className="mt-6 h-12 w-full rounded-full"
                  onClick={() => { close(); navigate({ name: "trips" }); }}
                >
                  <CheckCircle2 size={15} className="me-1.5" /> View my trips
                </Button>

                {/* at most two quiet secondary links: the existing .ics export
                    (R30-13 handler kept as-is) and a hand back to discover */}
                <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm">
                  {booking.slot?.startAt && (
                    <a
                      href={buildIcsHref(booking, exp)}
                      download={`${booking.code}.ics`}
                      className="font-semibold text-foreground underline hover:text-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      Add to calendar
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => { close(); navigate({ name: "discover" }); }}
                    className="font-semibold text-foreground underline hover:text-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    Book another
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      {/* cancellation policy detail (D-25) */}
      <Dialog open={policyOpen} onOpenChange={setPolicyOpen}>
        <DialogContent
          // [R50, R48-c propagation] same restore as the checkout root: the
          // inline policy link that opened this dialog gets focus back
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = policyOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
          className="rounded-3xl sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle className="font-display">Cancellation policy</DialogTitle>
            <DialogDescription>
              Refunds depend on how long before the experience starts you cancel.
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-2.5 text-sm">
            <li className="flex items-start gap-2.5 rounded-xl bg-success/10 p-3 text-success-strong">
              <ShieldCheck size={16} className="mt-0.5 shrink-0" />
              <span><strong>24h+ before start:</strong> {REFUND_POLICIES.FULL}</span>
            </li>
            <li className="flex items-start gap-2.5 rounded-xl bg-warning/10 p-3 text-warning-strong">
              <CalendarDays size={16} className="mt-0.5 shrink-0" />
              <span><strong>Within 24h of start:</strong> {REFUND_POLICIES.PARTIAL}</span>
            </li>
            <li className="flex items-start gap-2.5 rounded-xl bg-destructive/10 p-3 text-destructive-strong">
              <XCircle size={16} className="mt-0.5 shrink-0" />
              <span><strong>After it starts:</strong> {REFUND_POLICIES.NONE}</span>
            </li>
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ---------- [R30-13] .ics calendar export ----------
// RFC 5545: all lines CRLF, datetimes as UTC basic format (YYYYMMDDTHHMMSSZ).
// Every value that goes into the file comes from the CONFIRMED booking (code,
// slot, experience snapshot) — nothing is simulated.
function icsStamp(d: Date): string {
  return (
    d.getUTCFullYear() +
    String(d.getUTCMonth() + 1).padStart(2, "0") +
    String(d.getUTCDate()).padStart(2, "0") +
    "T" +
    String(d.getUTCHours()).padStart(2, "0") +
    String(d.getUTCMinutes()).padStart(2, "0") +
    String(d.getUTCSeconds()).padStart(2, "0") +
    "Z"
  );
}

// fold + escape per RFC 5545 §3.1 (line length ≤75 octets); keep it simple and
// lossless for the fields we emit (text may contain commas/semicolons/quotes)
function icsEscape(s: string): string {
  return s.replace(/([,;\\])/g, "\\$1").replace(/\r?\n/g, "\\n");
}

// fold + escape per RFC 5545 §3.1; line length is measured in OCTETS (bytes),
// not UTF-16 units — Arabic titles/meeting points (this market) and emoji
// would otherwise overflow the 75-octet limit or split surrogate pairs.
// ASCII path degenerates to the simple 75/74 split.
function icsFold(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const out: string[] = [];
  let chunk = "";
  let chunkBytes = 0;
  // first segment: up to 75 octets; continuations: leading space + up to 74
  const limits = [75, 74];
  let limitIdx = 0;
  for (const ch of line) {
    // iterate by code point (for..of yields full characters incl. surrogate pairs)
    const b = encoder.encode(ch).length;
    const limit = limits[Math.min(limitIdx, limits.length - 1)];
    if (chunkBytes + b > limit) {
      out.push(chunk);
      chunk = " ";
      chunkBytes = 1;
      limitIdx = 1; // after the first break, every continuation is 74
    }
    chunk += ch;
    chunkBytes += b;
  }
  if (chunk.length > 0) out.push(chunk);
  return out.join("\r\n");
}

function buildIcsHref(booking: BookingDTO, exp: ExperienceDTO): string {
  const start = new Date(booking.slot?.startAt ?? Date.now());
  const end = new Date(start.getTime() + (exp.durationMins || 60) * 60_000);
  const location = exp.meetingPoint || `${exp.city}, ${exp.country}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//VYBE//Experiences//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${booking.code}@vybe`,
    `DTSTAMP:${icsStamp(new Date())}`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:${icsEscape(booking.experience.title)}`,
    `LOCATION:${icsEscape(location)}`,
    `DESCRIPTION:${icsEscape(`VYBE booking ${booking.code} for ${booking.guests} guest(s). Show this code to your host.`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const ics = lines.map(icsFold).join("\r\n") + "\r\n";
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
}
