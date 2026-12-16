"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Ticket, XCircle, Star, MessageSquare, CalendarDays, Users, Check, LifeBuoy, MoreVertical, ReceiptText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { useVybe } from "@/lib/store";
import { patch, post, get } from "@/lib/api";
// [R62-A/5] the shared party-ceiling helper (BookingWidget.tsx) — the create
// path's [R60-D] fix; the amend stepper below reuses it instead of re-deriving
// the min-floor bug locally
import { partyCeiling } from "../BookingWidget";
import type { BookingDTO, ExperienceDTO } from "@/lib/types";
import { cn } from "@/lib/utils";
import { refundFor, SERVICE_FEE_RATE } from "@/lib/constants";
import { useHelpDialog } from "../HelpDialog";
import {
  formatDateLong,
  SignInPrompt,
  PageHeader,
  EmptyState,
  MediaFrame,
  formatMoney,
  formatUsd,
  StatusBadge,
  adjacentRadioIndex,
  SAR_PER_USD, // [N1/R51] the receipt/amend peg copy rides the constant (bits.tsx)
} from "../bits";

// slot start date (slot can be null on legacy data: fall back to createdAt)
function slotStartOf(b: BookingDTO): Date {
  return b.slot?.startAt ? new Date(b.slot.startAt) : new Date(b.createdAt);
}

// slot end, approximated from the experience duration (slots carry no endAt)
function slotEndOf(b: BookingDTO): Date {
  return new Date(slotStartOf(b).getTime() + (b.experience.durationMins || 0) * 60_000);
}

// [D-x] a CONFIRMED booking whose slot already ended matched no tab (upcoming
// requires a future slot, completed requires status COMPLETED) and vanished
// from every list. The past/completed tab now owns these rows; the row badge
// still shows CONFIRMED with a subtle "Ended" hint.
function bookingEnded(b: BookingDTO): boolean {
  return b.status === "CONFIRMED" && !!b.slot?.startAt && slotEndOf(b).getTime() <= Date.now();
}

