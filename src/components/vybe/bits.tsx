"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import {
  Building2,
  Camera,
  ChefHat,
  Coffee,
  Compass,
  Flame,
  Flower2,
  Footprints,
  Globe,
  Hammer,
  Heart,
  ImageOff,
  Landmark,
  Leaf,
  Loader2,
  Lock,
  MoonStar,
  Mountain,
  Music,
  Palette,
  PartyPopper,
  PersonStanding,
  Piano,
  RefreshCw,
  RotateCw,
  Shapes,
  Sparkles,
  SprayCan,
  Star,
  Tag,
  UtensilsCrossed,
  Waves,
  Wine,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CATEGORY_LABELS } from "@/lib/constants";
import { useVybe } from "@/lib/store";

// ---------- status & identity tokens (E-4/E-6/E-7: defined once, reused everywhere) ----------

const STATUS_TONES: Record<string, string> = {
  PENDING: "warning",
  PENDING_REVIEW: "warning",
  APPROVED: "success",
  CONFIRMED: "success",
  PAID: "success",
  ACTIVE: "success",
  OPEN: "warning",
  RESOLVED: "success",
  REJECTED: "destructive",
  FAILED: "destructive",
  SUSPENDED: "destructive",
  PAUSED: "muted",
  CANCELLED: "muted",
  DISMISSED: "muted",
  COMPLETED: "muted",
};

const TONE_CLASSES: Record<string, string> = {
  warning:
    "bg-[color-mix(in_srgb,var(--warning)_14%,transparent)] text-[var(--warning-strong)]",
  success:
    "bg-[color-mix(in_srgb,var(--success)_14%,transparent)] text-[var(--success-strong)]",
  destructive: "bg-destructive/10 text-[var(--destructive-strong)]",
  muted: "bg-muted text-muted-foreground",
  accent: "bg-accent text-accent-foreground",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const tone = TONE_CLASSES[STATUS_TONES[status] ?? "muted"];
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide",
        tone,
        className
      )}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

const IDENTITY_CLASSES: Record<string, string> = {
  HOST: "bg-muted text-foreground",
  // [R25] text-biz on its 15% tint was 3.35:1 at 11px — text-biz-strong is the
  // AA-passing light-mode shade (dark mode maps the strong token to the lifted base)
  BUSINESS: "bg-biz/15 text-biz-strong",
  ADMIN: "bg-ink text-background",
};

export function IdentityBadge({ role, className }: { role: string; className?: string }) {
  const key = role.toUpperCase();
  const label = role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold",
        IDENTITY_CLASSES[key] ?? "bg-muted text-muted-foreground",
        className
      )}
    >
      {label}
    </span>
  );
}

export function CountBadge({ count, className }: { count: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-grid h-4.5 min-w-4.5 place-items-center rounded-full bg-flame-gradient px-1 text-[11px] font-bold text-white",
        className
      )}
    >
      {count}
    </span>
  );
}

