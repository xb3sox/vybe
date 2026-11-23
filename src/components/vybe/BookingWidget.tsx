"use client";

import { useMemo } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { cn } from "@/lib/utils";
import { groupSlotsByDay } from "@/lib/time-format";
import type { SlotDTO } from "@/lib/types";

// ================= [R61/⑤] shared booking widget (listing aside + checkout) =================
// The guests stepper + slot-picker chips — previously TWO near-duplicate
// implementations (the ExperienceView listing aside vs the BookingModal checkout
// details step, which the R60 audit called the "widget duplicated ... divergent
// chip dialects") — unified into this ONE component. Contract:
// - STATE stays at the call sites: both surfaces keep owning their guests /
//   selected-slot state and pass controlled props. onGuestsChange receives the
//   raw setState dispatcher so the stepper commits functional updaters — rapid
//   clicks behave exactly like the pre-R61 setGuests((g) => ...) calls.
// - SURFACE CHROME stays at the call sites: checkout's slotSwapped /
//   partyAdjusted / revalidating / processing banners, the Continue/payment
//   logic, and the message-host CTA REMAIN in BookingModal; the listing's price
//   breakdown, Reserve CTA, host-line, and "N left on this date" hint REMAIN in
//   ExperienceView. They are threaded through the heading/hint/empty/footer
//   ReactNode props below.
// - CAPACITY MATH lives here as pure exported helpers (ONE implementation for
//   both surfaces): the [D-5] pick-clamp, the [R25]/[R60-D] party ceiling, and
//   the [R60-D] unsatisfiable-slot derivations that checkout's banners and
//   Continue logic key off.
// - CHIP DIALECT (chipDialect): "time" renders the listing-aside grammar
//   exactly as it shipped (time-only labels, flame low-stock notes, no
//   sold-out copy); "range" renders the checkout grammar exactly ([R46-B2]
//   start–end ranges, muted " · Full"/" · N left" notes, "sold out" aria).
// - ARIA GRAMMAR: aria-pressed pill chips = THE selectable-unit grammar (the
//   R60 unifying rule — the audited-GOOD pattern, kept); the stepper keeps its
//   aria-live count ([E-F8]) as the single numeric display ([R45-A11]).

// ---------- pure capacity helpers (single implementation, both surfaces) ----------

// [D-5] party clamp on slot pick (moved verbatim from the listing aside's
// slot-pick handler): floor at the host's minimum, ceiling at the picked slot's
// REAL remaining seats — the party can never ride above capacity nor below the
// host's minimum.
export function clampPartyToSlot(
  party: number,
  minGuests: number,
  maxGuests: number,
  spotsLeft: number,
): number {
  return Math.min(Math.max(minGuests, party), Math.min(maxGuests, spotsLeft));
}

// [R25] / [R60-D] party ceiling: the stepper's + button and checkout's clamp
// effect both bound the party at Math.min(maxGuests, spotsLeft) — with NO
// minGuests floor — so guests can never ride above a slot's real capacity. A
// slot below the minimum party is unsatisfiable (not clampable), so that case
// disables the whole stepper instead (see stepperDisabled).
export function partyCeiling(maxGuests: number, spotsLeft: number): number {
  return Math.min(maxGuests, spotsLeft);
}

// [R60-D] a slot whose remaining seats cannot seat the listing's minimum party
// is UNSATISFIABLE for this listing (moved from BookingModal's derivation):
// checkout speaks it inline near the slot list and disables the whole stepper
// with its reason.
export function slotUnsatisfiableFor(
  slot: { spotsLeft: number } | null,
  minGuests: number,
): boolean {
  return !!slot && slot.spotsLeft < minGuests;
}

// [R60-D] no listed slot can seat the listing's minimum party (moved from
// BookingModal's derivation): drives checkout's empty-state alert and its
// disabled+described Continue; the listing instead keeps its chips visible and
// shows its own "No dates can fit" warning.
export function noSatisfiableSlotExists(
  slots: SlotDTO[],
  minGuests: number,
): boolean {
  return slots.length > 0 && !slots.some((s) => s.spotsLeft >= minGuests);
}

// [R46-B2] slot chips carry the full time range (the "range" dialect): the end
// derives from the slot start + the experience's durationMins (already loaded
// in `exp`), so the guest sees how long the night runs before paying — the
// Airbnb-checkout "7:00 PM – 10:00 PM" pattern on the file's existing en-US
// chip options. (Moved verbatim from BookingModal; the listing aside renders
// the time-only dialect instead — see chipDialect.)
function formatSlotRange(startAt: string, durationMins: number): string {
  const opts: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };
  const start = new Date(startAt);
  // durationMins || 60 mirrors buildIcsHref's guard against degenerate data
  const end = new Date(start.getTime() + (durationMins || 60) * 60_000);
  return `${start.toLocaleTimeString("en-US", opts)} – ${end.toLocaleTimeString("en-US", opts)}`;
}

