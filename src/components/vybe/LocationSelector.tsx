"use client";

import { useState } from "react";
import { Globe2, MapPin } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { CITIES } from "@/lib/constants";
import { cn } from "@/lib/utils";

/**
 * City choice list shared by the hero SearchBar popover and the results
 * FilterBar facet (R24): `topCities` (real demand counts from /api/meta)
 * lead the list, sorted by count desc; any constant CITIES entry the payload
 * did not rank keeps its default position after them. Dumb component — the
 * parent decides whether a pick also closes its surface.
 */
export function CityChoices({
  value,
  onChange,
  topCities,
}: {
  value: string;
  onChange: (city: string) => void;
  topCities?: { city: string; count: number }[];
}) {
  const ordered = (() => {
    const ranked = [...(topCities ?? [])]
      .sort((a, b) => b.count - a.count)
      .map((c) => c.city)
      .filter((c) => CITIES.includes(c));
    return [...ranked, ...CITIES.filter((c) => !ranked.includes(c))];
  })();

  return (
    <div className="max-h-72 overflow-y-auto vybe-scroll">
      <ChoiceRow
        active={!value}
        onClick={() => onChange("")}
        icon={<Globe2 size={15} className="text-primary" aria-hidden />}
        label="Anywhere"
      />
      {ordered.map((city) => (
        <ChoiceRow
          key={city}
          active={value === city}
          onClick={() => onChange(city)}
          icon={<MapPin size={15} className="text-primary" aria-hidden />}
          label={city}
        />
      ))}
    </div>
  );
}

/**
 * City picker for the hero SearchBar. `topCities` (real demand counts from
 * /api/meta) lead the list via CityChoices; a pick updates the draft and
 * closes the popover (the SearchBar commits on submit).
 */
export function LocationSelector({
  value,
  onChange,
  topCities,
}: {
  value: string;
  onChange: (city: string) => void;
  topCities?: { city: string; count: number }[];
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="h-8 min-h-11 lg:min-h-8 w-full justify-start gap-1.5 px-0 text-sm font-semibold text-foreground hover:bg-transparent"
          aria-label={value ? `Change city, currently ${value}` : "Change city, currently anywhere"}
        >
          <MapPin size={15} className="text-primary" aria-hidden />
          <span className="truncate">{value || "Anywhere"}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 rounded-2xl p-2">
        <p className="px-2 pb-1 pt-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">
          Where to?
        </p>
        <CityChoices
          value={value}
          onChange={(city) => {
            onChange(city);
            setOpen(false);
          }}
          topCities={topCities}
        />
      </PopoverContent>
    </Popover>
  );
}

function ChoiceRow({
  active,
  onClick,
  label,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "mt-0.5 flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-start text-sm font-semibold transition",
        active
          ? "bg-accent text-accent-foreground"
          : "hover:bg-accent/60 hover:text-accent-foreground"
      )}
    >
      {icon}
      {label}
    </button>
  );
}