// ---------- page scaffolding primitives ----------

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  className,
  variant,
}: {
  icon?: LucideIcon;
  title?: string;
  body?: string;
  action?: React.ReactNode;
  className?: string;
  variant?: "retry";
}) {
  // variant="retry": connection-failure card (RotateCw icon + friendlier copy).
  // Explicit icon/title/body still win, so specific callers stay specific; the
  // action slot renders the retry button.
  const retry = variant === "retry";
  const ResolvedIcon = Icon ?? (retry ? RotateCw : undefined);
  const resolvedTitle = title ?? (retry ? "Check your connection" : "");
  const resolvedBody = body ?? (retry ? "We couldn't load this. Give it another go." : undefined);
  return (
    <div
      className={cn(
        "rounded-3xl border border-dashed border-border bg-card p-10 text-center sm:p-14",
        className
      )}
    >
      {ResolvedIcon && (
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-muted text-muted-foreground">
          <ResolvedIcon size={26} aria-hidden />
        </span>
      )}
      <h3 className="mt-4 font-display text-xl font-bold">{resolvedTitle}</h3>
      {resolvedBody && <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted-foreground">{resolvedBody}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

// ---------- resilience primitives (E-9 / F-5) ----------

const MEDIA_RATIO = {
  card: "aspect-card",
  hero: "aspect-hero",
  square: "aspect-square",
} as const;

/** The ONE photo frame: aspect-card (4/3) | aspect-hero (3/2) | aspect-square.
 * Fills its box with VybeImage (object-cover). `scrim` adds a bottom gradient for
 * overlaid labels; extra children are positioned over the photo. */
export function MediaFrame({
  src,
  alt,
  ratio = "card",
  rounded = "rounded-2xl",
  scrim = false,
  sizes,
  priority,
  className,
  imageClassName,
  children,
}: {
  src: string;
  alt: string;
  ratio?: keyof typeof MEDIA_RATIO;
  rounded?: string;
  scrim?: boolean;
  sizes?: string;
  priority?: boolean;
  className?: string;
  imageClassName?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("relative overflow-hidden bg-muted", MEDIA_RATIO[ratio], rounded, className)}>
      <VybeImage src={src} alt={alt} sizes={sizes} priority={priority} className={imageClassName} />
      {scrim && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-linear-to-t from-black/60 to-transparent"
        />
      )}
      {children}
    </div>
  );
}

export function VybeImage({
  src,
  alt,
  className,
  sizes,
  priority,
}: {
  src: string;
  alt: string;
  className?: string;
  sizes?: string;
  priority?: boolean;
}) {
  // Two-stage fallback [R23-A2]: a transient _next/image optimizer hiccup (cold
  // cache, upstream blip) must not permanently break a card. Stage 1 = normal
  // optimized render; on error retry the raw URL unoptimized; only if the raw
  // source itself fails do we show the broken-image state.
  const [stage, setStage] = useState<0 | 1 | 2>(0);
  useEffect(() => {
    setStage(0);
  }, [src]);

  if (stage === 2) {
    // [R60-B] terminal broken-image state: keep the tile's exact geometry.
    // The live stages render fill-based <Image> inside the caller's relative
    // wrapper, so the placeholder must be absolute inset-0 — the old
    // static-flow div collapsed to one line tall inside those callers.
    // vybe-skeleton is deliberately gone: the shimmer reads as perpetual
    // loading, but this state is permanent. An honest muted tile with a
    // centered glyph and the unavailability folded into the accessible
    // name (RV-N1 — role="img" children are presentational, so the old
    // sr-only span was inert to AT).
    return (
      <div
        className={cn(
          "absolute inset-0 grid place-items-center bg-linear-to-br from-flame/15 via-muted to-sand",
          className,
        )}
        role="img"
        aria-label={alt ? `${alt} — photo unavailable` : "Photo unavailable"}
      >
        <span className="grid size-10 place-items-center rounded-full border border-border/40 bg-background/60">
          <ImageOff size={18} className="text-muted-foreground" aria-hidden />
        </span>
      </div>
    );
  }

  if (stage === 1) {
    // raw <img> rescue: skips the optimizer entirely (next/image unoptimized)
    return (
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        priority={priority}
        unoptimized
        onError={() => setStage(2)}
        className={cn("object-cover", className)}
      />
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      onError={() => setStage(1)}
      className={cn("object-cover", className)}
    />
  );
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error("VYBE ErrorBoundary caught:", error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
          <div className="rounded-3xl border border-dashed border-border bg-card p-10 text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-flame-gradient">
              <RefreshCw size={24} className="text-white" aria-hidden />
            </span>
            <h2 className="mt-4 font-display text-2xl font-bold">Something glitched</h2>
            <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
              This part of the page hit a snag. A quick reload usually sorts it out.
            </p>
            <Button variant="flame" className="mt-5 rounded-full px-6" onClick={() => window.location.reload()}>
              Reload
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ---------- brand palette (E-12: single source in @/lib/avatar-palette) ----------

export { AVATAR_COLORS } from "@/lib/avatar-palette";

// ---------- small display atoms ----------

export function RatingStars({
  rating,
  size = 14,
  className,
}: {
  rating: number;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={cn("inline-flex items-center gap-0.5", className)}
      aria-label={rating > 0 ? `Rated ${rating} out of 5` : "New listing, no ratings yet"}
    >
      <Star size={size} className="fill-star text-star" strokeWidth={0} />
      <span className="text-xs font-semibold">{rating > 0 ? rating.toFixed(1) : "New"}</span>
    </span>
  );
}

const ICONS: Record<string, React.ComponentType<{ size?: number; className?: string; style?: React.CSSProperties }>> = {
  UtensilsCrossed,
  Palette,
  Mountain,
  Sparkles,
  MoonStar,
  Music,
  Hammer,
  Building2,
  Compass,
};

// [R23] category accents are tokenized per theme (--cat-* in globals.css with
// .dark overrides) instead of raw hex inline styles, so chips/icons adapt to
// dark mode like every other semantic color.
export function categoryColorVar(categoryKey: string): string {
  return `var(--cat-${categoryKey}, var(--flame))`;
}

// [R25] text-bearing surfaces (CategoryChip) use the light-mode strong
// variants: the base accents failed AA as small text on white (1.81–3.55:1);
// the -strong tokens restore ≥4.5:1 while icons keep the vibrant base.
export function categoryTextColorVar(categoryKey: string): string {
  return `var(--cat-${categoryKey}-strong, var(--cat-${categoryKey}, var(--flame)))`;
}

export function CategoryIcon({
  categoryKey,
  size = 18,
  className,
  ...rest
}: {
  categoryKey: string;
  size?: number;
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
}) {
  const map: Record<string, string> = {
    food: "UtensilsCrossed",
    arts: "Palette",
    adventure: "Mountain",
    wellness: "Sparkles",
    nightlife: "MoonStar",
    music: "Music",
    learn: "Hammer",
    city: "Building2",
  };
  const Icon = ICONS[map[categoryKey] || "Compass"] || Compass;
  return (
    <Icon
      size={size}
      className={className}
      style={{ color: categoryColorVar(categoryKey) }}
      {...rest}
    />
  );
}

export function CategoryChip({ categoryKey, className }: { categoryKey: string; className?: string }) {
  // category hue lives on the small icon only; the chip itself is neutral
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold text-foreground",
        className
      )}
    >
      <CategoryIcon categoryKey={categoryKey} size={14} />
      {CATEGORY_LABELS[categoryKey] || categoryKey}
    </span>
  );
}

// [P1-c] canonical category pill — the FilterBar row's own component, housed
// with the shared primitives so every surface that needs category chips (the
// discover FilterBar, the city map's chip row) renders the ONE pattern instead
// of restyling a local duplicate. Dumb component: the parent owns the state.
export function CategoryPill({
  active, onClick, label, icon,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        // R44: inactive pills quieted (Airbnb category-row pattern): medium
        // 13px label, no bold — the active pill stays the single strong
        // element; hit targets and aria-pressed unchanged
        "flex min-h-11 lg:min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-4 py-2 text-[13px] font-medium transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        active
          ? ACTIVE_CHIP
          : "border-input bg-card text-muted-foreground hover:border-primary/60 hover:text-foreground"
      )}
      aria-pressed={active}
    >
      {icon}
      {label}
    </button>
  );
}