export type ChipDialect = "time" | "range";

export interface BookingWidgetProps {
  // ---- capacity inputs (the experience record is the single source) ----
  /** Host's minimum party size (raw experience value; the widget normalizes the degenerate-data floor to >= 1 the way both surfaces did). */
  minGuests: number;
  /** Host's maximum party size. */
  maxGuests: number;
  /** Selected slot's remaining seats; null when no slot is selected (the stepper then bounds at maxGuests — the listing aside's slotGuestCap rule). */
  spotsLeft: number | null;

  // ---- controlled party state (the owner state stays at the call site) ----
  /** Current party size. */
  guests: number;
  /** The call site's setGuests — the stepper commits functional updaters through it. */
  onGuestsChange: Dispatch<SetStateAction<number>>;

  // ---- slots (controlled; the owner state stays at the call site) ----
  /** Bookable slots. */
  slots: SlotDTO[];
  /** Currently selected slot id (null = none). */
  selectedSlotId: string | null;
  /** Fires when a chip is pressed; receives the full slot. */
  onSelectSlot: (slot: SlotDTO) => void;

  // ---- dialect + per-surface behavior switches ----
  /** "time" = listing-aside chip grammar; "range" = checkout chip grammar. Each renders exactly as it shipped pre-R61. */
  chipDialect: ChipDialect;
  /** Listing [D-5]: clamp the party to the picked slot's real capacity on select. Checkout relies on its [R25]/[R60-D] clamp effect instead, so it omits this. */
  clampGuestsOnSelect?: boolean;
  /** Experience duration — the range dialect derives the end time from it. */
  durationMins?: number;
  /** Listing's availability fetch in-flight: renders the skeleton rows (checkout loads slots together with the experience, so it never passes true). */
  slotsLoading?: boolean;
  /** Checkout [R60-D]: the selected slot cannot seat the minimum party — disable the whole stepper and show the reason line. */
  stepperDisabled?: boolean;
  /** Checkout [R60-D]: route to slotsEmpty when no listed slot can seat the minimum party (the listing keeps its chips + its own warning instead). */
  emptyWhenUnsatisfiable?: boolean;

  // ---- surface chrome (authored at the call sites, rendered in place) ----
  /** DOM order of the two blocks: the listing renders guests first, checkout renders slots first. */
  order?: "guests-first" | "slots-first";
  /** Disabled styling of the stepper +/- buttons — each surface's shipped string (listing: `disabled:opacity-30`; checkout's R60-D grammar: `disabled:cursor-not-allowed disabled:opacity-40`). */
  stepperDisabledClassName: string;
  /** Heading above the stepper (checkout's "Guests" Label; the listing has none). */
  guestsHeading?: ReactNode;
  /** Extra line under the stepper's hints (the listing's "N guests · max M (X left on this date)" host-line). */
  guestsHint?: ReactNode;
  /** Heading above the slot body (the listing's "Pick a date & time"; checkout's "Date & time" Label + its [R23-W3]/[R25]/[R60-D] banners). */
  slotsHeading?: ReactNode;
  /** Rendered instead of loading/empty/chips when provided (the listing's availability-failure retry state). */
  slotsError?: ReactNode;
  /** Empty-state content (the listing's dashed note; checkout's dashed box with its message-host CTA and no-fit alert). Defaults to a plain dashed note. */
  slotsEmpty?: ReactNode;
  /** Content under the chips grid (the listing's "No dates can fit N guests" warning). */
  slotsFooter?: ReactNode;
  /** Class on the guests block wrapper (listing "mt-5"; checkout none). */
  guestsBlockClassName?: string;
  /** Class on the slots block wrapper (listing "mt-4"; checkout none). */
  slotsBlockClassName?: string;
  /** id on the slots block wrapper — the listing passes "slot-picker" (reserve()'s scrollIntoView target; Navbar deep-link anchor). */
  slotsId?: string;
}

