"use client";

import { useState, useRef } from "react";
import { Minus, Plus, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useVybe } from "@/lib/store";
import { scrollExploreWhenReady } from "./bits";
import { LocationSelector } from "./LocationSelector";
import { DatePickerField } from "./DatePickerField";

/**
 * [P1-c] THE canonical search bar (R44 "one search system"): Where / When /
 * Who (guests) — [R48-a] the Airbnb-verified three-input pattern (checked on
 * airbnb.com stays + /experiences this session): intent is expressed via the
 * category chips below and the desktop typeahead palette, NOT a hero "What"
 * free-text input. The three fields are a local DRAFT — they only commit to
 * the store's search filters on submit, so editing never live-filters the
 * grid below before the guest has finished thinking. Fields stack on mobile,
 * join into one bar from md. `query` (ex-What) is owned by the desktop palette —
 * a hero submit merge-commits city/date/guests and never touches it.
 */
export function SearchBar({ topCities }: { topCities?: { city: string; count: number }[] }) {
  const setSearch = useVybe((s) => s.setSearch);
  const navigate = useVybe((s) => s.navigate);
  const viewName = useVybe((s) => s.view.name);
  const committed = useVybe((s) => s.search);
  // initialize drafts from the current filters so a returning search state is
  // reflected (read once — the draft intentionally detaches until submit)
  const [city, setCity] = useState(() => committed.city);
  const [date, setDate] = useState(() => committed.date);
  const [guests, setGuests] = useState(() => committed.guests);
  // [R23] two-way sync: when another surface (nav search, filter panel, reset)
  // commits to the store, re-align the hero drafts so every search surface
  // tells the same story — previously the hero kept showing a dead query and a
  // hero submit silently overwrote the committed one. Render-time adjustment,
  // same pattern as the old MobileTopSearch bar (Navbar). The guard: while the
  // guest is actively editing inside this form, external commits (e.g. the
  // filter panel's slider fires setSearch on every drag tick) must NOT wipe
  // their uncommitted draft — last explicit edit wins; sync resumes on blur.
  const [prevCommitted, setPrevCommitted] = useState(committed);
  const rootRef = useRef<HTMLFormElement>(null);
  const editingRef = useRef(false);
  if (prevCommitted !== committed && !editingRef.current) {
    setPrevCommitted(committed);
    setCity(committed.city);
    setDate(committed.date);
    setGuests(committed.guests);
  }

  return (
    <form
      id="hero-search"
      ref={rootRef}
      onFocusCapture={() => {
        editingRef.current = true;
      }}
      onBlurCapture={(e) => {
        // only treat focus as left when it actually left the form
        if (!rootRef.current?.contains(e.relatedTarget as Node)) editingRef.current = false;
      }}
      onSubmit={(e) => {
        e.preventDefault();
        // [R48-a] merge-commit: `query` is deliberately NOT in the patch — the
        // desktop palette owns it (one search system, merge semantics), so a
        // hero submit can change Where/When/Who without silently dropping a
        // committed query it no longer displays.
        setSearch({ city, date, guests });
        // [P1-c] canonical-anywhere contract: when this bar is mounted off
        // discover (the mobile top search), a submit also lands on the results
        // view — replace-mode navigation, the exact contract the old
        // MobileTopSearch form had — then hunts for the grid, which mounts a
        // frame after the navigation.
        if (viewName !== "discover") navigate({ name: "discover" }, false);
        scrollExploreWhenReady();
      }}
      className="rounded-2xl border border-border bg-card p-2 shadow-rest dark:border-white/15"
      role="search"
      aria-label="Search experiences"
    >
      <div className="grid grid-cols-2 gap-x-1 gap-y-0.5 md:flex md:flex-row md:items-stretch md:gap-1">
        <div className="col-span-2 min-w-0 flex-1 px-3 py-1.5 md:py-2">
          <span className="mb-0.5 block text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Where
          </span>
          <LocationSelector value={city} onChange={setCity} topCities={topCities} />
        </div>
        <div className="min-w-0 px-3 py-1.5 md:w-[190px] md:border-s md:border-border/70 md:py-2 md:ps-4">
          <span className="mb-0.5 block text-xs font-bold uppercase tracking-wide text-muted-foreground">
            When
          </span>
          <DatePickerField value={date} onChange={setDate} />
        </div>
        {/* [R48-a] Who — replaces the What free-text input (Airbnb pattern).
            Inline stepper, 0 = "Any"; caps mirror real listing party sizes.
            Steppers share the sibling fields' hit-area convention: 44×44 on
            mobile (min-h-11), compact on lg with the full 44px width target. */}
        <div className="min-w-0 flex-1 border-s border-border/70 py-1.5 ps-3 pe-1 sm:px-3 sm:ps-4 md:w-[210px] md:py-2">
          <span className="mb-0.5 block text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Who
          </span>
          <div className="flex items-center gap-1" role="group" aria-label="Guests">
            <Button
              type="button"
              variant="ghost"
              aria-label="Remove guest"
              disabled={guests <= 0}
              onClick={() => setGuests(guests - 1)}
              className="h-8 min-h-9 md:min-h-8 w-8 shrink-0 md:w-11 rounded-full px-0 text-muted-foreground"
            >
              <Minus size={16} aria-hidden />
            </Button>
            <span
              className="flex min-w-0 items-center justify-center md:flex-1 gap-1.5 text-sm font-semibold text-foreground"
              aria-live="polite"
            >
              <Users size={15} className="hidden shrink-0 text-primary sm:block" aria-hidden />
              <span className="truncate">
                {guests > 0 ? `${guests} guest${guests === 1 ? "" : "s"}` : "Any"}
              </span>
            </span>
            <Button
              type="button"
              variant="ghost"
              aria-label="Add guest"
              disabled={guests >= 12}
              onClick={() => setGuests(guests + 1)}
              className="h-8 min-h-9 md:min-h-8 w-8 shrink-0 md:w-11 rounded-full px-0 text-muted-foreground"
            >
              <Plus size={16} aria-hidden />
            </Button>
          </div>
        </div>
        <div className="col-span-2 flex items-center px-1 pb-1 pt-1 md:py-1 md:pb-0 md:ps-2">
          <Button
            type="submit"
            variant="flame"
            className="h-11 w-full gap-2 rounded-xl px-6 font-bold md:w-auto md:rounded-full"
          >
            <Search size={16} aria-hidden /> Search
          </Button>
        </div>
      </div>
    </form>
  );
}