/** The ONE active/selected chip treatment (category pills, filter pills, Map/List
 * segment, "No limit"): flame fill + white text, identical in light and dark.
 * Pair with `border` + a neutral inactive style. */
export const ACTIVE_CHIP = "border-transparent bg-flame-gradient text-white";

/** The ONE volt marker in the product: the "Featured" badge. Same style on
 * photos, rows and dashboards (volt is theme-invariant, so it reads in both). */
export function FeaturedBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full bg-volt px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-volt-ink",
        className
      )}
    >
      Featured
    </span>
  );
}

// [R23-P2-3] honest personalization: the underlying score is a heuristic, so
// presenting it as a pseudo-precise "87% match" fabricated-looking precision.
// Tiers keep the signal without the fake number.
// R44: restyled to the quiet ink chip (the Featured-pill language) — the volt
// pop belonged to CTAs/energy, not metadata; the signal and tiers are unchanged.
export function MatchBadge({ match, className }: { match: number; className?: string }) {
  if (match < 60) return null;
  const label = match >= 84 ? "Great vibe match" : "Vibe match";
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full bg-foreground px-2 py-0.5 text-[11px] font-bold text-background",
        className
      )}
    >
      {label}
    </span>
  );
}

// ---------- formatting helpers ----------

// Currency model [R23]: guest-facing DISPLAY is SAR; stored data, wire input,
// and charges stay USD-canonical (tested invariant — see api.test.ts "Cent
// Precision"). The Saudi riyal is officially pegged to the US dollar at
// 3.75 SAR/USD (SAMA fixed rate, stable since 1986), so ×3.75 is a sourced
// fact, not an invented rate. The conversion is linear, so line items sum
// consistently (card price → subtotal → total): the reachable price space
// (USD unit prices × guests + a 12%-of-subtotal fee, each rounded at display
// only) was brute-force-verified drift-free — subtotal + fee always equals
// total exactly in SAR.
// Where the actual charge currency matters (checkout decision point, payment
// receipt) callers must show the USD figure explicitly via formatUsd.
export const SAR_PER_USD = 3.75;

