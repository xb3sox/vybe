"use client";

import { useId, useState } from "react";
import { CalendarDays } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

// local (not UTC) YYYY-MM-DD — the exact format the store's `date` field expects
export function toISODate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

type PresetId = "any" | "today" | "tomorrow" | "weekend" | "pick";

/**
 * Human label for a committed local date ("" = "Any date") — shared by the
 * hero trigger and the results filter chip (R24). "This weekend" maps to the
 * upcoming Saturday (today when it already is Sat/Sun) — the honest
 * single-day translation of a weekend intent, since the store's `date`
 * filters one local day.
 */
export function dateLabel(value: string): string {
  if (!value) return "Any date";
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  const dow = today.getDay();
  const weekend = new Date();
  weekend.setDate(today.getDate() + (dow === 6 || dow === 0 ? 0 : 6 - dow));
  if (value === toISODate(today)) return "Today";
  if (value === toISODate(tomorrow)) return "Tomorrow";
  if (value === toISODate(weekend)) return "This weekend";
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? "Any date"
    : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/**
 * Preset rows (Any / Today / Tomorrow / This weekend / Pick a date) shared by
 * the hero SearchBar popover and the results FilterBar facet (R24). "Pick a
 * date" reveals the native <input type="date">: zero new dependencies and
 * every platform gets its own accessible, mobile-native calendar UX. Dumb
 * component — the parent decides whether a choice also closes its surface.
 */
export function DateChoices({
  value,
  onChange,
}: {
  value: string;
  onChange: (date: string) => void;
}) {
  const inputId = useId();
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  const dow = today.getDay();
  const weekend = new Date();
  weekend.setDate(today.getDate() + (dow === 6 || dow === 0 ? 0 : 6 - dow));

  const active: PresetId =
    value === ""
      ? "any"
      : value === toISODate(today)
        ? "today"
        : value === toISODate(tomorrow)
          ? "tomorrow"
          : value === toISODate(weekend)
            ? "weekend"
            : "pick";
  // surfaces mount this fresh per open (popover/sheet content unmounts on
  // close), so the picker reveal resets with it — a custom date re-reveals
  // the native input on the next open
  const [pickRevealed, setPickRevealed] = useState(active === "pick");

  const rows: { id: PresetId; label: string; apply: () => void }[] = [
    { id: "any", label: "Any date", apply: () => onChange("") },
    { id: "today", label: "Today", apply: () => onChange(toISODate(today)) },
    { id: "tomorrow", label: "Tomorrow", apply: () => onChange(toISODate(tomorrow)) },
    { id: "weekend", label: "This weekend", apply: () => onChange(toISODate(weekend)) },
    { id: "pick", label: "Pick a date", apply: () => setPickRevealed(true) },
  ];

  return (
    <div className="grid">
      {rows.map((r) => (
        <button
          key={r.id}
          type="button"
          onClick={r.apply}
          aria-pressed={active === r.id}
          className={cn(
            "mt-0.5 flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-start text-sm font-semibold transition",
            active === r.id
              ? "bg-accent text-accent-foreground"
              : "hover:bg-accent/60 hover:text-accent-foreground"
          )}
        >
          {r.label}
        </button>
      ))}
      {pickRevealed && (
        <div className="border-t border-border/60 p-2 pt-2.5">
          <label
            htmlFor={inputId}
            className="mb-1 block text-xs font-bold uppercase tracking-wide text-muted-foreground"
          >
            Pick a date
          </label>
          <Input
            id={inputId}
            type="date"
            min={toISODate(today)}
            value={active === "pick" ? value : ""}
            onChange={(e) => {
              if (e.target.value) onChange(e.target.value);
            }}
            className="rounded-xl"
          />
        </div>
      )}
    </div>
  );
}

/**
 * Date picker for the hero SearchBar: preset rows via DateChoices, committed
 * immediately to the draft (the SearchBar commits on submit).
 */
export function DatePickerField({
  value,
  onChange,
}: {
  value: string;
  onChange: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="h-8 min-h-11 lg:min-h-8 w-full justify-start gap-1.5 px-0 text-sm font-semibold text-foreground hover:bg-transparent"
          aria-label={value ? `Change date, currently ${dateLabel(value)}` : "Change date, currently any date"}
        >
          <CalendarDays size={15} className="text-primary" aria-hidden />
          <span className="truncate">{dateLabel(value)}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 rounded-2xl p-2">
        <DateChoices
          value={value}
          onChange={(d) => {
            onChange(d);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