export function BookingWidget({
  minGuests,
  maxGuests,
  spotsLeft,
  guests,
  onGuestsChange,
  slots,
  selectedSlotId,
  onSelectSlot,
  chipDialect,
  clampGuestsOnSelect = false,
  durationMins,
  slotsLoading = false,
  stepperDisabled = false,
  emptyWhenUnsatisfiable = false,
  order = "guests-first",
  stepperDisabledClassName,
  guestsHeading,
  guestsHint,
  slotsHeading,
  slotsError,
  slotsEmpty,
  slotsFooter,
  guestsBlockClassName,
  slotsBlockClassName,
  slotsId,
}: BookingWidgetProps) {
  // both surfaces floored the party at `exp.minGuests || 1`, and checkout's
  // R60-D derivations normalized it through Math.max(..., 1) — identical for
  // all real data (the schema floors minGuests at 1), so the widget owns ONE
  // normalized floor.
  const floor = Math.max(minGuests || 1, 1);
  // [D-5] the selected slot's remaining seats bound the stepper; no slot picked
  // yet → the host's own maximum (moved from the listing's slotGuestCap rule —
  // checkout's + button used the identical Math.min ceiling).
  const ceiling = spotsLeft != null ? partyCeiling(maxGuests, spotsLeft) : maxGuests;
  // grouped-by-day chips — the shared helper both surfaces have always used
  const groups = useMemo(() => groupSlotsByDay(slots), [slots]);

  // ---------- one chip, two dialects (aria-pressed pill = THE selectable-unit grammar) ----------
  // [R63 polish] micro-drift convergence (R61-E froze two dialects): both
  // dialects now share ONE chip chrome — rounded-md (the chips-md house
  // radius; both had drifted to rounded-lg) and the disabled affordance at
  // opacity-30 (the listing dialect's 35 was the stray value).
  const CHIP_CHROME =
    "min-h-[44px] rounded-md border px-2.5 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-30 sm:min-h-0";
  const renderChip = (s: SlotDTO) => {
    // [R25] (moved from checkout, mirrored by the listing) a slot that cannot
    // seat the current party is DISABLED with the reason spoken, never
    // clicked-into-silently-shrinking the party underneath the money math.
    const notEnough = s.spotsLeft < guests;
    const selected = selectedSlotId === s.id;
    const selectedCls = selected
      ? "border-primary bg-accent text-accent-foreground"
      : "border-input hover:border-primary/60";
    if (chipDialect === "time") {
      // listing-aside dialect: time-only labels (e.g. "9:00 AM")
      const label = new Date(s.startAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      return (
        <button
          key={s.id}
          onClick={() => {
            onSelectSlot(s);
            // [D-5] (moved verbatim from the listing's slot-pick handler) clamp
            // the party to what this slot can seat
            if (clampGuestsOnSelect) onGuestsChange((g) => clampPartyToSlot(g, floor, maxGuests, s.spotsLeft));
          }}
          disabled={notEnough}
          aria-pressed={selected}
          aria-label={`${label}: ${notEnough ? `not enough spots for ${guests} guests (${s.spotsLeft} left)` : `${s.spotsLeft} spots left`}`}
          className={cn(
            // 44px mobile touch target, matching the checkout pills
            CHIP_CHROME,
            selectedCls,
          )}
        >
          {label}
          {notEnough && (
            <span className="ms-1.5 text-[11px] font-semibold text-flame-deep">{s.spotsLeft} left</span>
          )}
          {s.spotsLeft <= 3 && !notEnough && (
            <span className="ms-1.5 text-[11px] text-flame-deep">{s.spotsLeft} left</span>
          )}
        </button>
      );
    }
    // checkout dialect: [R46-B2] full start–end ranges ("7:00 PM – 10:00 PM")
    const label = formatSlotRange(s.startAt, durationMins ?? 60);
    return (
      <button
        key={s.id}
        onClick={() => onSelectSlot(s)}
        disabled={s.spotsLeft === 0 || notEnough}
        aria-pressed={selected}
        aria-label={`${label}: ${s.spotsLeft === 0 ? "sold out" : notEnough ? `not enough spots for ${guests} guests (${s.spotsLeft} left)` : `${s.spotsLeft} spots left`}`}
        className={cn(
          // [R5-C-5] 44px mobile touch target on the money path
          CHIP_CHROME,
          selectedCls,
        )}
      >
        {label}
        {/* [R45-A5] say the reason sighted users could not see: sold-out /
            low-stock chips were mute grey */}
        {s.spotsLeft === 0 ? (
          <span className="font-normal opacity-60"> · Full</span>
        ) : s.spotsLeft <= 3 ? (
          <span className="font-normal opacity-60"> · {s.spotsLeft} left</span>
        ) : null}
      </button>
    );
  };

  // ---------- guests block (the shared stepper) ----------
  const guestsBlock = (
    <div className={guestsBlockClassName || undefined}>
      {guestsHeading}
      <div className={cn(guestsHeading && "mt-2", "flex items-center justify-between rounded-xl border border-input px-4 py-3")}>
        {/* [R45-A11] static label — the stepper's aria-live count is the
            single numeric display (the number no longer appears twice in one row) */}
        <span className="text-sm font-semibold">Guests</span>
        <div className="flex items-center gap-3">
          <button
            onClick={() => onGuestsChange((g) => Math.max(floor, g - 1))}
            // [R60-D] whole-stepper disable (checkout): the selected slot
            // cannot seat the minimum party, so no party size is bookable at
            // that time — the reason is checkout's #slot-no-fit alert (in its
            // slotsHeading) and the hint line below the stepper.
            disabled={stepperDisabled || guests <= floor}
            className={cn(
              "grid h-11 w-11 place-items-center rounded-full border border-input text-base transition hover:border-primary",
              stepperDisabledClassName,
            )}
            aria-label="Remove guest"
          >−</button>
          {/* [E-F8] live region so SR users hear guest-count changes */}
          <span aria-live="polite" className="w-6 text-center font-display font-bold">{guests}</span>
          <button
            onClick={() => onGuestsChange((g) => Math.min(ceiling, g + 1))}
            // [R60-D] the ceiling stays Math.min(maxGuests, spotsLeft) — never
            // floored at minGuests — so guests can never ride above real
            // capacity; a below-minimum slot disables the whole stepper instead
            // (minus button above).
            disabled={stepperDisabled || guests >= ceiling}
            className={cn(
              "grid h-11 w-11 place-items-center rounded-full border border-input text-base transition hover:border-primary",
              stepperDisabledClassName,
            )}
            aria-label="Add guest"
          >+</button>
        </div>
      </div>
      {/* [R60-D] the stepper's own reason line while it is disabled for
          capacity; otherwise the normal minimum hint */}
      {stepperDisabled ? (
        <p className="mt-1 text-[11px] font-semibold text-destructive-strong">
          This time can&apos;t seat {floor} {floor === 1 ? "guest" : "guests"} — pick another time first.
        </p>
      ) : (
        floor > 1 && (
          <p className="mt-1 text-[11px] text-muted-foreground">Min {floor} guests</p>
        )
      )}
      {guestsHint}
    </div>
  );

  // ---------- slots block (the shared picker: error → loading → empty → chips) ----------
  // [R60-D] checkout routes to its empty state when no listed slot can seat the
  // minimum party; the listing instead keeps its chips plus its own
  // "No dates can fit" warning (passed as slotsFooter).
  const noSatisfiable = emptyWhenUnsatisfiable && noSatisfiableSlotExists(slots, floor);
  const showEmpty = slots.length === 0 || noSatisfiable;
  const slotsBody = slotsError ?? (slotsLoading ? (
    // [R23-W2] in-flight: skeleton rows, never a false empty state
    // [R63 polish] the chip-shaped placeholder rows follow the converged
    // chip radius (rounded-md — see CHIP_CHROME) so loading→loaded never
    // pops the shape
    <div className="space-y-2 rounded-xl border border-border p-3" role="status" aria-busy="true" aria-label="Loading dates">
      <div className="vybe-skeleton h-3 w-20 rounded" />
      <div className="flex gap-1.5">
        <div className="vybe-skeleton h-11 w-20 rounded-md" />
        <div className="vybe-skeleton h-11 w-20 rounded-md" />
        <div className="vybe-skeleton h-11 w-20 rounded-md" />
      </div>
      <div className="vybe-skeleton h-3 w-24 rounded" />
      <div className="flex gap-1.5">
        <div className="vybe-skeleton h-11 w-20 rounded-md" />
        <div className="vybe-skeleton h-11 w-20 rounded-md" />
      </div>
    </div>
  ) : showEmpty ? (
    slotsEmpty ?? (
      <div className="rounded-xl border border-dashed border-border bg-muted/40 p-4 text-center text-sm text-muted-foreground">
        No dates available.
      </div>
    )
  ) : (
    <>
      <div
        className={
          // [R63 polish] micro-drift convergence (R61-E froze two dialects):
          // both dialects scroll at max-h-64 (the listing's 56 only narrowed
          // its window); the remaining space-y / p differences below are
          // intentional dialect chrome, not drift.
          chipDialect === "time"
            ? "vybe-scroll max-h-64 space-y-3 overflow-y-auto rounded-xl border border-border p-3"
            : "vybe-scroll mt-2 max-h-64 space-y-2.5 overflow-y-auto rounded-xl border border-border p-2.5"
        }
      >
        {groups.map(([label, day]) => (
          <div key={label}>
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
            {/* [R63 polish] micro-drift convergence (R61-E froze two
                dialects): the chip rows' top margin is mt-1 everywhere. */}
            <div className="flex flex-wrap gap-1.5 mt-1">
              {day.map((s) => renderChip(s))}
            </div>
          </div>
        ))}
      </div>
      {slotsFooter}
    </>
  ));

  const slotsBlock = (
    <div className={slotsBlockClassName || undefined} id={slotsId}>
      {slotsHeading}
      {slotsBody}
    </div>
  );

  // the listing renders guests first; checkout renders the picker first
  return order === "slots-first" ? (
    <>{slotsBlock}{guestsBlock}</>
  ) : (
    <>{guestsBlock}{slotsBlock}</>
  );
}
