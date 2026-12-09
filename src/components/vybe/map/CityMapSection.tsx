"use client";

// leaflet CSS must be imported for map panes/markers to render correctly; App
// Router allows global CSS imports inside client components (R15-C contract)
import "leaflet/dist/leaflet.css";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
// named imports (NOT a default L import): leaflet ships CJS and @types/leaflet
// exposes named exports, so this form typechecks and bundles cleanly
import { divIcon, latLngBounds, type LatLngBounds, type LatLngExpression } from "leaflet";
import { MapContainer, Marker, TileLayer, useMap } from "react-leaflet";
import { ChevronRight, LayoutGrid, List, Map as MapIcon, MapPin, RotateCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { CategoryIcon, CategoryPill, EmptyState, RatingStars, VybeImage, formatDuration, formatPrice } from "../bits";
import { CATEGORIES, CITIES } from "@/lib/constants";
import { useVybe } from "@/lib/store";
import { get } from "@/lib/api";
import type { ExperienceDTO } from "@/lib/types";
import { cn } from "@/lib/utils";

// Integration contract (DiscoverView lazy-mounts this file behind an
// IntersectionObserver with a same-height placeholder): the outermost block
// MUST keep exactly h-[420px] sm:h-[520px] so the chunk-load hand-off never
// shifts layout (CLS-safe). Controls therefore live INSIDE the fixed block,
// and the map/list content flexes in the remaining space.
const FOOTPRINT = "h-[420px] sm:h-[520px]";

// Select sentinel for the "no city filter" option ("" would collide with
// Radix's empty-value semantics, so use an unambiguous key)
const ANYWHERE = "__anywhere__";

// ---------- geometry (no hardcoded city coordinates anywhere: the distance
// center is always derived from the current results' mean lat/lng) ----------

/** Great-circle distance in km between two WGS84 points. */
function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// ---------- marker pins (inline SVG, no image assets / CDN icons) ----------

type PinVariant = "default" | "featured" | "selected";

// Tap-target fix: the visible teardrop is only 30x40 — under thumb minimum on
// its own. The DivIcon box is grown by PIN_HIT on every side and the SVG is
// bottom-centered inside it, so the teardrop tip still lands exactly on
// iconAnchor (SVG top-left stays at anchor - [15, 40]): pure geometry, no CSS
// override, no anchor drift, no pin redesign. Costs ~8px of overlap between
// neighbouring pins, which Leaflet resolves top-down.
const PIN_W = 30;
const PIN_H = 40;
const PIN_HIT = 8;

/**
 * Teardrop pin as an L.DivIcon. Colors come from CSS variables so the pins
 * follow light/dark tokens; "selected" scales slightly via transform-origin at
 * the tip so the anchor stays put. Hover-only transition is omitted under
 * prefers-reduced-motion.
 */
function pinIcon(variant: PinVariant): ReturnType<typeof divIcon> {
  const fill =
    variant === "default"
      ? "var(--foreground)"
      : variant === "featured"
        ? "var(--volt)"
        : "var(--flame)";
  const scale = variant === "selected" ? 1.18 : 1;
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return divIcon({
    className: "vybe-map-pin focus-visible:outline-2 focus-visible:outline-ring",
    html: `<div style="width:100%;height:100%;display:flex;align-items:flex-end;justify-content:center;"><svg width="${PIN_W}" height="${PIN_H}" viewBox="0 0 30 40" aria-hidden="true" focusable="false" style="display:block;transform:scale(${scale});transform-origin:50% 100%;filter:drop-shadow(0 2px 3px rgb(25 20 11 / 0.35));${reduced ? "" : "transition:transform 150ms ease;"}"><path d="M15 0C6.7 0 0 6.7 0 15c0 11.3 15 25 15 25s15-13.7 15-25C30 6.7 23.3 0 15 0z" fill="${fill}"/><circle cx="15" cy="15" r="5.5" fill="var(--background)"/></svg></div>`,
    iconSize: [PIN_W + PIN_HIT * 2, PIN_H + PIN_HIT * 2],
    iconAnchor: [PIN_W / 2 + PIN_HIT, PIN_H + PIN_HIT * 2],
  });
}

// ---------- map helper children (need the useMap() context) ----------

/**
 * Re-fits the view to the visible markers whenever the filtered set changes.
 * animate:false keeps this instant for reduced-motion users (and everyone
 * else — data changes are discrete events, not a animation showcase).
 */
function FitBounds({ bounds, single }: { bounds: LatLngBounds | null; single: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (!bounds) return;
    map.fitBounds(bounds, { animate: false, padding: [40, 40], maxZoom: single ? 14 : 16 });
  }, [bounds, single, map]);
  return null;
}