// [W3/R51, R48-c pattern] iso layout-effect alias shared by TripsView and the
// dialog components below (BookingModal hoists the same alias): it runs before
// Radix's passive mount-focus steals activeElement, and the window guard keeps
// SSR clean (useLayoutEffect warns when server-rendered).
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function TripsView() {
  // per-field selectors (Navbar convention): badge polls and unrelated writes
  // must not re-render this page; each slice is a stable reference
  const user = useVybe((s) => s.user);
  const navigate = useVybe((s) => s.navigate);
  const refreshUser = useVybe((s) => s.refreshUser);
  const pendingReviewBookingId = useVybe((s) => s.pendingReviewBookingId);
  const setPendingReviewBookingId = useVybe((s) => s.setPendingReviewBookingId);
  // [QA2-3] /trips?reminder=<id> deep-link consumer (mirror of the review pin)
  const pendingReminderBookingId = useVybe((s) => s.pendingReminderBookingId);
  const setPendingReminderBookingId = useVybe((s) => s.setPendingReminderBookingId);
  // [B-13/R42] per-row support entry: hands the row's own booking code to the
  // help dialog (the tier-a prefill — no lookup fetch needed)
  const showHelp = useHelpDialog((s) => s.show);
  const [bookings, setBookings] = useState<BookingDTO[] | null>(null);
  // [B-15/R51] server keyset cursor for older pages (null = exhausted) —
  // replaces the E-F1 truncation flag: the quiet "Load older trips" button
  // below echoes this back as ?cursor=
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState<"upcoming" | "completed" | "cancelled">("upcoming");
  const [cancelTarget, setCancelTarget] = useState<BookingDTO | null>(null);
  const [amendTarget, setAmendTarget] = useState<BookingDTO | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [reviewTarget, setReviewTarget] = useState<BookingDTO | null>(null);
  const [busy, setBusy] = useState(false);
  // [R50 #2 — R47 W2] post-hoc receipt target (cancelled rows only — the
  // kebab's "View receipt" item below hands the whole row in; the dialog
  // renders every fact the R47 diet pulled off guest surfaces)
  const [receiptTarget, setReceiptTarget] = useState<BookingDTO | null>(null);

  // [R50, R48-c propagation] the receipt dialog is state-controlled and
  // renders no DialogTrigger, so Radix's default close-focus path is a no-op
  // and Escape/X would strand keyboard users on <body>. The opener is the
  // clicked menu item — dead on close (Radix focuses menu items on hover and
  // unmounts the menu before any dialog effect runs), so the reviewer's W2
  // fix: the row's own kebab trigger stays mounted — capture THAT (the menu
  // item hands the row's kebab in via data-kebab-for). A detached/missing
  // kebab still no-ops (the accepted R48 W2 behavior class). preventScroll
  // keeps the restore from fighting dialog-close scroll.
  const receiptOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!receiptTarget) return;
    receiptOpenerRef.current =
      document.querySelector(`[data-kebab-for="${receiptTarget.id}"]`) instanceof HTMLElement
        ? (document.querySelector(`[data-kebab-for="${receiptTarget.id}"]`) as HTMLElement)
        : null;
  }, [receiptTarget]);

  // [W3/R51] R48-c focus-restore for the cancel-booking confirm: same opener
  // class as the receipt dialog above — the kebab's "Cancel booking" menu
  // item unmounts with its menu, so the restore target is the row's
  // still-mounted kebab trigger (data-kebab-for). Missing/detached kebab →
  // the restore no-ops (accepted R48 W2 behavior class).
  const cancelOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!cancelTarget) return;
    const el = document.querySelector(`[data-kebab-for="${cancelTarget.id}"]`);
    cancelOpenerRef.current = el instanceof HTMLElement ? el : null;
  }, [cancelTarget]);

  // open (or reuse) the conversation with this booking's host, then jump to it
  const messageHost = async (b: BookingDTO) => {
    try {
      const res = await post<{ conversationId: string }>("/api/conversations", {
        partnerId: b.host.id,
        experienceId: b.experience.id,
        // [R30-5, restored in R47-review] default firstMessage so the host gets
        // a MESSAGE notification immediately — an empty conversation created
        // no signal for them until the guest typed in MessagesView
        firstMessage: `Hi! I just booked "${b.experience.title}" — looking forward to it. My booking code is ${b.code}.`,
      });
      navigate({ name: "messages", id: res.conversationId });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not open chat");
      navigate({ name: "messages" });
    }
  };

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      // [E-F1 → B-15/R51] read the /api/bookings envelope root directly:
      // api() only returns `data`, but `hasMore`/`nextCursor` travel beside it
      // (page 1 is capped at 100 rows; the cursor reaches the rest)
      const res = await fetch("/api/bookings", {
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      const payload = (await res.json()) as {
        ok: boolean;
        data?: BookingDTO[];
        hasMore?: boolean;
        nextCursor?: string | null;
        error?: string;
      } | null;
      // mirror the centralized session-recovery contract (J1-3) that api() provides
      if (res.status === 401) useVybe.getState().handleUnauthorized();
      else if (res.status === 403 && /suspended/i.test(payload?.error ?? "")) {
        useVybe.getState().handleForbidden();
      }
      if (!res.ok || !payload?.ok) throw new Error(payload?.error || `Server error (${res.status})`);
      setBookings(payload.data ?? []);
      setNextCursor(payload.nextCursor ?? null);
    } catch {
      setLoadError(true);
      setBookings([]); // render the retry state, not skeletons (A4-5)
    }
  }, []);

  // [R62-A/1] WishlistView's gate (WishlistView.tsx:73-76): skip the load
  // while signed out — the old ungated `load()` fired on a direct #/trips
  // visit, the /api/bookings 401 tripped handleUnauthorized(), and the
  // AuthModal stacked ON TOP of this view's own SignInPrompt (two auth
  // surfaces). One gate fixes both: signed-out → SignInPrompt alone, and
  // the user flip re-runs the effect so the list actually loads after sign-in.
  useEffect(() => {
    if (!user) return;
    void load();
  }, [user, load]);

  // [B-15/R51] keyset append: fetch the next page with the cursor the server
  // handed back and append — the tab filters slice the combined list, so one
  // append loads every status at once (no per-tab cursor state; the filtering
  // semantics stay exactly as they were). Refetch paths (cancel/amend/review
  // close) still reset to page 1 via load(), matching the pre-pagination reload.
  const loadOlder = async () => {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await fetch(`/api/bookings?cursor=${encodeURIComponent(nextCursor)}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      const payload = (await res.json()) as {
        ok: boolean;
        data?: BookingDTO[];
        nextCursor?: string | null;
        error?: string;
      } | null;
      // mirror the load() session-recovery contract (J1-3)
      if (res.status === 401) useVybe.getState().handleUnauthorized();
      else if (res.status === 403 && /suspended/i.test(payload?.error ?? "")) {
        useVybe.getState().handleForbidden();
      }
      if (!res.ok || !payload?.ok) throw new Error(payload?.error || `Server error (${res.status})`);
      setBookings((prev) => {
        const merged = prev ?? [];
        const seen = new Set(merged.map((b) => b.id));
        // keyset pages never overlap by construction; the dedupe is belt-and-braces
        return [...merged, ...(payload.data ?? []).filter((b) => !seen.has(b.id))];
      });
      setNextCursor(payload.nextCursor ?? null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load older trips");
    } finally {
      setLoadingOlder(false);
    }
  };

  // upcoming = confirmed AND the slot is still in the future (D-18)
  // null slot → treat as upcoming so real bookings are never hidden
  // (slots that already ended fall through to the completed tab, see bookingEnded)
  const isUpcoming = useCallback(
    (b: BookingDTO) =>
      b.status === "CONFIRMED" &&
      (!b.slot?.startAt || slotStartOf(b).getTime() > Date.now()),
    []
  );

  // deep-link (notification “/trips?review=<id>”) → auto-open the review composer once (D-19/C-21)
  useEffect(() => {
    if (!bookings || !pendingReviewBookingId) return;
    // [R30-7] mirror the row's eligibility: COMPLETED, or CONFIRMED with the
    // slot already ended (auto-complete job backlog window)
    const target = bookings.find(
      (b) => b.id === pendingReviewBookingId && (b.status === "COMPLETED" || bookingEnded(b)) && !b.review
    );
    if (target) {
      setTab("completed");
      setReviewTarget(target);
    }
    setPendingReviewBookingId(null);
  }, [bookings, pendingReviewBookingId, setPendingReviewBookingId]);

  // [QA2-3] deep-link (notification “/trips?reminder=<id>”) → pin the booking
  // once: switch to whichever tab owns it today and ring the row for a few
  // seconds. No eligibility gate: a reminder row whose booking was cancelled
  // after the reminder fired must still land on Trips (its cancelled tab),
  // never dead-end.
  useEffect(() => {
    if (!bookings || !pendingReminderBookingId) return;
    const target = bookings.find((b) => b.id === pendingReminderBookingId);
    if (target) {
      const owner = isUpcoming(target)
        ? "upcoming"
        : target.status === "COMPLETED" || bookingEnded(target)
          ? "completed"
          : "cancelled";
      setTab(owner);
      setHighlightId(target.id);
    }
    setPendingReminderBookingId(null);
  }, [bookings, pendingReminderBookingId, setPendingReminderBookingId, isUpcoming]);

  // the reminder ring is a transient pin, not a persistent state: fade it out
  useEffect(() => {
    if (!highlightId) return;
    const t = setTimeout(() => setHighlightId(null), 8000);
    return () => clearTimeout(t);
  }, [highlightId]);

  const filtered = useMemo(() => {
    if (!bookings) return [];
    const byStart = (a: BookingDTO, b: BookingDTO) => slotStartOf(a).getTime() - slotStartOf(b).getTime();
    if (tab === "upcoming") return bookings.filter(isUpcoming).sort(byStart);
    // CONFIRMED bookings whose slot already ended count as past (D-x)
    if (tab === "completed") return bookings.filter((b) => b.status === "COMPLETED" || bookingEnded(b)).sort((a, b) => byStart(b, a));
    return bookings.filter((b) => b.status === "CANCELLED");
  }, [bookings, tab, isUpcoming]);

  const counts = useMemo(() => {
    if (!bookings) return { upcoming: 0, completed: 0, cancelled: 0 };
    return {
      upcoming: bookings.filter(isUpcoming).length,
      completed: bookings.filter((b) => b.status === "COMPLETED" || bookingEnded(b)).length,
      cancelled: bookings.filter((b) => b.status === "CANCELLED").length,
    };
  }, [bookings, isUpcoming]);

  const doCancel = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    try {
      await patch(`/api/bookings/${cancelTarget.id}`, { reason: "Cancelled from trips" });
      toast.success("Booking cancelled: refund processing to your card");
      setCancelTarget(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not cancel");
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <SignInPrompt
        title="Your trips, all in one place"
        message="Sign in to see upcoming bookings, tickets, and review your experiences."
        continueAction={() => navigate({ name: "trips" })}
      />
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <PageHeader
        title="My trips"
        actions={
          <Button
            variant="outline" className="rounded-full"
            onClick={() => navigate({ name: "discover" })}
          >
            Book something new
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as "upcoming" | "completed" | "cancelled")} className="mt-5">
        <TabsList className="rounded-full p-1 dark:*:data-[state=active]:border-border dark:*:data-[state=active]:bg-card">
          <TabsTrigger value="upcoming" className="rounded-full min-h-9 px-4 py-2 text-[13px]">Upcoming {counts.upcoming > 0 && `(${counts.upcoming})`}</TabsTrigger>
          <TabsTrigger value="completed" className="rounded-full min-h-9 px-4 py-2 text-[13px]">Completed {counts.completed > 0 && `(${counts.completed})`}</TabsTrigger>
          <TabsTrigger value="cancelled" className="rounded-full min-h-9 px-4 py-2 text-[13px]">Cancelled {counts.cancelled > 0 && `(${counts.cancelled})`}</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="mt-6 space-y-4">
        {!bookings ? (
          <div role="status" aria-busy="true" aria-label="Loading your trips" className="space-y-4">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}
          </div>
        ) : loadError ? (
          // fetch failure: retry block instead of the empty state (A4-5)
          <EmptyState
            icon={Ticket}
            title="Couldn't load your trips"
            body="Check your connection and try again."
            action={
              <Button variant="outline" className="rounded-full" onClick={() => void load()}>
                Retry
              </Button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Ticket}
            title={tab === "upcoming" ? "Nothing booked yet" : tab === "completed" ? "No completed trips yet" : "No cancellations"}
            body={
              tab === "upcoming"
                ? "Browse experiences and lock in a spot."
                : tab === "completed"
                  ? "Once you complete an experience you can review it here."
                  : "No cancellations — every plan held."
            }
            action={
              tab === "upcoming" ? (
                <Button variant="flame" className="rounded-full" onClick={() => navigate({ name: "discover" })}>
                  Discover experiences
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* [R36/QA3-5] h1→h3 skip fix: the page header renders the h1, this
                sr-only h2 re-levels the booking-card list for AT users */}
            <h2 className="sr-only">Your bookings</h2>
            {filtered.map((b) => (
              <BookingRow
                key={b.id}
                booking={b}
                highlighted={b.id === highlightId}
                onCancel={() => setCancelTarget(b)}
                onAmend={() => setAmendTarget(b)}
                onReview={() => setReviewTarget(b)}
                onMessage={() => void messageHost(b)}
                onHelp={() => showHelp(b.code)}
                onReceipt={() => setReceiptTarget(b)}
                onOpen={() => navigate({ name: "experience", id: b.experience.id })}
              />
            ))}
            {/* [B-15/R51] the old E-F1 truncation note becomes the keyset
                "load older" control — hidden entirely when nextCursor is null
                (exhausted), a quiet outline button otherwise; appends into the
                one combined list so tab filtering semantics are untouched */}
            {nextCursor && (
              <div className="pt-2 text-center">
                <Button
                  variant="outline"
                  className="rounded-full min-h-11 px-6"
                  onClick={() => void loadOlder()}
                  disabled={loadingOlder}
                >
                  {loadingOlder ? "Loading older trips…" : "Load older trips"}
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      {/* cancel confirm */}
      <Dialog open={!!cancelTarget} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <DialogContent
          onCloseAutoFocus={(e) => {
            // [W3/R51] R48-c pattern: controlled dialog without a
            // DialogTrigger — return focus to the row's kebab trigger
            // (see cancelOpenerRef); an unmounted opener no-ops (accepted)
            e.preventDefault();
            const opener = cancelOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
          className="rounded-3xl sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle className="font-display">Cancel this booking?</DialogTitle>
            <DialogDescription>
              {cancelTarget && (
                <>
                  "{cancelTarget.experience.title}",{" "}
                  {formatDateLong(slotStartOf(cancelTarget).toISOString())}
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {cancelTarget && (() => {
            const refund = refundFor(cancelTarget.totalAmount, cancelTarget.serviceFee, slotStartOf(cancelTarget));
            const pct = Math.round((refund / cancelTarget.totalAmount) * 100);
            return (
              <div className="space-y-4">
                <div className={cn("rounded-2xl p-4 text-sm font-semibold", refund >= cancelTarget.totalAmount ? "bg-success/10 text-success-strong" : refund > 0 ? "bg-warning/10 text-warning-strong" : "bg-destructive/10 text-destructive")}>
                  {refund >= cancelTarget.totalAmount
                    ? (
                      <span className="inline-flex items-start gap-1.5">
                        <Check size={14} className="mt-0.5 shrink-0" aria-hidden />
                        <span>Free cancellation: full refund of {formatMoney(refund)} ({pct}%)</span>
                      </span>
                    )
                    : refund > 0
                      ? `Partial refund: ${formatMoney(refund)} (${pct}%), within 24h of start`
                      : "No refund available for this cancellation"}
                  {/* [R45-B4] the cancel surface joins the canonical USD grammar
                      (create + amend + listing already state the charge currency) */}
                  {refund > 0 && (
                    <p className="mt-1 text-xs font-normal text-muted-foreground">Refunded in USD · {formatUsd(refund)}</p>
                  )}
                </div>
                <div className="flex gap-3">
                  <Button variant="outline" className="flex-1 rounded-full" onClick={() => setCancelTarget(null)}>
                    Keep booking
                  </Button>
                  <Button variant="destructive" className="flex-1 rounded-full" onClick={doCancel} disabled={busy}>
                    {busy ? "Cancelling…" : "Cancel booking"}
                  </Button>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* [R50 #2 — R47 W2] guest post-hoc receipt (the R47 reviewer's W2):
          the R47 row diet removed the refund amount / charge method /
          transaction id from guest surfaces — the cancel dialog states them
          only pre-confirm. Cancelled rows keep this quiet affordance
          (kebab → "View receipt") so the guest can still SEE what was
          refunded after the fact. Every field already rides the guest
          bookings payload — serializeBooking emits `refundAmount` plus the
          whole `payment` object (cardBrand/cardLast4/transactionId/refund)
          on the include the /api/bookings GET already queries — zero API
          change. Non-cancelled rows keep their money facts where they
          already live (checkout receipt, cancel/amend dialogs). */}
      <Dialog open={!!receiptTarget} onOpenChange={(o) => !o && setReceiptTarget(null)}>
        <DialogContent
          onCloseAutoFocus={(e) => {
            // [R50, R48-c pattern] controlled dialog without a DialogTrigger:
            // replace Radix's no-op close-focus with the captured opener
            // (an unmounted menu-item opener no-ops — accepted)
            e.preventDefault();
            const opener = receiptOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
          className="rounded-3xl sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle className="font-display">Receipt</DialogTitle>
            <DialogDescription>
              {receiptTarget && (
                <>
                  "{receiptTarget.experience.title}",{" "}
                  {formatDateLong(slotStartOf(receiptTarget).toISOString())}
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {receiptTarget && (() => {
            // the row's own serialized facts — never recomputed client-side
            const pay = receiptTarget.payment;
            const refund = receiptTarget.refundAmount;
            return (
              <div className="space-y-1.5 rounded-2xl bg-muted/60 p-4 text-sm">
                <div className="flex justify-between gap-4">
                  <span className="shrink-0 text-muted-foreground">Booking code</span>
                  <span className="font-mono font-semibold">{receiptTarget.code}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="shrink-0 text-muted-foreground">Guests</span>
                  <span>{receiptTarget.guests} {receiptTarget.guests === 1 ? "guest" : "guests"}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="shrink-0 text-muted-foreground">Total paid</span>
                  <span className="font-semibold">{formatMoney(receiptTarget.totalAmount)}</span>
                </div>
                {/* [R45-B5] card-on-file grammar (the pre-R47 row line),
                    quiet meta text — refund stays the one bold success fact */}
                {pay && (
                  <div className="flex justify-between gap-4">
                    <span className="shrink-0 text-muted-foreground">Paid with</span>
                    <span>{pay.cardBrand} ••{pay.cardLast4}</span>
                  </div>
                )}
                {refund > 0 ? (
                  <div className="flex justify-between gap-4 border-t border-border pt-2 font-semibold text-success-strong">
                    <span>Refunded</span>
                    <span>{formatMoney(refund)}</span>
                  </div>
                ) : (
                  // honest zero-refund row (cancelled outside the free
                  // window): show the fact instead of implying a refund
                  <div className="flex justify-between gap-4 border-t border-border pt-2 font-semibold text-muted-foreground">
                    <span>Refunded</span>
                    <span>Nothing — outside the refund window</span>
                  </div>
                )}
                {/* [R23] a receipt is a charge-currency surface: the USD
                    figure is explicit (formatUsd doc), SAR display stays
                    formatMoney's peg — same grammar as the amend dialog.
                    [N1/R51] the peg rate now rides the SAR_PER_USD constant
                    (bits.tsx) — toFixed(2) keeps the "3.75" copy verbatim */}
                <p className="pt-1 text-xs text-muted-foreground">
                  Charged in USD · {formatUsd(receiptTarget.totalAmount)}
                  {refund > 0 && <> · refunded {formatUsd(refund)}</>}
                  (SAR shown at the official {SAR_PER_USD.toFixed(2)} peg)
                </p>
                {pay && (
                  <p className="text-[11px] text-muted-foreground">Transaction {pay.transactionId}</p>
                )}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* review composer */}
      {reviewTarget && (
        <ReviewComposer
          booking={reviewTarget}
          slotStart={slotStartOf(reviewTarget)}
          onClose={() => { setReviewTarget(null); load(); refreshUser(); }}
        />
      )}

      {/* [B-9] party-size amendment */}
      {amendTarget && (
        <AmendDialog
          booking={amendTarget}
          onClose={() => { setAmendTarget(null); load(); }}
        />
      )}
    </div>
  );
}

function BookingRow({
  booking, highlighted, onCancel, onAmend, onReview, onMessage, onHelp, onReceipt, onOpen,
}: {
  booking: BookingDTO;
  highlighted?: boolean;
  onCancel: () => void;
  onAmend: () => void;
  onReview: () => void;
  onMessage: () => void;
  onHelp: () => void;
  onReceipt: () => void;
  onOpen: () => void;
}) {
  const ended = bookingEnded(booking);
  return (
    <div
      className={cn(
        "rounded-2xl border border-border bg-card p-4",
        // [QA2-3] transient reminder pin
        highlighted && "ring-2 ring-primary ring-offset-2"
      )}
    >
      {/* [R44] row diet: one flex row — four data fields, one primary action,
          a menu for everything else (no footer hairline, no stacked action rail) */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      {/* image + title share ONE stretched target (D-12 pattern from ExperienceCard):
          overlay button behind, content pointer-events-none, actions stay live */}
      <div className="group relative min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpen}
          className="absolute inset-0 z-0 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring"
          aria-label={booking.experience.title}
        />
        <div className="pointer-events-none relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center">
          <MediaFrame
            src={booking.experience.images[0] || "/img/hero-fallback.jpg"}
            alt={booking.experience.title}
            ratio="card"
            sizes="(max-width: 640px) 100vw, 160px"
            className="w-full shrink-0 sm:w-40"
          />
          <div className="min-w-0 flex-1">
            {/* [R45-B2] title-first scan order; ended rows carry ONE pill,
                not CONFIRMED+Ended stacked */}
            <h3 className="font-display font-bold leading-snug group-hover:underline">{booking.experience.title}</h3>
            <div className="mt-1.5">
              {ended ? (
                <span className="inline-flex items-center whitespace-nowrap rounded-full bg-muted px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                  Ended
                </span>
              ) : (
                <StatusBadge status={booking.status} />
              )}
            </div>
            {/* [R44] two meta lines, that's the row: date + time, then guests +
                total price (city, host line, card-on-file, and the redundant
                cancelled-when label all moved out of the row) */}
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1"><CalendarDays size={14} /> {formatDateLong(slotStartOf(booking).toISOString())}</span>
              <span className="inline-flex items-center gap-1">
                <Users size={14} /> {booking.guests} {booking.guests === 1 ? "guest" : "guests"} ·{" "}
                <span className="font-semibold text-foreground">{formatMoney(booking.totalAmount)}</span> total
              </span>
            </p>
          </div>
        </div>
      </div>
      {/* [R44] ONE primary action per row; amend, cancel, and the per-row help
          entry fold into the row menu (AdminDashboard pattern) — one tap deeper,
          no flow deleted */}
      <div className="flex shrink-0 items-center gap-2">
        {booking.status === "CONFIRMED" && (
          <Button size="sm" variant="outline" className="rounded-full min-h-11 sm:min-h-9" onClick={onMessage}>
            <MessageSquare size={14} className="me-1" /> Message host
          </Button>
        )}
        {/* [R30-7] a slot-ended CONFIRMED row is review-eligible too: the
            auto-complete job flips status on a 60s tick and take:200 per pass,
            so a backlog would otherwise freeze the review window with the
            server agreeing (see the reviews route mirror) */}
        {(booking.status === "COMPLETED" || ended) && !booking.review && (
          <Button size="sm" variant="flame" className="rounded-full min-h-11 sm:min-h-9" onClick={onReview}>
            <Star size={14} className="me-1" /> Leave review
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {/* [R50 #3 — R47 W3] 44px mobile / 36px desktop via min-*, not the
                old fixed h-11 w-11 sm:h-9 sm:w-9: `size-9` from the icon
                variant survives tailwind-merge beside fixed h/w (the size→w/h
                conflict map is directional, h does not remove size), so the
                44px only won by incidental stylesheet ordering. min-height
                beats the size-9 height by CSS semantics — the target is
                guaranteed, not ordered. */}
            <Button
              variant="ghost"
              size="icon"
              className="rounded-full min-h-11 min-w-11 sm:min-h-9 sm:min-w-9"
              aria-label={`More actions for ${booking.experience.title}`}
              /* [R50 W2] the receipt dialog's focus-restore target: the row's
                 kebab STAYS mounted when the menu unmounts (menu-item openers
                 die) — see receiptOpenerRef above */
              data-kebab-for={booking.id}
            >
              <MoreVertical size={14} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="rounded-xl">
            {booking.status === "CONFIRMED" && (
              <>
                {/* [B-9] amendment: future slots only — the server 409s started and
                    host-cancelled dates (amendment has no such surface; cancel
                    now gates identically, see the [R62-A/2] note below) */}
                {ended ? (
                  <DropdownMenuItem onClick={onMessage}>
                    <MessageSquare size={14} /> Message host
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onClick={onAmend}>
                    <Users size={14} /> Change party size
                  </DropdownMenuItem>
                )}
                {/* [R62-A/2] post-start cancels: the server hard-rejects them
                    with 409 (api/bookings/[id]/route.ts — "This experience has
                    already started"), so an ended row's cancel item was a
                    guaranteed-fail control. Same gating as the amend/message
                    swap above: bookingEnded rows never render it. */}
                {!ended && (
                  <DropdownMenuItem variant="destructive" onClick={onCancel}>
                    <XCircle size={14} /> Cancel booking
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
              </>
            )}
            {/* [R50 #2 — R47 W2] cancelled rows keep a post-hoc receipt
                entry: the R47 diet removed refund/charge facts from guest
                surfaces (the cancel dialog states them only pre-confirm), so
                this restores sight of what was refunded one tap deep without
                re-fattening the row itself. CANCELLED-only by design: live
                rows keep their money facts where they already live (checkout
                receipt, cancel/amend dialogs) — only a cancelled row has an
                after-the-fact refund with no remaining surface. */}
            {booking.status === "CANCELLED" && (
              <DropdownMenuItem onClick={onReceipt}>
                <ReceiptText size={14} /> View receipt
              </DropdownMenuItem>
            )}
            {/* [B-13/R42] per-row support entry rides the menu: the callback
                still hands the row's own booking code to the help dialog
                (tier-a prefill — no lookup fetch needed) */}
            <DropdownMenuItem onClick={onHelp}>
              <LifeBuoy size={14} /> Get help
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      </div>
    </div>
  );
}

function ReviewComposer({ booking, slotStart, onClose }: { booking: BookingDTO; slotStart: Date; onClose: () => void }) {
  const [rating, setRating] = useState(5);
  const [hoveredStar, setHoveredStar] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const starRefs = useRef<(HTMLButtonElement | null)[]>([]); // [C-F13] roving tabindex focus targets
  const labels = ["", "Not great", "Could be better", "Good", "Excellent", "Unforgettable!"];

  // [W3/R51] R48-c focus-restore: this dialog is controlled from parent state
  // (no DialogTrigger), so Escape/X/publish would strand keyboard users on
  // <body>. The opener is the row's "Leave review" button — still mounted —
  // captured on mount (the conditional render mounts one instance per open)
  // before Radix's passive mount-focus steals activeElement. The
  // /trips?review deep-link opens with focus on <body> → the capture is null
  // → the restore no-ops (accepted R48 W2 behavior class).
  const openerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, []);

  const submit = async () => {
    if (comment.trim().length < 10) { toast.error("Tell us a bit more: at least 10 characters"); return; }
    setBusy(true);
    try {
      await post(`/api/experiences/${booking.experience.id}/reviews`, {
        bookingId: booking.id, rating, comment: comment.trim(),
      });
      toast.success("Review published, thank you");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not publish review");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        onCloseAutoFocus={(e) => {
          // [W3/R51] R48-c pattern: return focus to the captured opener —
          // after a successful publish the row's "Leave review" button
          // unmounts (the review now exists) and the restore no-ops gracefully
          e.preventDefault();
          const opener = openerRef.current;
          if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
        }}
        className="rounded-3xl sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="font-display">How was it?</DialogTitle>
          <DialogDescription>
            "{booking.experience.title}", {formatDateLong(slotStart.toISOString())}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          <div className="flex flex-col items-center gap-2">
            <div className="flex gap-1.5" role="radiogroup" aria-label="Rating">
              {[1, 2, 3, 4, 5].map((s) => (
                <button
                  key={s}
                  ref={(el) => { starRefs.current[s - 1] = el; }}
                  onClick={() => setRating(s)}
                  onMouseEnter={() => setHoveredStar(s)}
                  onMouseLeave={() => setHoveredStar(0)}
                  onKeyDown={(e) => {
                    // [C-F13] arrows select + focus the adjacent star
                    const next = adjacentRadioIndex(e.key, rating - 1, 5);
                    if (next < 0) return;
                    e.preventDefault();
                    setRating(next + 1);
                    starRefs.current[next]?.focus();
                  }}
                  className="cursor-pointer"
                  role="radio"
                  aria-checked={rating === s}
                  aria-label={`${s} star${s > 1 ? "s" : ""}`}
                  tabIndex={rating === s ? 0 : -1}
                >
                  <Star
                    size={34}
                    className={cn(
                      "transition-colors",
                      s <= (hoveredStar || rating) ? "fill-star text-warning-strong" : "text-muted-foreground/40"
                    )}
                  />
                </button>
              ))}
            </div>
            <p className="text-sm font-semibold text-muted-foreground">{labels[hoveredStar || rating]}</p>
          </div>
          <Textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="What made it special? Who should book it and why?"
            rows={4}
            maxLength={1000}
            aria-label="Your review"
            className="rounded-xl"
          />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Reviews are public and verified as completed-guest only</span>
            <span>{comment.length}/1000</span>
          </div>
          <Button onClick={submit} disabled={busy} variant="flame" className="h-12 w-full rounded-xl">
            {busy ? "Publishing…" : "Publish review"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// [B-9] party-size amendment: stepper + delta preview, then POST
// /api/bookings/:id/amend. Bounds mirror the BookingModal stepper (min guests,
// experience max, and the slot's shared remaining seats — the booking's own
// seats are already decremented from that counter). Server re-validates
// everything and settles the integer-cents delta authoritatively.
function AmendDialog({ booking, onClose }: { booking: BookingDTO; onClose: () => void }) {
  const [guests, setGuests] = useState(booking.guests);
  const [busy, setBusy] = useState(false);
  const [exp, setExp] = useState<ExperienceDTO | null>(null);
  const [expFailed, setExpFailed] = useState(false);

  // [W3/R51] R48-c focus-restore: the opener is the kebab's "Change party
  // size" menu item, which unmounts with its menu — capture the row's
  // still-mounted kebab trigger instead (data-kebab-for; receipt dialog
  // pattern). Missing/detached kebab → the restore no-ops (accepted).
  const openerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    const el = document.querySelector(`[data-kebab-for="${booking.id}"]`);
    openerRef.current = el instanceof HTMLElement ? el : null;
  }, [booking.id]);

  // bounds need the experience's min/max guests (BookingDTO.experience carries
  // neither): one cheap GET mirrors the BookingModal load pattern
  useEffect(() => {
    let cancelled = false;
    get<ExperienceDTO>(`/api/experiences/${booking.experience.id}`)
      .then((e) => { if (!cancelled) setExp(e); })
      .catch(() => { if (!cancelled) setExpFailed(true); });
    return () => { cancelled = true; };
  }, [booking.experience.id]);

  const min = exp ? Math.max(exp.minGuests || 1, 1) : 1;
  // [R62-A/5] the shared BookingWidget.partyCeiling ([R60-D], the same fix the
  // create path's clamp effect runs on — BookingModal.tsx) replaces the local
  // Math.max(min, Math.min(exp.maxGuests, capFromSlot)) re-derivation. The min
  // floor re-introduced the create-path bug: whenever the honest ceiling dipped
  // below the host's minimum (host raised minGuests after the booking, or the
  // slot's shared seats shrank), the floor pushed maxHere back up to min and the
  // stepper let the guest ride ABOVE the slot's real remaining seats — an
  // over-capacity submit the server 409s only after the guest picked a number.
  // No floor: the party can never step above booking.guests + spotsLeft (the
  // booking's own seats are already decremented from that counter —
  // serializeBooking [B-9]).
  const capFromSlot = booking.guests + (booking.slot?.spotsLeft ?? 0);
  const maxHere = exp ? partyCeiling(exp.maxGuests, capFromSlot) : capFromSlot;
  // [R62-RV-M3] unsatisfiable = NO pickable size remains (ceiling under the
  // host minimum) — that alone kills the stepper. The narrower "current
  // selection above the ceiling" case (host lowered maxGuests below the
  // booked party) must NOT: reducing is the server-supported action
  // (amend handles deltaGuests < 0 with the refund path), so the minus
  // button stays live and only the submit blocks until they step down.
  const unsatisfiable = maxHere < min;
  const overCeiling = guests > maxHere;

  // [T2] mirror of the create-path dollar math (BookingModal money box):
  // subtotal exact, fee = round(subtotal × rate × 100)/100, total rounded
  const newSubtotal = booking.unitPrice * guests;
  const newFee = Math.round(newSubtotal * SERVICE_FEE_RATE * 100) / 100;
  const newTotal = Math.round((newSubtotal + newFee) * 100) / 100;
  const delta = Math.round((newTotal - booking.totalAmount) * 100) / 100;
  const unchanged = guests === booking.guests;

  const submit = async () => {
    setBusy(true);
    try {
      await post(`/api/bookings/${booking.id}/amend`, { guests });
      toast.success(
        delta > 0
          ? `Party updated to ${guests} — ${formatMoney(delta)} charged`
          : delta < 0
            ? `Party updated to ${guests} — ${formatMoney(-delta)} refunded`
            : `Party updated to ${guests} ${guests === 1 ? "guest" : "guests"}`
      );
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the booking");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        onCloseAutoFocus={(e) => {
          // [W3/R51] R48-c pattern: return focus to the row's kebab trigger
          // (see openerRef above); an unmounted opener no-ops (accepted)
          e.preventDefault();
          const opener = openerRef.current;
          if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
        }}
        className="rounded-3xl sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="font-display">Change party size</DialogTitle>
          <DialogDescription>
            "{booking.experience.title}", {formatDateLong(slotStartOf(booking).toISOString())}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between rounded-xl border border-input px-4 py-3">
              {/* [R45 nit] static label — the stepper's aria-live count is the
                  single numeric display (create-path grammar) */}
              <span className="text-sm font-semibold">Party size</span>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setGuests((g) => Math.max(min, g - 1))}
                  disabled={unsatisfiable || guests <= min}
                  className="grid h-11 w-11 place-items-center rounded-full border border-input text-base transition hover:border-primary disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Remove guest"
                >−</button>
                <span aria-live="polite" className="w-6 text-center font-display font-bold">{guests}</span>
                <button
                  onClick={() => setGuests((g) => Math.min(maxHere, g + 1))}
                  disabled={unsatisfiable || guests >= maxHere}
                  className="grid h-11 w-11 place-items-center rounded-full border border-input text-base transition hover:border-primary disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Add guest"
                >+</button>
              </div>
            </div>
            {/* [R62-A/5 + RV-M3] the honest unsatisfiable / over-ceiling hints
                (BookingModal's slotUnsatisfiable grammar): role="alert" because
                these block the money path */}
            {unsatisfiable && (
              <p role="alert" className="mt-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive-strong">
                This date no longer supports any party size — the capacity or the host&apos;s minimum may have changed. Message the host for help.
              </p>
            )}
            {!unsatisfiable && overCeiling && (
              <p role="alert" className="mt-2 rounded-lg bg-warning/10 px-3 py-2 text-xs font-semibold text-warning-strong">
                This date now supports at most {maxHere} {maxHere === 1 ? "guest" : "guests"} — reduce your party to continue.
              </p>
            )}
            {expFailed && (
              <p role="status" className="mt-2 rounded-lg bg-warning/10 px-3 py-2 text-xs font-semibold text-warning-strong">
                Couldn&apos;t load the capacity limits — the server will validate the final party size.
              </p>
            )}
            {exp && exp.minGuests > 1 && (
              <p className="mt-1 text-[11px] text-muted-foreground">Min {exp.minGuests} guests</p>
            )}
          </div>

          <div className="space-y-1.5 rounded-2xl bg-muted/60 p-4 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Now · {formatMoney(booking.unitPrice)} × {booking.guests}</span>
              <span>{formatMoney(booking.totalAmount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">New · {formatMoney(booking.unitPrice)} × {guests}</span>
              <span>{formatMoney(newTotal)}</span>
            </div>
            {!unchanged && delta !== 0 && (
              <div
                className={cn(
                  "flex justify-between border-t border-border pt-2 font-semibold",
                  delta > 0 ? "text-warning-strong" : "text-success-strong"
                )}
              >
                <span>{delta > 0 ? "Additional charge" : "Refund"}</span>
                <span>{delta > 0 ? "+" : "−"}{formatMoney(Math.abs(delta))}</span>
              </div>
            )}
            {/* [R45-B4] the amend surface joins the canonical charge-currency
                line (create path + listing detail already carry it verbatim);
                [R45-R W2] sandbox clause is dev-only, mirroring the create
                path's NODE_ENV gate so dev testers keep the notice.
                [N1/R51] the peg rate rides the SAR_PER_USD constant too —
                copy-only, same "3.75" rendering */}
            <p className="text-xs text-muted-foreground">
              Charged in USD · {formatUsd(newTotal)} (SAR shown at the official {SAR_PER_USD.toFixed(2)} peg)
              {process.env.NODE_ENV !== "production" && " · sandbox mode, no real charge"}
            </p>
          </div>

          <div className="flex gap-3">
            <Button variant="outline" className="flex-1 rounded-full" onClick={onClose} disabled={busy}>
              Keep booking
            </Button>
            <Button variant="flame" className="flex-1 rounded-full" onClick={submit} disabled={busy || unchanged || overCeiling || unsatisfiable}>
              {busy
                ? "Updating…"
                : delta > 0
                  ? `Confirm · ${formatMoney(delta)} charged`
                  : delta < 0
                    ? `Confirm · ${formatMoney(-delta)} refunded`
                    : "Confirm"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