function sar(n: number): string {
  // Intl grouping for thousands; keep the trailing-zero trim rule (A5-4):
  // integers render without decimals ("SAR 1,200"), fractions with exactly
  // two ("SAR 1,344.36")
  return n % 1 === 0
    ? n.toLocaleString("en-US")
    : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Guest-facing unit price, displayed in SAR (converted from USD at the peg). */
export function formatPrice(n: number): string {
  return `SAR ${sar(n * SAR_PER_USD)}`;
}

/** Guest-facing money amount (totals, refunds, fees), displayed in SAR. */
export function formatMoney(n: number): string {
  return `SAR ${sar(n * SAR_PER_USD)}`;
}

/** The USD figure itself — used where the actual charge/payout currency matters. */
export function formatUsd(n: number): string {
  return n % 1 === 0
    ? `$${n.toLocaleString("en-US")}`
    : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** [R23] shared busy spinner — one motion pattern for every inline busy state
    (auth submit, cancels, saves) instead of ad-hoc text swaps or rings. */
export function Spinner({ size = 15, className }: { size?: number; className?: string }) {
  return (
    <Loader2
      size={size}
      className={cn("inline shrink-0 animate-spin", className)}
      aria-hidden
    />
  );
}

export function formatDuration(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatDateLong(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// [R58/P2#10] shared short-date helper — month/day/year; kills the inline
// toLocaleDateString dupes in host/admin dashboards (the R50 date-format
// standardization audit)
export function formatDateShort(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// ---------- shared interaction helpers ----------

// smooth-scroll to an element by id; downgrades to behavior:"auto" under
// prefers-reduced-motion and no-ops on the server or when the id is absent
export function scrollToId(id: string) {
  if (typeof document === "undefined") return;
  const el = document.getElementById(id);
  if (!el) return;
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
}

// [P1-c] shared search-commit contract: a submit that lands the user on the
// results grid must bring the grid into view, but the discover view commits a
// frame after the store write (and mounts a frame after a navigation), so
// hunt briefly for #explore before scrolling (scrollToId no-ops while the
// anchor is absent). Extracted from Navbar (R23) so the canonical SearchBar
// and the navbar instant search share the exact same behavior.
export function scrollExploreWhenReady() {
  let tries = 0;
  const hunt = () => {
    if (document.getElementById("explore")) scrollToId("explore");
    else if (++tries < 20) requestAnimationFrame(hunt);
  };
  requestAnimationFrame(hunt);
}

// [C-F13] roving-tabindex helper for radiogroups: returns the adjacent option
// index for an arrow-key press (or -1 for any other key), clamped to the group
export function adjacentRadioIndex(key: string, current: number, count: number): number {
  const delta =
    key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  if (!delta) return -1;
  return Math.min(count - 1, Math.max(0, current + delta));
}

// shared sign-in gate for auth-only views (wishlist, trips, messages): the
// optional continue action replays after login so the user lands where they
// were headed (J1-2)
export function SignInPrompt({
  title,
  message,
  continueAction,
}: {
  title: string;
  message: string;
  continueAction?: () => void;
}) {
  // per-field selectors (Navbar convention): the prompt must not re-render on
  // unrelated store writes (e.g. badge polls); both are stable actions
  const requireAuth = useVybe((s) => s.requireAuth);
  const openAuth = useVybe((s) => s.openAuth);
  // Round-4 [C-F4]: "Join VYBE" is a registration entry: requireAuth always
  // opens login mode, so stage its continuation and re-open in register mode
  const join = () => {
    if (!requireAuth(null, continueAction)) openAuth("register");
  };
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="rounded-3xl border border-dashed border-border bg-card p-14 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-accent text-accent-foreground">
          <Lock size={24} />
        </span>
        <h1 className="mt-4 font-display text-2xl font-bold">{title}</h1>
        <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted-foreground">{message}</p>
        <div className="mt-5 flex items-center justify-center gap-2">
          <Button variant="flame" className="rounded-full" onClick={join}>
            Join VYBE
          </Button>
          <Button variant="outline" className="rounded-full" onClick={() => requireAuth(null, continueAction)}>
            Sign in
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---------- icon system (emoji replacement, DS4-F) ----------

// canonical interest keys (see INTEREST_OPTIONS in src/lib/constants.ts) mapped
// to lucide icons; icons inherit currentColor so chips keep their tint classes
export const INTEREST_ICONS: Record<
  string,
  React.ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean | "true" | "false" }>
> = {
  foodie: UtensilsCrossed,
  "street-art": SprayCan,
  hiking: Footprints,
  surf: Waves,
  yoga: Flower2,
  party: PartyPopper,
  jazz: Piano,
  coffee: Coffee,
  photography: Camera,
  crafts: Shapes,
  dancing: PersonStanding,
  wellness: Leaf,
  nightlife: MoonStar,
  culture: Landmark,
  adventure: Compass,
  wine: Wine,
  cooking: ChefHat,
  music: Music,
};

export function InterestIcon({
  tag,
  size = 14,
  className,
  ...rest
}: {
  tag: string;
  size?: number;
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
}) {
  const Icon = INTEREST_ICONS[tag] ?? Tag;
  return <Icon size={size} className={className} {...rest} />;
}

// community tiles: the `icon` field is a plain string on the server. Legacy DB
// rows persist emoji glyphs while new rows store icon keys. Emoji literals are
// written as unicode escapes so no emoji characters live in source.
export function CommunityGlyph({ icon, size = 28, className }: { icon: string; size?: number; className?: string }) {
  const KEY_MAP: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
    flame: Flame,
    palette: Palette,
    food: UtensilsCrossed,
    trail: Footprints,
    music: Music,
    globe: Globe,
    surf: Waves,
    coffee: Coffee,
    zen: Flower2,
    camera: Camera,
    dance: PersonStanding,
    leaf: Leaf,
    party: PartyPopper,
    landmark: Landmark,
    compass: Compass,
    wine: Wine,
    shapes: Shapes, // legacy crafts glyph maps here
  };
  const LEGACY: Record<string, string> = {
    "\u{1F525}": "flame", // fire
    "\u{1F3A8}": "palette", // artist palette
    "\u{1F35C}": "food", // steaming bowl
    "\u{1F97E}": "trail", // hiking boot
    "\u{1F3B5}": "music", // musical note
    "\u{1F30D}": "globe", // globe showing europe-africa
    "\u{1F3C4}": "surf", // surfer
    "\u{2615}": "coffee", // hot beverage
    "\u{1F9D8}": "zen", // person in lotus position
    "\u{1F4F8}": "camera", // camera with flash
    "\u{1F483}": "dance", // woman dancing
    "\u{1F33F}": "leaf", // herb
    "\u{1F389}": "party", // party popper
    "\u{1F3DB}\u{FE0F}": "landmark", // classical building (with variation selector)
    "\u{1F3DB}": "landmark", // classical building (bare)
    "\u{1F9ED}": "compass", // compass
    "\u{1F377}": "wine", // wine glass
    "\u{1F3B7}": "music", // saxophone
    "\u{1F3B6}": "music", // musical notes (seed: Midnight Oud — was the Compass fallback)
    "\u{1F45F}": "trail", // running shoe (seed: Run & Hike Club — was the Compass fallback)
    "\u{1F319}": "leaf", // crescent moon
    "\u{1F4F7}": "camera", // camera
    "\u{1F3FA}": "shapes", // amphora (crafts)
    "\u{1F468}\u{200D}\u{1F373}": "food", // man cook (ZWJ sequence)
  };
  const Icon =
    KEY_MAP[icon] ?? (LEGACY[icon] ? KEY_MAP[LEGACY[icon]] : undefined) ?? Compass;
  return <Icon size={size} className={className} aria-hidden />;
}

// ---------- favorite toggle (R15: extracted from ExperienceCard so every card
// surface — grid, rail, featured editorial — renders the identical heart) ----------
// The stopPropagation keeps the card's stretched open-button underneath from
// firing; markup and behavior match the original inline implementation 1:1.
export function FavoriteButton({
  favorited,
  title,
  onToggle,
}: {
  favorited: boolean;
  title: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className="pointer-events-auto relative grid h-9 w-9 place-items-center rounded-full bg-background/95 backdrop-blur transition-colors hover:bg-accent before:absolute before:-inset-2.5 before:rounded-full before:content-[''] focus-visible:outline-2 focus-visible:outline-ring"
      aria-label={favorited ? `Remove ${title} from wishlist` : `Save ${title} to wishlist`}
      aria-pressed={favorited}
    >
      <Heart
        size={17}
        className={cn(
          "transition-colors",
          favorited ? "fill-heart text-heart" : "text-foreground"
        )}
      />
    </button>
  );
}
