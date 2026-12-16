"use client";

// ================= [R61/⑦] the ONE shared tokenized Stepper =================
// Hand-written after the Origin-UI /origin/stepper "ONE variant" pattern (the
// classic plain-React origin variant — no package installed, none of the
// Base-UI-based coss variants copied), re-tokenized per the R60 unifying
// rules before merge:
// - radius-md pills (the chips-md radius grammar) with TEXT-INCLUSIVE states:
//   every step renders its number + label, so complete / current / upcoming
//   never rely on color alone — completed swaps the number for a Check icon,
//   current carries aria-current="step".
// - FLAME marks the current step via the AA flame family fill bg-flame-gradient
//   (white text >=4.5:1 on both stops, E-2/D-4 — bare bg-flame with white is
//   3.11:1 at text-xs, sub-AA, and text-flame-deep is an on-light TEXT token
//   that inverts to a bright fill in dark mode); completed is a flame tint
//   (bg-flame/15 + text-flame-deep; volt is reserved for the Featured badge); upcoming sits quiet on bg-muted.
// - flat elevation grammar: hairline bg-flame / bg-border connectors, no
//   shadows, no borders-as-elevation.
// - NO animation: state changes render instantly (recolor-only CSS
//   transitions are the sanctioned R49 hover class, ≤200ms ease-out, but
//   this atom needs none; the old indicator's transition-colors was dropped
//   — codified R61/REV-D: static state renders never animate their fill).
// - keyboard grammar: interactive pills carry the repo's shadcn focus ring
//   (outline-none + focus-visible:ring-ring/50 ring-[3px]) per REV-D W1.
// Both surfaces render THIS component: the host wizard (6 steps, backward
// navigation) and the checkout header (2 steps, display-only).

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StepperProps {
  /** Step labels, in order — the single source of truth stays at the call
   *  site (the wizard's STEP_LABELS; checkout's two user steps). */
  steps: readonly string[];
  /** 0-based index of the current step (the wizard's `step` state). */
  currentStep: number;
  /**
   * Backward-navigation affordance. When provided, COMPLETED steps render as
   * real buttons (min-h-11 touch targets) that call this with the clicked
   * index; current/upcoming steps stay display-only — the guard is built in,
   * exactly the old wizard indicator's clickable-backward circles. Omit it
   * for a pure progress display (the checkout: its Back button owns nav).
   */
  onStepSelect?: (index: number) => void;
  /** Disables the clickable completed steps while a submit is in flight. */
  disabled?: boolean;
  /** Collapses step labels below sm — the 6-step wizard's verified
   *  numbers-only fit at 375px (the step count stays accessible via the
   *  header's "Step N of N" / the checkout's sr-only live line). */
  hideLabelsBelowSm?: boolean;
  /** Row classes from the call site (spacing, e.g. "mt-4"). */
  className?: string;
}

type StepState = "complete" | "current" | "upcoming";

function stepState(i: number, currentStep: number): StepState {
  if (i < currentStep) return "complete";
  if (i === currentStep) return "current";
  return "upcoming";
}

// Pill chrome per state (see the token notes in the file header).
const PILL_STATE: Record<StepState, string> = {
  complete: "bg-flame/15 text-flame-deep",
  current: "bg-flame-gradient text-white",
  upcoming: "bg-muted text-muted-foreground",
};

export function Stepper({
  steps,
  currentStep,
  onStepSelect,
  disabled = false,
  hideLabelsBelowSm = false,
  className,
}: StepperProps) {
  const interactive = typeof onStepSelect === "function";
  return (
    <ol className={cn("flex items-center", className)}>
      {steps.map((label, i) => {
        const state = stepState(i, currentStep);
        const isLast = i === steps.length - 1;
        // the old wizard's aria grammar, verbatim: the position, the label,
        // and the state read as one announced name
        const stepName = `Step ${i + 1}: ${label}${state === "complete" ? ", completed" : state === "current" ? ", current" : ""}`;
        const pill = (
          <span
            className={cn(
              "flex items-center gap-1.5 whitespace-nowrap rounded-md text-xs font-semibold",
              interactive ? "min-h-11 justify-center px-3" : "px-2.5 py-1.5",
              PILL_STATE[state]
            )}
          >
            {state === "complete" ? (
              <Check size={14} aria-hidden />
            ) : (
              <span className="font-bold tabular-nums">{i + 1}</span>
            )}
            {/* [R61 register/R63] AT hears completed state — the Check glyph is
                aria-hidden, so display-mode pills speak the status through this
                sr-only text (the interactive pills' aria-label already ends
                ", completed" and simply overrides it). */}
            {state === "complete" && <span className="sr-only">Complete</span>}
            <span className={cn(hideLabelsBelowSm && "hidden sm:block")}>{label}</span>
          </span>
        );
        return (
          <li
            key={label}
            className={cn("flex items-center", !isLast && "flex-1")}
            aria-current={state === "current" ? "step" : undefined}
          >
            {interactive ? (
              <button
                type="button"
                // back-guard: only COMPLETED steps navigate (the old
                // indicator's circles were clickable backward only)
                onClick={() => onStepSelect?.(i)}
                disabled={disabled || state !== "complete"}
                className="flex items-center rounded-md outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:cursor-default"
                aria-label={stepName}
              >
                {pill}
              </button>
            ) : (
              pill
            )}
            {!isLast && (
              <span
                className={cn("mx-2 h-px flex-1", state === "complete" ? "bg-flame" : "bg-border")}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
