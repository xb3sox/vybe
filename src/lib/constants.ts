// ---------- VYBE design constants ----------

export const SERVICE_FEE_RATE = 0.12;
export const HOST_SHARE_RATE = 0.88;

// [R55/R54-W3] single source of truth for the notifications page size: the
// keyset route's take/take+1 peek (src/app/api/notifications/route.ts) and the
// Navbar bell's deep-list guard both derive from this, so the server page
// size and the client keep-test can never drift apart again (the bell used
// to hard-code `> 30` against the route's `take: 31`). Lives in this neutral
// module on purpose: the bell is a client component and the route pulls
// server-only deps (db/auth), so the constant cannot live in the route file.
export const NOTIFICATIONS_PAGE_SIZE = 30;

export interface CategoryDef {
  key: string;
  label: string;
  icon: string; // lucide icon name mapping handled in UI
  color: string; // brand accent
  blurb: string;
}

export const CATEGORIES: CategoryDef[] = [
  { key: "food", label: "Food & Drink", icon: "UtensilsCrossed", color: "#FF5A30", blurb: "Taste the city" }, // [A5-9] matches brand --flame
  { key: "arts", label: "Arts & Culture", icon: "Palette", color: "#B45ADF", blurb: "Make & admire" },
  { key: "adventure", label: "Adventure", icon: "Mountain", color: "#2FA97D", blurb: "Feel the rush" },
  { key: "wellness", label: "Wellness", icon: "Sparkles", color: "#2FD1A3", blurb: "Reset your mind" },
  { key: "nightlife", label: "Nightlife", icon: "MoonStar", color: "#E84AA0", blurb: "After dark" },
  { key: "music", label: "Music", icon: "Music", color: "#F59E0B", blurb: "Move to the beat" },
  { key: "learn", label: "Learn & Make", icon: "Hammer", color: "#C96F4A", blurb: "New skills, fast" },
  { key: "city", label: "City Vibes", icon: "Building2", color: "#8A6BE0", blurb: "Explore deeper" },
];

export const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.key, c.label])
);

// [R60-C] CATEGORY_COLORS retired — its only consumer (the admin ApprovalCard's
// raw-hex borderTopColor) now uses the tokenized, dark-mode-aware
// categoryColorVar from components/vybe/bits.tsx (--cat-* vars). CATEGORIES
// .color above stays as the documented source of the --cat-* token values.

export const CITIES = [
  "Dubai",
  "Riyadh",
  "Jeddah",
  "Lisbon",
  "Barcelona",
  "Tokyo",
  "Bali",
  "Marrakech",
  "Mexico City",
  "New York",
];

export const INTEREST_OPTIONS = [
  "foodie",
  "street-art",
  "hiking",
  "surf",
  "yoga",
  "party",
  "jazz",
  "coffee",
  "photography",
  "crafts",
  "dancing",
  "wellness",
  "nightlife",
  "culture",
  "adventure",
  "wine",
  "cooking",
  "music",
];

export const TAG_OPTIONS = INTEREST_OPTIONS;

export const REFUND_POLICIES = {
  FULL: "Free cancellation: full refund up to 24 hours before start",
  // [B20][A1-10] wording now matches refundFor()'s actual math: 50% of
  // (total − service fee); the old "minus service fee" phrasing implied the
  // fee was deducted from the guest's share, which refundFor never does
  PARTIAL: "50% of the total (excluding service fee) if cancelled within 24 hours of start",
  NONE: "No refund after the experience starts",
};

export function refundFor(total: number, serviceFee: number, startAt: Date, now = new Date()): number {
  const hoursToStart = (startAt.getTime() - now.getTime()) / 36e5;
  if (hoursToStart >= 24) return total;
  if (hoursToStart > 0) return Math.round((total - serviceFee) * 0.5 * 100) / 100;
  return 0;
}

// ---------- cents-domain primitives [T2] ----------
// Money is stored as integer cents; these mirror the legacy dollar math above
// so every rounding point lands on the identical value.

// Rounding points mirror the legacy dollar math: subtotalCents is exact;
// fee = Math.round(subtotalCents * 0.12) can never land on a .5 tie
// (12n mod 100 is always even), so Math.round is unambiguous.
export function serviceFeeCents(subtotalCents: number): number {
  return Math.round(subtotalCents * SERVICE_FEE_RATE);
}

// Aggregate host share: one rounding at the balance boundary (matches legacy
// roundMoney(sum * 0.88)); jobs.ts intentionally rounds per-booking instead.
export function hostShareCents(sumTotalCents: number): number {
  return Math.round(sumTotalCents * HOST_SHARE_RATE);
}

// Legacy: Math.round((total - fee) * 0.5 * 100) / 100 in dollars, identical
// result in cents (half-up on the exact integer half).
export function refundForCents(totalCents: number, feeCents: number, startAt: Date, now = new Date()): number {
  const hoursToStart = (startAt.getTime() - now.getTime()) / 36e5;
  if (hoursToStart >= 24) return totalCents;
  if (hoursToStart > 0) return Math.round((totalCents - feeCents) / 2);
  return 0;
}