/**
 * Leaflet only auto-invalidates on window resize; the controls bar reflows the
 * flex column (distance row appears/disappears, wraps on mobile) without a
 * window resize, so observe the container directly.
 */
function SizeInvalidator() {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [map]);
  return null;
}

// ---------- presentational subcomponents ----------

function ViewToggleButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-ring",
        active ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"
      )}
    >
      {icon}
      {label}
    </button>
  );
}

/**
 * [P1-c] the map's category row now renders the canonical CategoryPill (the
 * discover FilterBar's own chip, shared from bits.tsx) instead of a locally
 * restyled duplicate — one category-chip pattern app-wide. The state stays
 * map-local: this section fetches its own data (see the integration contract
 * above), so the pills commit to the local city/category filters exactly as
 * the old FilterChip did.
 */

/**
 * Selected-listing card. Desktop: absolute overlay top-right INSIDE the map
 * (token overlay pattern: bg-background/95 backdrop-blur, border, no shadow).
 * Mobile: a static block docked below the map. Both placements share markup.
 */
function PreviewCard({
  exp,
  onOpen,
  onClose,
  className,
}: {
  exp: ExperienceDTO;
  onOpen: (id: string) => void;
  onClose?: () => void;
  className?: string;
}) {
  const img = exp.images[0] || "/favicon.svg";
  const urgent = exp.spotsLeftNext !== null && exp.spotsLeftNext !== undefined && exp.spotsLeftNext <= 3;
  return (
    <div className={className}>
      <div className="overflow-hidden rounded-2xl border border-border/40 bg-background/95 text-foreground backdrop-blur">
        <div className="relative aspect-[16/10] bg-muted">
          <VybeImage src={img} alt={exp.title} sizes="288px" />
          {urgent && (
            <span className="absolute bottom-2 start-2 rounded-full bg-flame-deep px-2 py-0.5 text-[11px] font-bold text-white dark:text-volt-ink">
              Only {exp.spotsLeftNext} left
            </span>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close preview of ${exp.title}`}
              className="absolute end-2 top-2 grid h-9 w-9 place-items-center rounded-full border border-border/40 bg-background/95 backdrop-blur transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X size={16} aria-hidden />
            </button>
          )}
        </div>
        <div className="p-3">
          <h3 className="text-sm font-bold leading-snug line-clamp-1">{exp.title}</h3>
          <div className="mt-1 flex items-center justify-between gap-2 text-sm text-muted-foreground">
            <span className="truncate">{exp.city}</span>
            <RatingStars rating={exp.rating} />
          </div>
          <p className="mt-1 text-sm">
            <span className="font-semibold">{formatPrice(exp.price)}</span>
            <span className="text-muted-foreground"> / person · {formatDuration(exp.durationMins)}</span>
          </p>
          <Button
            variant="flame"
            className="mt-2.5 h-11 w-full rounded-full"
            onClick={() => onOpen(exp.id)}
          >
            View experience
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Keyboard-accessible equivalent of a map pin: a full-width 44px+ row button
 * that opens the experience directly.
 */
function ListRow({
  exp,
  distKm,
  onOpen,
}: {
  exp: ExperienceDTO;
  distKm: number | null;
  onOpen: (id: string) => void;
}) {
  const img = exp.images[0] || "/favicon.svg";
  return (
    <button
      type="button"
      onClick={() => onOpen(exp.id)}
      aria-label={`${exp.title} · ${exp.city}, from ${formatPrice(exp.price)}`}
      className="flex w-full items-center gap-3 rounded-2xl p-2 text-start transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      <span className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-muted">
        <VybeImage src={img} alt="" sizes="64px" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold leading-snug line-clamp-1">{exp.title}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
          <span className="truncate">{exp.city}</span>
          <span aria-hidden>·</span>
          <RatingStars rating={exp.rating} />
          <span aria-hidden>·</span>
          <span className="whitespace-nowrap">{formatPrice(exp.price)}</span>
          {distKm !== null && (
            <>
              <span aria-hidden>·</span>
              <span className="whitespace-nowrap tabular-nums">
                {distKm < 10 ? distKm.toFixed(1) : Math.round(distKm)} km
              </span>
            </>
          )}
        </span>
      </span>
      <ChevronRight size={16} aria-hidden className="shrink-0 text-muted-foreground rtl:rotate-180" />
    </button>
  );
}

// ---------- main section ----------

export default function CityMapSection() {
  // data === null → first load (skeleton footprint, no MapContainer yet — this
  // prevents the gray-tile flash inside the skeleton). Filter refetches keep
  // the stale data mounted so tiles never flash between fetches.
  const [data, setData] = useState<ExperienceDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [city, setCity] = useState("");
  const [category, setCategory] = useState("");
  const [mode, setMode] = useState<"map" | "list">("map");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [distanceAny, setDistanceAny] = useState(true); // "Any" = no radius filter (honest default)
  const [radiusKm, setRadiusKm] = useState(10);
  const [announcement, setAnnouncement] = useState("");

  // R15-C store finding: there is NO openExp/openExperience action in the
  // store; the canonical way every surface opens a listing is
  // navigate({ name: "experience", id }) (hash router). Same as DiscoverView.
  const navigate = useVybe((s) => s.navigate);
  const openExp = useCallback((id: string) => navigate({ name: "experience", id }), [navigate]);

  // Fetch approved listings. get() takes no AbortSignal, so stale-response
  // protection uses a monotonically increasing token (same semantics as the
  // mounted-guard rails in DiscoverView: no stale setState, 15s api timeout).
  const loadToken = useRef(0);
  const load = useCallback(() => {
    const token = ++loadToken.current;
    setError(null);
    const params = new URLSearchParams({ limit: "100", sort: "trending" });
    if (city) params.set("city", city);
    if (category) params.set("category", category);
    get<ExperienceDTO[]>(`/api/experiences?${params.toString()}`)
      .then((rows) => {
        if (loadToken.current === token) setData(rows);
      })
      .catch((e: unknown) => {
        if (loadToken.current === token) {
          setError(e instanceof Error ? e.message : "Couldn't load the map");
        }
      });
  }, [city, category]);

  // initial load + refetch on filter change
  useEffect(() => {
    load();
  }, [load]);

  // Distance center: mean of the CURRENT (server-filtered) results — never a
  // hardcoded city coordinate.
  const center = useMemo<[number, number] | null>(() => {
    if (!data || data.length === 0) return null;
    let lat = 0;
    let lng = 0;
    for (const r of data) {
      lat += r.lat;
      lng += r.lng;
    }
    return [lat / data.length, lng / data.length];
  }, [data]);

  const distanceActive = !distanceAny && center !== null && data !== null && data.length >= 2;

  // Haversine radius filter around the results' center (memoized: no
  // per-render recomputation while the slider drags or markers re-render)
  const results = useMemo<ExperienceDTO[]>(() => {
    if (!data) return [];
    if (!distanceActive || !center) return data;
    return data.filter((r) => haversineKm(center[0], center[1], r.lat, r.lng) <= radiusKm);
  }, [data, distanceActive, center, radiusKm]);

  // List ordering: nearest-first when the distance filter is active, else the
  // API's trending order untouched.
  const listRows = useMemo<{ exp: ExperienceDTO; distKm: number | null }[]>(() => {
    if (!distanceActive || !center) return results.map((exp) => ({ exp, distKm: null }));
    return results
      .map((exp) => ({ exp, distKm: haversineKm(center[0], center[1], exp.lat, exp.lng) }))
      .sort((a, b) => a.distKm - b.distKm);
  }, [results, distanceActive, center]);

  const bounds = useMemo<LatLngBounds | null>(() => {
    const pts = results.map((r): LatLngExpression => [r.lat, r.lng]);
    return pts.length > 0 ? latLngBounds(pts) : null;
  }, [results]);

  // Drop a stale selection when its pin is filtered out
  useEffect(() => {
    if (selectedId && !results.some((r) => r.id === selectedId)) setSelectedId(null);
  }, [results, selectedId]);

  const selectListing = useCallback((exp: ExperienceDTO) => {
    setSelectedId(exp.id);
    setAnnouncement(`Showing ${exp.title}`);
  }, []);

  // Mobile UX: the docked preview card renders BELOW the map and usually sits
  // below the fold — tapping a pin looked like nothing happened. On narrow
  // viewports, bring the card into view whenever the selection changes.
  // Desktop (md+) uses the in-map overlay instead, so this never scrolls
  // there. Reduced-motion users get an instant jump (same matchMedia
  // convention as scrollToId in bits.tsx, replicated locally on purpose).
  const mobilePreviewRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selectedId || typeof window === "undefined") return;
    if (window.matchMedia("(min-width: 768px)").matches) return; // md+: overlay is on-screen
    const el = mobilePreviewRef.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
  }, [selectedId]);

  const clearFilters = useCallback(() => {
    setCity("");
    setCategory("");
    setDistanceAny(true);
    setRadiusKm(10);
  }, []);

  const selected = useMemo(
    () => results.find((r) => r.id === selectedId) ?? null,
    [results, selectedId]
  );

  // Markers rebuilt only when the visible set or selection changes (<=100)
  const markers = useMemo(
    () =>
      results.map((exp) => {
        const isSelected = exp.id === selectedId;
        const variant: PinVariant = isSelected ? "selected" : exp.featured ? "featured" : "default";
        return (
          <Marker
            key={exp.id}
            position={[exp.lat, exp.lng]}
            icon={pinIcon(variant)}
            title={exp.title}
            zIndexOffset={isSelected ? 1000 : exp.featured ? 200 : 0}
            eventHandlers={{ click: () => selectListing(exp) }}
          />
        );
      }),
    [results, selectedId, selectListing]
  );

  // ---- error: full-footprint EmptyState with Retry (controls need data) ----
  if (error !== null) {
    return (
      <div className={cn("flex rounded-2xl border border-border bg-muted", FOOTPRINT)}>
        <EmptyState
          className="m-auto max-w-md border-none bg-transparent"
          icon={MapPin}
          title="Couldn't load the map"
          body="The map data didn't come through. Check your connection and try again."
          action={
            <Button variant="outline" className="rounded-full" onClick={load}>
              <RotateCw size={16} aria-hidden /> Retry
            </Button>
          }
        />
      </div>
    );
  }

  // ---- first load: identical skeleton footprint (no MapContainer → no gray tiles)
  if (data === null) {
    return (
      <div className={cn("rounded-2xl border border-border bg-muted vybe-skeleton", FOOTPRINT)}>
        <p className="sr-only">Loading map</p>
      </div>
    );
  }

  return (
    // Fixed CLS-safe footprint; controls + content share it via flex column
    <div className={cn("flex flex-col rounded-2xl border border-border bg-muted p-2.5", FOOTPRINT)}>
      {/* minimal polite announcement for marker selection */}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {/* ---------- controls bar (compact gaps on mobile, 2 flex rows max) ---------- */}
      <div className="flex flex-wrap items-center gap-1.5 px-1 pb-2 sm:gap-2 sm:pb-2.5">
        <div
          role="group"
          aria-label="Switch between map and list view"
          className="flex items-center gap-1 rounded-full border border-border bg-card p-1"
        >
          {/* 44px touch targets (h-9 button + p-1 rail); Map is the default
              everywhere — this section IS map discovery, and the list is the
              accessible equivalent for keyboard/AT users on any viewport */}
          <ViewToggleButton
            active={mode === "map"}
            onClick={() => setMode("map")}
            icon={<MapIcon size={16} aria-hidden />}
            label="Map"
          />
          <ViewToggleButton
            active={mode === "list"}
            onClick={() => setMode("list")}
            icon={<List size={16} aria-hidden />}
            label="List"
          />
        </div>

        <Select
          value={city === "" ? ANYWHERE : city}
          onValueChange={(v) => setCity(v === ANYWHERE ? "" : v)}
        >
          <SelectTrigger
            aria-label="Filter by city"
            className="h-11 rounded-full bg-card text-sm ps-3"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANYWHERE}>Anywhere</SelectItem>
            {CITIES.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Distance radius around the results' own center; hidden entirely
            when fewer than 2 results (a center needs a spread to be honest) */}
        {data.length >= 2 && center && (
          <div className="ms-auto flex items-center gap-1.5 rounded-full border border-border bg-card px-2 py-1 sm:gap-2">
            <Slider
              aria-label="Maximum distance from the center of the results, in kilometers"
              className="w-20 sm:w-28"
              min={1}
              max={50}
              step={1}
              value={[radiusKm]}
              disabled={distanceAny}
              onValueChange={(v) => setRadiusKm(v[0] ?? radiusKm)}
            />
            <span className="w-12 text-sm font-semibold tabular-nums sm:w-14">
              {distanceAny ? "Any" : `${radiusKm} km`}
            </span>
            <button
              type="button"
              aria-pressed={distanceAny}
              aria-label="No distance limit"
              onClick={() => setDistanceAny((v) => !v)}
              className={cn(
                "inline-flex h-8 items-center rounded-full border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                distanceAny
                  ? "border-foreground bg-foreground text-background"
                  : "border-border text-muted-foreground hover:text-foreground"
              )}
            >
              No limit
            </button>
          </div>
        )}
      </div>

      {/* ---------- category chips (the canonical CategoryPill pattern — the
          discover FilterBar's own chip; state stays map-local) ---------- */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-1 pb-2 sm:pb-2.5">
        <CategoryPill
          active={category === ""}
          onClick={() => setCategory("")}
          label="All"
          icon={<LayoutGrid size={14} aria-hidden />}
        />
        {CATEGORIES.map((c) => (
          <CategoryPill
            key={c.key}
            active={category === c.key}
            onClick={() => setCategory(c.key)}
            label={c.label}
            icon={<CategoryIcon categoryKey={c.key} size={14} aria-hidden />}
          />
        ))}
      </div>

      {/* ---------- content ---------- */}
      {results.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto vybe-scroll p-2">
          <EmptyState
            className="m-auto max-w-md border-none bg-transparent"
            icon={MapPin}
            title="No pins here yet"
            body="Try another city or widen the distance to see more experiences."
            action={
              <Button variant="outline" className="rounded-full" onClick={clearFilters}>
                Clear map filters
              </Button>
            }
          />
        </div>
      ) : mode === "map" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* isolate + z-0 contain leaflet's high z-index panes so the preview
              overlay (plain z-10 sibling) reliably paints above the map */}
          <div className="relative z-0 isolate min-h-0 flex-1 overflow-hidden rounded-2xl">
            <MapContainer
              className="h-full w-full"
              center={center ?? [20, 0]}
              zoom={11}
              minZoom={2}
              maxZoom={18}
              scrollWheelZoom={false}
              zoomControl
              attributionControl
            >
              {/* OSM usage policy requires visible attribution — never remove */}
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <FitBounds bounds={bounds} single={results.length === 1} />
              <SizeInvalidator />
              {markers}
            </MapContainer>

            {/* desktop: floating preview overlay inside the map */}
            {selected && (
              <PreviewCard
                exp={selected}
                onOpen={openExp}
                onClose={() => setSelectedId(null)}
                className="absolute end-3 top-3 z-10 hidden w-72 md:block"
              />
            )}
          </div>

          {/* mobile: preview docked below the map (same shared card); the
              wrapper is the scrollIntoView target for pin taps above */}
          {selected && (
            <div ref={mobilePreviewRef} className="mt-2.5 shrink-0 md:hidden">
              <PreviewCard exp={selected} onOpen={openExp} />
            </div>
          )}
        </div>
      ) : (
        // list: the map's accessible twin (keyboard users get every listing)
        <div className="vybe-scroll min-h-0 flex-1 overflow-y-auto rounded-2xl border border-border/60 bg-card p-1.5">
          <div className="flex flex-col gap-0.5">
            {listRows.map(({ exp, distKm }) => (
              <ListRow key={exp.id} exp={exp} distKm={distKm} onOpen={openExp} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
