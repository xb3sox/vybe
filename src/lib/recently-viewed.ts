// [B-14/R53] Recently-viewed store — the client-side memory behind Discover's
// "Recently viewed" rail. Plain functions over localStorage, no React: VybeApp
// keys views by route, so returning from a detail page REMOUNTS DiscoverView
// and its mount effect re-reads the list (no event bus / hook needed).
//
// Design (mirrors the R52 wizard-draft persistence posture):
//   - key `vybe:recently-viewed`, payload `{ v: 1, items: [...] }`
//   - entry mirrors ExperienceCardDTO (types.ts) + a `ts` visit timestamp
//   - cap 12, newest first, dedupe by id: recording an existing id MOVES it to
//     the front (repeat visits re-rank, never duplicate)
//   - 30-day TTL per entry, applied on read AND on write — stale entries are
//     silently dropped; reads stay pure, so a stale residue left in storage by
//     a read-only visitor self-heals on the next record
//   - v-gate + per-entry shape guard: malformed or foreign-version payloads
//     are silently discarded (never fatal)
//   - every localStorage access is try/catch-guarded (Safari private mode
//     throws; quota exceeded on write) — the rail is best-effort by design

const STORAGE_KEY = "vybe:recently-viewed";
const SCHEMA_VERSION = 1;
const MAX_ENTRIES = 12;
const TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/** Card-shaped summary of an experience the visitor opened (mirrors
 * ExperienceCardDTO + the visit timestamp). */
export interface RecentlyViewedEntry {
  id: string;
  title: string;
  city: string;
  country: string;
  price: number;
  durationMins: number;
  image: string | null;
  rating: number;
  reviewCount: number;
  ts: number;
}

/** The card-shaped fields ExperienceView records on a successful detail load
 * (ts is stamped here, so callers can't pass a stale one). */
export type RecentlyViewedInput = Omit<RecentlyViewedEntry, "ts">;

function isEntry(x: unknown): x is RecentlyViewedEntry {
  if (typeof x !== "object" || x === null) return false;
  const e = x as Record<string, unknown>;
  return (
    typeof e.id === "string" &&
    e.id !== "" &&
    typeof e.title === "string" &&
    typeof e.city === "string" &&
    typeof e.country === "string" &&
    typeof e.price === "number" &&
    Number.isFinite(e.price) &&
    typeof e.durationMins === "number" &&
    Number.isFinite(e.durationMins) &&
    (e.image === null || typeof e.image === "string") &&
    typeof e.rating === "number" &&
    Number.isFinite(e.rating) &&
    typeof e.reviewCount === "number" &&
    Number.isFinite(e.reviewCount) &&
    typeof e.ts === "number" &&
    Number.isFinite(e.ts)
  );
}

function readList(): RecentlyViewedEntry[] {
  if (typeof window === "undefined") return []; // callers are effects; belt-and-braces for SSR
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return [];
    const payload = parsed as Record<string, unknown>;
    if (payload.v !== SCHEMA_VERSION || !Array.isArray(payload.items)) return [];
    const now = Date.now();
    return (payload.items as unknown[])
      .filter(isEntry) // malformed entries silently dropped
      .filter((e) => now - e.ts < TTL_MS) // stale entries silently dropped
      .sort((a, b) => b.ts - a.ts) // storage is written newest-first; the sort is defensive
      .slice(0, MAX_ENTRIES);
  } catch {
    return []; // malformed JSON or a blocked localStorage — never fatal
  }
}

function writeList(items: RecentlyViewedEntry[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: SCHEMA_VERSION, items }));
  } catch {
    // private mode / quota exceeded — the rail is best-effort by design
  }
}

export function recordRecentlyViewed(input: RecentlyViewedInput): void {
  const entry: RecentlyViewedEntry = { ...input, ts: Date.now() };
  // dedupe by id: an existing id drops out of the tail and the fresh entry
  // takes the front (repeat visits re-rank, never duplicate)
  const items = [entry, ...readList().filter((e) => e.id !== entry.id)].slice(0, MAX_ENTRIES);
  writeList(items);
}

// [W1/R53-reviewer] no clearRecentlyViewed()/excludeId param — dead surface
// until a clear-history affordance exists (anti-dead-weight posture, R45).
export function getRecentlyViewed(): RecentlyViewedEntry[] {
  return readList();
}
