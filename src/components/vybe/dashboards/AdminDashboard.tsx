"use client";

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Ban,
  Banknote,
  CalendarCheck,
  CalendarClock,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Flag,
  Hourglass,
  Info,
  LifeBuoy,
  MapPin,
  Megaphone,
  Minus,
  MoreVertical,
  PartyPopper,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Star,
  Trash2,
  TrendingDown,
  TrendingUp,
  UserMinus,
  UserPlus,
  Users2,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip as UITooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useVybe, type View } from "@/lib/store";
import { get, patch, del } from "@/lib/api";
import type { AdminStats, ReportDTO } from "@/lib/types";
import { Avatar } from "../Brand";
import {
  CategoryChip,
  RatingStars,
  StatusBadge,
  IdentityBadge,
  CountBadge,
  EmptyState,
  VybeImage,
  formatUsd,
  relativeTime,
  formatDateShort,
  // [R60-C] tokenized category accent (replaces the retired CATEGORY_COLORS hex map)
  categoryColorVar,
} from "../bits";
import { cn } from "@/lib/utils";

// [W3-rest/R53] iso layout-effect alias (BookingModal/HostDashboard pattern):
// it runs before Radix's passive mount-focus steals activeElement, and the
// window guard keeps SSR clean (useLayoutEffect warns when server-rendered).
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// ---------- row shapes returned by GET /api/admin/overview ----------

interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  accountType: string;
  status: string;
  avatarColor: string;
  isHost: boolean;
  rating: number;
  createdAt: string;
  bookingCount: number;
}

interface AdminExperienceRow {
  id: string;
  title: string;
  status: string;
  category: string;
  city: string;
  price: number;
  rating: number;
  featured: boolean;
  createdAt: string;
  hostName: string;
  hostId: string;
  upcomingSlots: number;
  images: string[];
  // [B-6/R51-N1/R54] stored reject reason (null = none) for admin-UI prefill
  rejectionNote: string | null;
}

interface AdminPayoutRow {
  id: string;
  amount: number;
  method: string;
  status: string;
  createdAt: string;
  hostName: string;
  hostId: string;
  // [R60-C] stored rejection note (null = none) — the reject dialog's reason
  note: string | null;
  // [A3-M5/R63] destination label stamped by the overview serializer
  // (null = legacy rows predating the payout destination field)
  destinationLabel: string | null;
}

interface AdminBookingRow {
  id: string;
  code: string;
  status: string;
  guests: number;
  totalAmount: number;
  createdAt: string;
  startAt: string;
  experienceTitle: string;
  guestName: string;
}

// [F21] ReportDTO plus the navigable target ids the overview preview adds:
// REVIEW -> the review's experienceId, POST -> the post's communityId,
// EXPERIENCE -> targetId itself (null = deleted target or no surface, e.g. USER).
// [A3-M4/R63] COMMUNITY rows carry the community's own id (null = gone)
type AdminReportRow = ReportDTO & {
  experienceId?: string | null;
  communityId?: string | null;
  // [A3-M5/R63] resolve/dismiss audit stamp — PATCH /api/admin/reports/:id
  // writes these server-side (no client payload change); null on legacy
  // rows resolved before the stamp
  resolvedById: string | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
};

interface AdminOverview {
  stats: AdminStats;
  users: AdminUserRow[];
  experiences: AdminExperienceRow[];
  reports: AdminReportRow[];
  payouts: AdminPayoutRow[];
  bookings: AdminBookingRow[];
}

// [R64-A] one server-paginated page of GET /api/admin/overview?tab=… — rows
// are the SAME serialized shapes the full payload ships for that tab's array
// (the route reuses its full-payload serializers), nextCursor is the opaque
// continuation token (null = the page was the last), total is the EXACT
// filtered count behind the tab (db.count on the same where — mirrored in
// the route's X-Total-Count response header)
interface AdminTabPage<T> {
  rows: T[];
  nextCursor: string | null;
  total: number;
}
// [R64-A] the five server-addressable admin tables; the console's surfaces
// map onto them — users -> Users tab, experiences -> Approvals tab, reports
// -> Reports tab, payouts -> Payouts tab, bookings -> the overview's
// recent-bookings card
type AdminTabName = "users" | "experiences" | "reports" | "payouts" | "bookings";

// [R60-C] display caps mirrored from GET /api/admin/overview (take: 200/100).
// The route truncates these lists while the KPI-card counts are exact, so the
// tabs disclose at-cap truncation instead of silently disagreeing with the
// KPI strip. Mirror values only — list slicing/logic must never read these.
const USERS_ROUTE_CAP = 200;
const REPORTS_ROUTE_CAP = 100;
const PAYOUTS_ROUTE_CAP = 100;

// =====================================================================
// [R64-A] server-tab pagination plumbing (the five big tables)
// =====================================================================

// [R64-A] client-side cursor seed: the continuation token is the last row's
// composite key — "<status>|<createdAtIso>|<id>" on the tiered tabs
// (experiences/reports/payouts, mirroring the route's merged-tier order),
// "<createdAtIso>|<id>" on the flat ones (users/bookings). The initial-paint
// rows carry all three fields, so the FIRST "Load more" continues the server
// sequence straight after the payload slice — no redundant page-1 fetch, no
// visible seam.
const flatCursorOf = (r: { createdAt: string; id: string }) => `${r.createdAt}|${r.id}`;
const tierCursorOf = (r: { status: string; createdAt: string; id: string }) =>
  `${r.status}|${r.createdAt}|${r.id}`;

// [R64-A] useAdminServerTab wires ONE admin table to the route's server-side
// ?tab=&q=&status=&cursor= pagination:
// - `fallback` is the tab's array from the initial overview payload (the
//   first paint); nothing is fetched until the admin types a search, flips a
//   status pill, or presses Load more — a fetched page REPLACES the fallback,
//   Load more APPENDS (id-deduped, the DiscoverView pattern)
// - the 300ms debounce lives here: the input state is immediate, the fetch
//   key uses the trimmed debounced value
// - clearing the search AND the status back to "ALL" drops the server page
//   and returns to the payload slice (the R62 at-cap disclosures stay
//   meaningful for it; one fewer request than refetching an unfiltered page)
// - the 30s overview auto-refetch never touches this state (it only swaps
//   the payload — see the guard comment on the interval effect)
function useAdminServerTab<T extends { id: string; status: string; createdAt: string }>(
  tab: AdminTabName,
  fallback: T[] | undefined,
  cursorOf: (row: T) => string,
  // the overview payload's row cap for this tab: a shorter fallback is the whole table
  cap: number
) {
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState<AdminTabPage<T> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // stale-response guard (the DiscoverView seq pattern): a newer fetch
  // supersedes an older one's state writes
  const seqRef = useRef(0);
  // which operation a Retry re-runs ("more" repeats the cursor append)
  const lastOpRef = useRef<"page1" | "more">("page1");

  const fetchPage = useCallback(
    async (opts: { cursor?: string | null; append: boolean }) => {
      const seq = ++seqRef.current;
      lastOpRef.current = opts.append ? "more" : "page1";
      setLoading(true);
      setError(null);
      try {
        const p = new URLSearchParams({ tab, limit: "50" });
        if (debouncedQ) p.set("q", debouncedQ);
        if (status !== "ALL") p.set("status", status);
        if (opts.cursor) p.set("cursor", opts.cursor);
        const d = await get<AdminTabPage<T>>(`/api/admin/overview?${p.toString()}`);
        if (seq !== seqRef.current) return; // a newer request already resolved
        setPage((prev) => {
          if (!opts.append || !prev) return d;
          const seen = new Set(prev.rows.map((r) => r.id));
          return { ...d, rows: [...prev.rows, ...d.rows.filter((r) => !seen.has(r.id))] };
        });
      } catch (e) {
        if (seq !== seqRef.current) return;
        setError(e instanceof Error ? e.message : "Could not load this list");
      } finally {
        if (seq === seqRef.current) setLoading(false);
      }
    },
    [tab, debouncedQ, status]
  );

  // page-1 fetch when the debounced query or the status flips; the very
  // first render (empty key) skips — the payload slice IS the first page
  const fetchKey = `${debouncedQ}|${status}`;
  const prevKeyRef = useRef(fetchKey);
  useEffect(() => {
    const changed = prevKeyRef.current !== fetchKey;
    prevKeyRef.current = fetchKey;
    if (!changed) return;
    if (fetchKey === "|ALL") {
      // cleared back to the empty state — drop the server page and return
      // to the payload slice
      setPage(null);
      setError(null);
      return;
    }
    void fetchPage({ append: false });
  }, [fetchKey, fetchPage]);

  // the active continuation cursor: server-provided once a page exists,
  // otherwise seeded from the fallback slice's last row (see cursorOf note).
  // [R64-A/RV-F1] `page ? … : …`, NOT `??` — a fetched page whose
  // nextCursor is EXPLICITLY null is the server's "last page" verdict and
  // must win: `??` fell through to the unfiltered payload-seed cursor and
  // left Load more clickable forever on any short search page (the server
  // honestly said no-more; the client kept handing back the seed).
  // everything loaded (rows >= server total, or a payload shorter than its
  // cap) hides Load more even if a cursor remains
  const nextCursor =
    page !== null
      ? page.rows.length >= page.total
        ? null
        : page.nextCursor
      : fallback && fallback.length >= cap
        ? cursorOf(fallback[fallback.length - 1])
        : null;

  const loadMore = useCallback(() => {
    if (!nextCursor) return;
    void fetchPage({ cursor: nextCursor, append: true });
  }, [fetchPage, nextCursor]);

  const retry = useCallback(() => {
    void fetchPage(
      lastOpRef.current === "more" ? { cursor: nextCursor, append: true } : { append: false }
    );
  }, [fetchPage, nextCursor]);

  // [R64-A] post-action refresh (fired via the tabRefreshRef registry after
  // every admin mutation): no-op unless a server page exists — the payload
  // refresh covers the fallback tabs; an active page re-fetches page 1 with
  // the same q/status (appended depth resets; Load more restores it on demand)
  const refresh = useCallback(() => {
    if (page === null) return;
    void fetchPage({ append: false });
  }, [page, fetchPage]);

  const rows = page?.rows ?? fallback ?? [];
  return {
    query,
    setQuery,
    status,
    setStatus,
    rows,
    total: page?.total ?? null,
    nextCursor,
    serverMode: page !== null,
    loading,
    error,
    loadMore,
    retry,
    refresh,
  };
}

// [R64-A] in-flight grammar for a server tab fetch — the header refresh
// button's spinner (RefreshCw + animate-spin) laid out as a table row,
// announced politely
function TabFetchingRow({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2 py-3 text-xs font-medium text-muted-foreground"
    >
      <RefreshCw size={14} className="animate-spin" aria-hidden="true" />
      {label}
    </div>
  );
}

// [R64-A] server-tab failure banner — the ErrorState grammar at table scale
// (destructive tokens + the flame Retry); rendered in place under the
// controls: the already-loaded rows stay visible above it
function TabErrorBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mt-3 flex flex-col items-start justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 sm:flex-row sm:items-center">
      <p className="text-xs font-medium text-destructive-strong">{message}</p>
      <Button size="sm" variant="flame" className="rounded-full" onClick={onRetry}>
        <RefreshCw size={13} className="me-1.5" /> Retry
      </Button>
    </div>
  );
}

// [R64-A] per-table continuation affordance — hidden when nextCursor is null
// (the page was the last); 44px target; aria-controls points at the table
// region it extends
function TabLoadMore({
  label,
  loading,
  disabled,
  onClick,
  controls,
}: {
  label: string;
  loading: boolean;
  disabled: boolean;
  onClick: () => void;
  controls: string;
}) {
  return (
    <div className="mt-4 flex justify-center">
      <Button
        variant="outline"
        className="h-11 rounded-full px-6 font-bold"
        onClick={onClick}
        disabled={disabled || loading}
        aria-controls={controls}
      >
        {loading ? <RefreshCw size={14} className="me-1.5 animate-spin" /> : null}
        {loading ? "Loading…" : label}
      </Button>
    </div>
  );
}

// ---------- [R61/2-b] report→post focus + filter helpers ----------

/** [R61/2-b] label for the enum-ish filter pills ("ALL" -> "All", "OPEN" -> "Open"). */
const filterLabel = (v: string) => (v === "ALL" ? "All" : v.charAt(0) + v.slice(1).toLowerCase());

// [R61/2-b] report→post deep-link focus. navigate() unmounts this console
// (VybeApp swaps views through AnimatePresence), so the post hunt lives at
// MODULE scope — a bounded retry loop that survives the unmount. [A3-M5/R63]
// the hunt is SELECTOR-FIRST: the CommunitiesView feed stamps each post
// article with data-post-id, so the id selector resolves the element
// directly; when the id is null or the attribute is not stamped yet the
// hunt falls back to the legacy text match — the article whose
// whitespace-normalized text contains the 80-char body preview the overview
// route ships on POST report rows. Documented limits: text matching is
// author-name + body-prefix (the seed contains a duplicate-body pair by
// different authors — the name disambiguates), and if the reporter
// deleted/re-posted the content the hunt ends in the not-found toast; the
// highlight is a STATIC tokenized ring + tint — no animation, so the
// reduced-motion policy needs no guard beyond the scrollIntoView behavior
// switch below. [A3-M5/R63] the retry chain is CANCELLABLE: every call bumps
// the module-scope postHuntToken and a superseded chain checks the token
// between retries and stops silently (a second click no longer races the
// first into a stale highlight or a stale not-found toast).
const POST_HIGHLIGHT_CLASSES = ["ring-2", "ring-flame", "bg-flame/5"];
const POST_PREVIEW_HEAD = "Post by ";
// [A3-M5/R63] hunt cancellation token — module scope, like the hunt itself
let postHuntToken = 0;
function focusReportedPost(targetId: string | null, preview: string | null) {
  const myToken = ++postHuntToken;
  // needle = the preview's body slice after "Post by <name>: ", minus the
  // route's clip ellipsis; whitespace-normalized on both sides because the
  // feed renders the body with whitespace-pre-wrap inside mixed markup. The
  // author name rides along as a second constraint: the seed contains
  // duplicate-body posts by different authors, and name+body matches the
  // right one (body-only would hit the first duplicate).
  const text = preview ?? "";
  const authored = text.startsWith(POST_PREVIEW_HEAD);
  const author = authored
    ? text.slice(POST_PREVIEW_HEAD.length, text.indexOf(": ")).trim()
    : "";
  const raw = authored ? text.slice(text.indexOf(": ") + 2) : text;
  const needle = raw.replace(/…$/, "").replace(/\s+/g, " ").trim();
  // [A3-M5/R63] selector-only hunts are legal now — an empty needle only
  // aborts when there is no targetId to hunt by either
  if (!needle && !targetId) return;
  const MAX_TRIES = 28; // ~7s at 250ms — the community detail fetch + paint
  let tries = 0;
  // [A3-M5/R63] both hunt paths land here — the scroll + highlight stay
  // byte-identical for the selector hit and the text fallback
  const found = (a: HTMLElement) => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    a.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    // static visual state (not an animation) — stays until the view
    // unmounts; tokenized classes only, no raw hex
    for (const cls of POST_HIGHLIGHT_CLASSES) a.classList.add(cls);
    // [R61/REV-D W5] keyboard/SR wayfinding: the highlight is not
    // sighted-only — the target article becomes programmatically
    // focusable (focus itself skips the smooth scroll; the scrollIntoView
    // above already positioned it), so the ring is discoverable by
    // keyboard users and announced by screen readers
    a.setAttribute("tabindex", "-1");
    a.focus({ preventScroll: true });
  };
  const scan = () => {
    // [A3-M5/R63] cancellable chain: a newer hunt superseded this one —
    // stop silently (no stale toast, no stale highlight)
    if (myToken !== postHuntToken) return;
    // [A3-M5/R63] selector first: the feed stamps article[data-post-id]
    // (the CommunitiesView lane's contract); CSS.escape keeps the selector
    // safe against ids that need escaping
    if (targetId) {
      const byId = document.querySelector<HTMLElement>(
        `article[data-post-id="${CSS.escape(targetId)}"]`
      );
      if (byId) {
        found(byId);
        return;
      }
    }
    // text-hunt fallback — covers feed variants without the attribute and
    // ids the selector missed; an empty needle never enters the loop (it
    // would match the first article)
    if (needle) {
      for (const a of document.querySelectorAll<HTMLElement>("article")) {
        const hay = (a.textContent ?? "").replace(/\s+/g, " ");
        if (hay.includes(needle) && (!author || hay.includes(author))) {
          found(a);
          return;
        }
      }
    }
    if (++tries < MAX_TRIES) window.setTimeout(scan, 250);
    else toast.error("Couldn't find that post — it may have been removed.");
  };
  scan();
}

// ---------- small helpers ----------

const fmtInt = (n: number) => n.toLocaleString("en-US");
// [R58/P2#10] fmtDate retired into the shared bits formatDateShort
// (month/day/year — the R50 date-format standardization audit); fmtDateTime
// stays a deliberate ADMIN-local compact variant (no weekday — dense tables)
// and the header's weekday-long prose date below is a deliberate variant too.
const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

// identity pills come from the shared bits primitives (E-4/E-6)

const TARGET_META: Record<string, { label: string; cls: string }> = {
  EXPERIENCE: { label: "Experience", cls: "bg-flame/10 text-flame-deep" },
  USER: { label: "User", cls: "bg-biz/15 text-biz" },
  POST: { label: "Post", cls: "bg-success/12 text-success-strong" },
  REVIEW: { label: "Review", cls: "bg-warning/12 text-warning-strong" },
  // [A3-M4/R63] communities are reportable — the moderation queue re-lenses
  // COMMUNITY rows alongside POST/REVIEW content
  COMMUNITY: { label: "Community", cls: "bg-primary/10 text-primary" },
};

// REASON_META holds lucide icon components (not emoji glyphs) so report pills
// render consistent, theme-aware iconography alongside the label text.
const REASON_META: Record<string, { icon: LucideIcon; label: string }> = {
  inappropriate: { icon: Ban, label: "Inappropriate" },
  scam: { icon: ShieldAlert, label: "Scam" },
  misleading: { icon: EyeOff, label: "Misleading" },
  safety: { icon: LifeBuoy, label: "Safety" },
  spam: { icon: Megaphone, label: "Spam" },
  other: { icon: Info, label: "Other" },
};

// [R61/2-b] shared reason-meta resolver — ReportCard and the moderation
// queue rows render the same icon+label pill from one place
function reasonMeta(reason: string) {
  return REASON_META[reason.toLowerCase()] ?? { icon: Info, label: reason };
}

// [A3-M4/R63] COMMUNITY target previews read "NAME — community (N members)"
// (or "Deleted community" when gone) — the delete-community guard names its
// target from the slice before the em dash; previews that do not parse fall
// back to the empty name (the dialog copy stays generic)
function communityNameFromPreview(preview: string | null) {
  if (!preview) return "";
  const cut = preview.indexOf(" — ");
  return cut > 0 ? preview.slice(0, cut) : "";
}

// ---------- shared UI atoms ----------

interface KpiDef {
  label: string;
  value: string;
  icon: LucideIcon;
  iconCls: string;
  trend: number | null;
  sub: string;
  onClick?: () => void;
  cta?: string;
}

function TrendChip({ delta, goodWhenUp = true }: { delta: number; goodWhenUp?: boolean }) {
  if (delta === 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
        <Minus size={11} /> Flat vs last month
      </span>
    );
  }
  const up = delta > 0;
  const good = up === goodWhenUp;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold",
        // [R36/QA3-13] 11px alert text on a 10% tint needs the strong token
        // (the base destructive is sub-AA at this size)
        good ? "bg-success/12 text-success-strong" : "bg-destructive/10 text-destructive-strong"
      )}
    >
      <Icon size={11} />
      {up ? "+" : ""}
      {delta}% vs last month
    </span>
  );
}

// [R61/2-b] shared aria-pressed filter pill — THE selectable-unit grammar
// (the R60 design-matrix ruling; [R45-D6] lineage: the ACTIVE state stays the
// quiet ink pill, never flame CTA energy). Renders the reports-tab status
// row, the users-tab role/status facets and the moderation queue's status
// lens — byte-equivalent styling to the pre-R61 reports pills.
function FilterPill({
  label,
  count,
  selected,
  onClick,
}: {
  label: string;
  count: number;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "rounded-full px-3.5 py-1.5 text-xs font-bold transition-all outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]",
        selected
          ? "bg-foreground text-background"
          : "border border-border bg-card text-muted-foreground hover:text-foreground"
      )}
    >
      {label}
      <span className="ms-1 opacity-70">{count}</span>
    </button>
  );
}

// [R59/D-10] memo — kpis is useMemo-stable upstream, so the card bails out
// on loading-skeleton flips (the only parent re-render that doesn't change
// its data). Charts deliberately stay inline: the 30s poll swaps the data
// arrays by design, so a chart memo could never bail.
const KpiCard = memo(function KpiCard({
  kpi,
  index,
}: {
  kpi: KpiDef;
  index: number;
}) {
  const Icon = kpi.icon;
  const handleKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (kpi.onClick && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      kpi.onClick();
    }
  };
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: index * 0.04, ease: "easeOut" }}
      className={cn(
        "rounded-2xl border border-border bg-card p-5",
        kpi.onClick && "cursor-pointer transition-colors hover:border-flame/60"
      )}
      onClick={kpi.onClick}
      role={kpi.onClick ? "button" : undefined}
      tabIndex={kpi.onClick ? 0 : undefined}
      onKeyDown={handleKey}
      aria-label={kpi.onClick ? `${kpi.label}: ${kpi.value}, open ${kpi.cta}` : undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <span className={cn("grid h-9 w-9 place-items-center rounded-xl", kpi.iconCls)}>
          <Icon size={17} />
        </span>
        {kpi.cta && (
          <span className="inline-flex items-center gap-0.5 text-xs font-bold text-flame-deep">
            {kpi.cta}
            <ArrowRight size={12} />
          </span>
        )}
      </div>
      <p className="mt-3 font-display text-2xl font-bold tracking-tight">{kpi.value}</p>
      <p className="mt-0.5 text-xs font-medium text-muted-foreground">{kpi.label}</p>
      <div className="mt-2.5">
        {kpi.trend !== null ? <TrendChip delta={kpi.trend} /> : null}
        <p className="mt-1 text-[11px] text-muted-foreground">{kpi.sub}</p>
      </div>
    </motion.div>
  );
});

/* [R59/D-10] the header's live prose date owns its own 30s tick — extracted
   from the dashboard body so the interval re-renders only this atom (the
   ~2700-line tree previously re-rendered every 30s to update one string;
   "…" placeholder + weekday-long date stay byte-identical). */
function LiveDateStamp() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);
  return (
    <>
      {now
        ? now.toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
          })
        : "…"}
      {" · "}
    </>
  );
}

function ChartTip({
  active,
  payload,
  label,
  moneyKeys = [],
}: {
  active?: boolean;
  payload?: { name?: string | number; value?: string | number; color?: string }[];
  label?: string | number;
  moneyKeys?: string[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl border border-border bg-popover px-3 py-2">
      <p className="font-display text-xs font-bold">{label}</p>
      <div className="mt-1 space-y-0.5">
        {payload.map((p, i) => (
          <p key={i} className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
            <span>{p.name}:</span>
            <span className="font-semibold text-foreground">
              {moneyKeys.includes(String(p.name)) ? formatUsd(Number(p.value)) : String(p.value)}
            </span>
          </p>
        ))}
      </div>
    </div>
  );
}

function AdminSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading admin data">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="vybe-skeleton h-32 rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="vybe-skeleton h-72 rounded-2xl" />
        <div className="vybe-skeleton h-72 rounded-2xl" />
      </div>
      <div className="vybe-skeleton h-80 rounded-2xl" />
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-10 text-center">
      <AlertTriangle size={32} className="mx-auto text-destructive" />
      <h3 className="mt-3 font-display text-lg font-bold">Something went sideways</h3>
      <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{message}</p>
      <Button
        variant="flame"
        className="mt-5 rounded-full"
        onClick={onRetry}
      >
        <RefreshCw size={14} className="me-1.5" /> Try again
      </Button>
    </div>
  );
}

// mobile: stacked booking card instead of a sideways-scrolling table (F1-7)
function MobileBookingCard({ booking: b }: { booking: AdminBookingRow }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-semibold text-muted-foreground">{b.code}</span>
        <StatusBadge status={b.status} />
      </div>
      <p className="mt-2 truncate font-display text-sm font-bold leading-tight">{b.experienceTitle}</p>
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
        <div>
          <p className="font-semibold uppercase tracking-wide text-muted-foreground">Guest</p>
          <p className="mt-0.5 truncate font-medium">{b.guestName}</p>
        </div>
        <div>
          <p className="font-semibold uppercase tracking-wide text-muted-foreground">Starts</p>
          <p className="mt-0.5 text-muted-foreground">{fmtDateTime(b.startAt)}</p>
        </div>
        <div>
          <p className="font-semibold uppercase tracking-wide text-muted-foreground">Guests</p>
          <p className="mt-0.5 font-medium">{b.guests}</p>
        </div>
        <div>
          <p className="font-semibold uppercase tracking-wide text-muted-foreground">Amount</p>
          <p className="mt-0.5 font-display font-bold">{formatUsd(b.totalAmount)}</p>
        </div>
      </div>
    </div>
  );
}

// =====================================================================
// AdminDashboard
// =====================================================================

type ReportFilter = "ALL" | "OPEN" | "RESOLVED" | "DISMISSED";
// [R61/2-b] users-tab facet filters — the schema's role strings are
// GUEST|HOST|BUSINESS|ADMIN and User.status is ACTIVE|SUSPENDED (SQLite keeps
// enums as app-layer-validated strings; mirrors prisma/schema.prisma)
type RoleFilter = "ALL" | "GUEST" | "HOST" | "BUSINESS" | "ADMIN";
type UserStatusFilter = "ALL" | "ACTIVE" | "SUSPENDED";

export function AdminDashboard() {
  // per-field selectors keep re-renders scoped to what the dashboard actually uses
  const user = useVybe((s) => s.user);
  const navigate = useVybe((s) => s.navigate);
  const requireAuth = useVybe((s) => s.requireAuth);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState("overview");
  // keep the active tab visible when the strip scrolls (mobile)
  const tabStripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    tabStripRef.current
      ?.querySelector('[role="tab"][data-state="active"]')
      ?.scrollIntoView({ inline: "center", block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [tab]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  // [R64-A] the five big tables read their rows through server-tab hooks:
  // each starts on the overview payload's slice (the first paint) and moves
  // to server ?tab= pages on search / status pill / Load more. userQuery +
  // statusFilter (and the reports tab's reportFilter) are now the hooks'
  // search/status state — the search inputs and the FilterPills stay
  // byte-identical, their setters just route to the server params now.
  const usersTab = useAdminServerTab<AdminUserRow>("users", data?.users, flatCursorOf, 200);
  const {
    query: userQuery,
    setQuery: setUserQuery,
    status: statusFilter,
    setStatus: setStatusFilter,
  } = usersTab;
  const experiencesTab = useAdminServerTab<AdminExperienceRow>(
    "experiences",
    data?.experiences,
    tierCursorOf,
    200
  );
  const reportsTab = useAdminServerTab<AdminReportRow>("reports", data?.reports, tierCursorOf, 100);
  const {
    query: reportQuery,
    setQuery: setReportQuery,
    status: reportFilter,
    setStatus: setReportFilter,
  } = reportsTab;
  const payoutsTab = useAdminServerTab<AdminPayoutRow>("payouts", data?.payouts, tierCursorOf, 100);
  const { query: payoutQuery, setQuery: setPayoutQuery } = payoutsTab;
  const bookingsTab = useAdminServerTab<AdminBookingRow>("bookings", data?.bookings, flatCursorOf, 80);
  const { query: bookingQuery, setQuery: setBookingQuery } = bookingsTab;
  // [R64-A] post-action server-tab refresh registry (the latest-ref pattern,
  // sanctioned by the relaxed purity rules): re-assigned on every render so
  // the useCallback-scoped busy callbacks below always fire the CURRENT
  // hook refreshers; fired after every admin mutation alongside load(true).
  // Each refresher no-ops unless its tab holds a server page (the payload
  // refresh covers the fallback tabs).
  const tabRefreshRef = useRef<Record<AdminTabName, () => void>>({
    users: () => {},
    experiences: () => {},
    reports: () => {},
    payouts: () => {},
    bookings: () => {},
  });
  tabRefreshRef.current = {
    users: usersTab.refresh,
    experiences: experiencesTab.refresh,
    reports: reportsTab.refresh,
    payouts: payoutsTab.refresh,
    bookings: bookingsTab.refresh,
  };
  // [R61/2-b] users-tab role/status facets — client-side over the loaded
  // (≤200) slice, the search box's exact honesty envelope (the cap footnote
  // stays keyed on the RAW route-capped length, never the filtered count)
  // [R64-A] the status facet + the search box moved server-side
  // (?tab=users&q=&status=); the ROLE facet has no server param, so it stays
  // the client-side narrow over the loaded rows (server page or payload
  // slice) — the honesty lines below still count the LOADED slice either way.
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("ALL");
  // [R61/2-b] the moderation queue's status lens over the same reports array
  // [R61 polish/R63] moderation "Open-first" default lens — the actionable
  // queue greets the admin, not the settled tail
  const [moderationPick, setModerationPick] = useState<ReportFilter | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<{
    user: AdminUserRow;
    action: "suspend" | "activate";
  } | null>(null);
  // [R62-C/1] demote_host confirm-first: the one-click dropdown item fired an
  // irreversible moderation cascade (listings paused, future bookings
  // auto-canceled with full refunds) with no confirmation — same target-state
  // shape as suspend above.
  const [demoteTarget, setDemoteTarget] = useState<AdminUserRow | null>(null);
  // J1-6: pause / activate listing confirmations
  const [pauseTarget, setPauseTarget] = useState<AdminExperienceRow | null>(null);
  const [activateTarget, setActivateTarget] = useState<AdminExperienceRow | null>(null);
  const [showLive, setShowLive] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [rejectExp, setRejectExp] = useState<AdminExperienceRow | null>(null);
  const [rejectExpNote, setRejectExpNote] = useState("");
  const [rejectPayout, setRejectPayout] = useState<AdminPayoutRow | null>(null);
  const [rejectPayoutNote, setRejectPayoutNote] = useState("");
  // [R62-C/2] pay-payout confirm-first: PENDING → PAID is irreversible, and
  // the API's optional note + method overrides were never surfaced — same
  // target-state shape as the reject dialog's pattern above.
  const [payTarget, setPayTarget] = useState<AdminPayoutRow | null>(null);
  const [payNote, setPayNote] = useState("");
  // [R5-B-8 lineage] the ledger's method format contract (UPPER_SNAKE codes
  // echoed verbatim on host dashboards) — seeded from the payout's stored
  // method when the dialog opens.
  const [payMethod, setPayMethod] = useState("BANK_TRANSFER");

  // [W3-rest/R53] R48-c focus-restore for the two reject dialogs: the openers
  // are the approval card's Reject button and the payout row's Reject button
  // (desktop table + mobile card), still mounted while the dialogs run. The iso
  // layout effect captures activeElement before Radix's passive mount-focus
  // steals it; after a successful reject the refresh re-renders the rows and
  // the restore no-ops if the opener is gone (accepted R48 W2 class).
  const rejectExpOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!rejectExp) return;
    rejectExpOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [rejectExp]);
  const rejectPayoutOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!rejectPayout) return;
    rejectPayoutOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [rejectPayout]);
  // [R62-C/2] R48-c focus-restore for the pay dialog: openers are the payout
  // row's Mark-paid button (desktop table + mobile card)
  const payTargetOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!payTarget) return;
    payTargetOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [payTarget]);
  // Round-4 [C-F11]: resolve / dismiss are irreversible, so confirm first like the
  // other destructive admin ops (pause/suspend/reject pattern)
  const [reportTarget, setReportTarget] = useState<{
    report: ReportDTO;
    action: "resolve" | "dismiss";
  } | null>(null);
  // [R5-D-7] reported POST/REVIEW content can be removed outright:
  // irreversible, so confirm first like every other destructive admin op
  const [deleteContentTarget, setDeleteContentTarget] = useState<ReportDTO | null>(null);
  // [A3-M4/R63] reported COMMUNITY deletion — the irreversible cascade
  // (community + memberships + posts via DELETE /api/admin/communities/:id):
  // confirm-first like deleteContent above
  const [communityTarget, setCommunityTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  // [W3-rest-2/R54] R48-c focus-restore for the five confirm AlertDialogs: the
  // openers are the live listing row's Pause button, the archived row's
  // Activate button, the user row's Suspend/Restore control (desktop action
  // menu item, mobile card button) and the report card's Resolve/Dismiss and
  // Delete content buttons. Radix's AlertDialog is trigger-less here, so its
  // default close-focus is the no-trigger no-op (focus lands on <body>;
  // the Cancel button only receives focus on mount); overriding it to the
  // opener is deliberate parity with the Dialog family. The iso layout effect captures activeElement before
  // Radix's mount-focus steals it; every action path mutates or removes rows
  // (status flips re-render the rows, deleteContent removes the row), so the
  // restore no-ops when the opener is gone (accepted R48 W2 class).
  const pauseTargetOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!pauseTarget) return;
    pauseTargetOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [pauseTarget]);
  const activateTargetOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!activateTarget) return;
    activateTargetOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [activateTarget]);
  const suspendTargetOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!suspendTarget) return;
    suspendTargetOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [suspendTarget]);
  // [R62-C/1] R48-c focus-restore for the demote dialog: openers are the
  // user row's Remove-host control (desktop action-menu item, mobile card
  // button), still mounted while the dialog runs
  const demoteTargetOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!demoteTarget) return;
    demoteTargetOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [demoteTarget]);
  const reportTargetOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!reportTarget) return;
    reportTargetOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [reportTarget]);
  const deleteContentTargetOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!deleteContentTarget) return;
    deleteContentTargetOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [deleteContentTarget]);
  // [A3-M4/R63] R48-c focus-restore for the delete-community dialog: openers
  // are the moderation row's Delete-community control (desktop action-menu
  // item, mobile card button)
  const communityTargetOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!communityTarget) return;
    communityTargetOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [communityTarget]);

  // [R14-C] freshness label timestamp — stamped on every successful data load
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const promptedRef = useRef(false);

  const isAdmin = user?.role === "ADMIN";
  const showSkeleton = loading && !data;
  const showError = !!error && !data;

  // nudge the auth modal once when signed out
  useEffect(() => {
    if (!user && !promptedRef.current) {
      promptedRef.current = true;
      requireAuth("Sign in as an admin to open the console");
    }
  }, [user, requireAuth]);

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const d = await get<AdminOverview>("/api/admin/overview");
      setData(d);
      // [R14-C] stamp the freshness label on every successful data load
      setLastUpdated(new Date());
    } catch (e) {
      if (!silent) {
        setError(e instanceof Error ? e.message : "Could not load admin data");
      }
      // silent refresh failures keep stale data on screen (no flicker)
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  // auto-refetch every 30s, silent, keeps stale data displayed
  // [R64-A] guard: the refresh only swaps the overview payload (`data`). A
  // tab holding a server page (active q/status/cursor) reads its rows from
  // the server-tab hook state, which this refresh never touches — stats and
  // the OTHER tabs' payload slices refresh as before while the guarded
  // tab's rows stay put (no stomp); the simplest of the two safe options
  // the round brief allowed (skip the tab's rows / merge stats only).
  useEffect(() => {
    if (!isAdmin) return;
    const id = setInterval(() => {
      if (document.hidden) return; // skip network churn while the tab is hidden (A6-17)
      void load(true);
    }, 30000);
    // Round-4 [E-F4]: catch up with one refresh when the tab becomes visible again
    const onVisible = () => {
      if (!document.hidden) void load(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isAdmin, load]);

  // ---------- actions ----------

  const doAction = useCallback(
    async (
      key: string,
      path: string,
      body: Record<string, unknown>,
      successMsg: string
    ): Promise<boolean> => {
      if (busyKey) return false;
      setBusyKey(key);
      try {
        await patch(path, body);
        toast.success(successMsg);
        await load(true);
        // [R64-A] post-action truth: every tab holding a server page
        // re-fetches its page 1 with the same q/status (appended depth
        // resets — Load more restores it on demand); tabs without server
        // state are already covered by the payload refresh above
        Object.values(tabRefreshRef.current).forEach((fn) => fn());
        return true;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Action failed, try again");
        return false;
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, load]
  );

  const userAction = (u: AdminUserRow, action: "promote_host" | "demote_host", msg: string) =>
    doAction(`user:${u.id}:${action}`, `/api/admin/users/${u.id}`, { action }, msg);

  const confirmUserStatus = async () => {
    if (!suspendTarget) return;
    const { user: u, action } = suspendTarget;
    const msg =
      action === "activate"
        ? `${u.name}'s account is restored`
        : `${u.name} suspended, their listings are paused`;
    const done = await doAction(
      `user:${u.id}:${action}`,
      `/api/admin/users/${u.id}`,
      { action },
      msg
    );
    if (done) setSuspendTarget(null);
  };

  // [R62-C/1] demote_host goes through the confirm dialog (same
  // dialog-then-act flow as suspend); userAction stays the direct path for
  // the non-destructive promote_host only.
  const confirmUserDemote = async () => {
    if (!demoteTarget) return;
    const u = demoteTarget;
    const done = await userAction(
      u,
      "demote_host",
      `Host access removed for ${u.name}`
    );
    if (done) setDemoteTarget(null);
  };

  const approveExp = (exp: AdminExperienceRow) =>
    doAction(
      `exp:${exp.id}:approve`,
      `/api/admin/experiences/${exp.id}`,
      { action: "approve" },
      `"${exp.title}" approved, host notified`
    );

  // J1-6: the API exposes pause (hide without deleting) and, since "approve"
  // is the action that clears the admin lock (suspendedByAdmin: false), we
  // surface it as "Activate" for paused listings.
  const pauseExp = (exp: AdminExperienceRow) =>
    doAction(
      `exp:${exp.id}:pause`,
      `/api/admin/experiences/${exp.id}`,
      { action: "pause" },
      `"${exp.title}" paused and hidden from discover`
    );

  const activateExp = (exp: AdminExperienceRow) =>
    doAction(
      `exp:${exp.id}:activate`,
      `/api/admin/experiences/${exp.id}`,
      { action: "approve" },
      `"${exp.title}" is live again`
    );

  const toggleFeature = (exp: AdminExperienceRow) =>
    doAction(
      `exp:${exp.id}:feature`,
      `/api/admin/experiences/${exp.id}`,
      { action: exp.featured ? "unfeature" : "feature" },
      exp.featured ? `"${exp.title}" removed from featured` : `"${exp.title}" is now featured`
    );

  const confirmPauseExp = async () => {
    if (!pauseTarget) return;
    const exp = pauseTarget;
    const done = await pauseExp(exp);
    if (done) setPauseTarget(null);
  };

  const confirmActivateExp = async () => {
    if (!activateTarget) return;
    const exp = activateTarget;
    const done = await activateExp(exp);
    if (done) setActivateTarget(null);
  };

  const confirmRejectExp = async () => {
    if (!rejectExp) return;
    const note = rejectExpNote.trim();
    const done = await doAction(
      `exp:${rejectExp.id}:reject`,
      `/api/admin/experiences/${rejectExp.id}`,
      { action: "reject", ...(note ? { note } : {}) },
      `"${rejectExp.title}" rejected`
    );
    if (done) {
      setRejectExp(null);
      setRejectExpNote("");
    }
  };

  const confirmRejectPayout = async () => {
    if (!rejectPayout) return;
    const note = rejectPayoutNote.trim();
    const done = await doAction(
      `payout:${rejectPayout.id}:reject`,
      `/api/admin/payouts/${rejectPayout.id}`,
      { action: "reject", ...(note ? { note } : {}) },
      `Payout request from ${rejectPayout.hostName} rejected`
    );
    if (done) {
      setRejectPayout(null);
      setRejectPayoutNote("");
    }
  };

  // [R62-C/2] pay now goes through the confirm dialog (note + method select);
  // both optional fields pass through to the PATCH — the API already accepts
  // them (note max 200, UPPER_SNAKE method).
  const confirmPayPayout = async () => {
    if (!payTarget) return;
    const p = payTarget;
    const note = payNote.trim();
    const done = await doAction(
      `payout:${p.id}:pay`,
      `/api/admin/payouts/${p.id}`,
      { action: "pay", ...(note ? { note } : {}), method: payMethod },
      `${formatUsd(p.amount)} payout sent to ${p.hostName}`
    );
    if (done) {
      setPayTarget(null);
      setPayNote("");
    }
  };

  const reportAction = (r: ReportDTO, action: "resolve" | "dismiss") =>
    doAction(
      `report:${r.id}:${action}`,
      `/api/admin/reports/${r.id}`,
      { action },
      action === "resolve" ? "Report resolved" : "Report dismissed, no action needed"
    );

  const confirmReportAction = async () => {
    if (!reportTarget) return;
    const done = await reportAction(reportTarget.report, reportTarget.action);
    if (done) setReportTarget(null);
  };

  // [R5-D-7] destructive content removal goes through DELETE, not PATCH. Same
  // busy/toast/refresh semantics as doAction
  const doDeleteAction = useCallback(
    async (key: string, path: string, successMsg: string): Promise<boolean> => {
      if (busyKey) return false;
      setBusyKey(key);
      try {
        await del(path);
        toast.success(successMsg);
        await load(true);
        // [R64-A] post-action truth: every tab holding a server page
        // re-fetches its page 1 with the same q/status (appended depth
        // resets — Load more restores it on demand); tabs without server
        // state are already covered by the payload refresh above
        Object.values(tabRefreshRef.current).forEach((fn) => fn());
        return true;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Action failed, try again");
        return false;
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, load]
  );

  // [R5-D-7] the endpoint removes the reported POST/REVIEW, actions its pending
  // reports and notifies every reporter
  const confirmDeleteContent = async () => {
    if (!deleteContentTarget) return;
    const r = deleteContentTarget;
    const done = await doDeleteAction(
      `report:${r.id}:delete`,
      `/api/admin/${r.targetType === "POST" ? "posts" : "reviews"}/${r.targetId}`,
      `Reported ${r.targetType === "POST" ? "post" : "review"} removed, reporters notified`
    );
    if (done) setDeleteContentTarget(null);
  };

  // [A3-M4/R63] the endpoint removes the reported community and cascades its
  // memberships + posts (irreversible); same busy/toast/refresh semantics
  const confirmDeleteCommunity = async () => {
    if (!communityTarget) return;
    const done = await doDeleteAction(
      `community:${communityTarget.id}:delete`,
      `/api/admin/communities/${communityTarget.id}`,
      "Community deleted"
    );
    if (done) setCommunityTarget(null);
  };

  // ---------- derived ----------

  const stats = data?.stats ?? null;

  // sr-only chart summaries computed from the data (G1-13)
  const signups = stats?.signupsByMonth ?? [];
  const signupsSummary =
    signups.length > 0
      ? `Signups trended ${signups.at(-1)!.count >= (signups[0]?.count ?? 0) ? "up" : "down"} from ${fmtInt(signups[0]?.count ?? 0)} to ${fmtInt(signups.at(-1)!.count)} over the last ${signups.length} months`
      : "No signup data yet";
  const monthly = stats?.bookingsByMonth ?? [];
  const bookingsSummary =
    monthly.length > 0
      ? `Bookings and gross booking value across the last ${monthly.length} months. Latest month: ${fmtInt(monthly.at(-1)?.bookings ?? 0)} bookings, ${formatUsd(monthly.at(-1)?.gmv ?? 0)} GMV`
      : "No booking data yet";

  // [R64-A] the three approvals sections re-lens the listings source — the
  // server page once a search/load-more ran, the payload slice otherwise —
  // so a search narrows every section and Load more deepens them all
  const pendingExps = useMemo(
    () => experiencesTab.rows.filter((e) => e.status === "PENDING"),
    [experiencesTab.rows]
  );
  const liveExps = useMemo(
    () => experiencesTab.rows.filter((e) => e.status === "APPROVED"),
    [experiencesTab.rows]
  );
  const archivedExps = useMemo(
    () => experiencesTab.rows.filter((e) => e.status === "REJECTED" || e.status === "PAUSED"),
    [experiencesTab.rows]
  );
  const openReports = useMemo(
    () => data?.reports.filter((r) => r.status === "OPEN") ?? [],
    [data]
  );
  const pendingPayouts = useMemo(
    () => data?.payouts.filter((p) => p.status === "PENDING") ?? [],
    [data]
  );

  // [R61/2-b] search + role/status facets compose client-side over the loaded
  // slice (the route caps at take:200 — see the tab's raw-keyed footnote)
  // [R64-A] q + status moved server-side (?tab=users): this filter now
  // narrows the ROLE facet (no server role param) and keeps the status check
  // as an in-flight grace — the pill flips before the page lands, and the
  // check is a no-op once it does (every server row already matches). The
  // client-side q check is gone: the server's `contains` is the single
  // source of truth, so rows beyond the old take:200 window are reachable.
  const filteredUsers = useMemo(() => {
    const rows = usersTab.rows;
    return rows.filter(
      (u) =>
        (roleFilter === "ALL" || u.role === roleFilter) &&
        (statusFilter === "ALL" || u.status === statusFilter)
    );
  }, [usersTab.rows, roleFilter, statusFilter]);

  // [R61/2-b] facet pill counts — slice-relative, mirroring the reports-tab
  // pills' grammar (those count the same capped take:100 array); the at-cap
  // footnote carries the truncation honesty when the route clips at take:200
  // [R64-A] "the slice" is now the LOADED source (server page or payload
  // slice) — the exact total rides the upgraded disclosure below
  const userRoleCounts = useMemo(() => {
    const rows = usersTab.rows;
    return {
      ALL: rows.length,
      GUEST: rows.filter((u) => u.role === "GUEST").length,
      HOST: rows.filter((u) => u.role === "HOST").length,
      BUSINESS: rows.filter((u) => u.role === "BUSINESS").length,
      ADMIN: rows.filter((u) => u.role === "ADMIN").length,
    } as Record<RoleFilter, number>;
  }, [usersTab.rows]);
  const userStatusCounts = useMemo(() => {
    const rows = usersTab.rows;
    return {
      ALL: rows.length,
      ACTIVE: rows.filter((u) => u.status === "ACTIVE").length,
      SUSPENDED: rows.filter((u) => u.status === "SUSPENDED").length,
    } as Record<UserStatusFilter, number>;
  }, [usersTab.rows]);

  // [R64-A] pill counts stay slice-relative over the LOADED rows (server
  // page or payload slice) — the exact server total rides the upgraded
  // disclosure below instead
  const reportCounts = useMemo(() => {
    const rows = reportsTab.rows;
    return {
      ALL: rows.length,
      OPEN: rows.filter((r) => r.status === "OPEN").length,
      RESOLVED: rows.filter((r) => r.status === "RESOLVED").length,
      DISMISSED: rows.filter((r) => r.status === "DISMISSED").length,
    } as Record<ReportFilter, number>;
  }, [reportsTab.rows]);

  // [R64-A] the status lens drives the server `status` param too — the
  // client-side check stays as an in-flight grace (no-op once the page lands)
  const filteredReports = useMemo(() => {
    const rows = reportsTab.rows;
    return reportFilter === "ALL" ? rows : rows.filter((r) => r.status === reportFilter);
  }, [reportsTab.rows, reportFilter]);

  // [R61/2-b] moderation queue — the reported COMMUNITY CONTENT subset
  // (POST + REVIEW target types) of the same reports array the Reports tab
  // renders as cards. [A3-M4/R63] communities reportable + actionable:
  // COMMUNITY joins the subset (its destructive path is the guarded
  // DELETE /api/admin/communities/:id cascade). A re-lens, not a second
  // data source: the route's take:100 cap and the report status field
  // (OPEN|RESOLVED|DISMISSED — the schema supports dismiss/resolve and
  // those endpoints already exist) are reused as-is. USER/EXPERIENCE
  // complaints stay in the Reports tab (account/listing moderation, not
  // content).
  // [R64-A] the moderation queue stays a client-side re-lens over the
  // PAYLOAD slice (the R61 design — no server wiring of its own); its
  // at-cap disclosure below points to the Reports tab's server search,
  // which now reaches beyond the take:100 window.
  const contentReports = useMemo(
    () =>
      (data?.reports ?? []).filter(
        (r) =>
          r.targetType === "POST" ||
          r.targetType === "REVIEW" ||
          r.targetType === "COMMUNITY"
      ),
    [data]
  );
  const moderationCounts = useMemo(() => {
    const open = contentReports.filter((r) => r.status === "OPEN").length;
    return {
      ALL: contentReports.length,
      OPEN: open,
      RESOLVED: contentReports.filter((r) => r.status === "RESOLVED").length,
      DISMISSED: contentReports.filter((r) => r.status === "DISMISSED").length,
    } as Record<ReportFilter, number>;
  }, [contentReports]);
  // default "Open", or "All" when nothing is open but history exists; an
  // admin's own pick always wins
  const moderationFilter: ReportFilter =
    moderationPick ?? (moderationCounts.OPEN === 0 && moderationCounts.ALL > 0 ? "ALL" : "OPEN");
  const filteredModeration = useMemo(
    () =>
      moderationFilter === "ALL"
        ? contentReports
        : contentReports.filter((r) => r.status === moderationFilter),
    [contentReports, moderationFilter]
  );

  // [R64-A] the payout KPI cards stay KPIs of the OVERVIEW payload slice
  // (exactly today's semantics): a search on the table must not silently
  // re-scope the "pending awaiting transfer" headline, which the admin
  // reads as the marketplace total — the searchable table itself reads
  // payoutsTab.rows below.
  const payoutTotals = useMemo(() => {
    let pending = 0;
    let paid = 0;
    let pendingCount = 0;
    let paidCount = 0;
    for (const p of data?.payouts ?? []) {
      if (p.status === "PENDING") {
        pending += p.amount;
        pendingCount++;
      } else if (p.status === "PAID") {
        paid += p.amount;
        paidCount++;
      }
    }
    return { pending, paid, pendingCount, paidCount };
  }, [data]);

  // [R60-C] true when any payout row carries a stored rejection note — gates
  // the desktop table's trailing Note column (and its wider min-width) so
  // note-less datasets render exactly as before
  // [R64-A] the gate follows the VISIBLE rows now (the server page once a
  // search/load-more ran) — a searched subset without notes renders the
  // table exactly as a note-less dataset always did
  const anyPayoutNote = payoutsTab.rows.some((p) => p.note);

  // [R64-A] the overview's recent-bookings card is the bookings server
  // tab's client: the first paint shows the payload's first 15 rows (exactly
  // the old slice), a search or Load more switches to the server page's full
  // rows (the mobile cards keep the 15-row stack + their disclosure)
  const visibleBookings = bookingsTab.serverMode
    ? bookingsTab.rows
    : bookingsTab.rows.slice(0, 15);

  const kpis = useMemo<KpiDef[]>(() => {
    if (!stats) return [];
    // no vs-last-month chips: only monthly totals exist and the newest bucket
    // is the in-progress month, so any delta would compare partial vs full
    return [
      {
        label: "Total users",
        value: fmtInt(stats.users),
        icon: Users2,
        iconCls: "bg-flame/10 text-flame-deep",
        trend: null,
        sub: `${fmtInt(stats.hosts)} hosts · ${fmtInt(stats.businesses)} businesses`,
      },
      {
        label: "Bookings",
        value: fmtInt(stats.bookings),
        icon: CalendarCheck,
        iconCls: "bg-success/12 text-success-strong",
        trend: null,
        sub: "all-time, excl. cancellations",
      },
      {
        label: "GMV",
        value: formatUsd(stats.gmv),
        icon: Banknote,
        iconCls: "bg-warning/12 text-warning-strong",
        trend: null,
        // [R45-D4] fees + refunds folded into the GMV card as sub-lines —
        // two full tiles for non-actionable lifetime reads were trophies,
        // and the strip is 6 tiles (4 metrics + 2 jump CTAs) now
        sub: `fees ${formatUsd(stats.revenue)} · ${formatUsd(stats.refunds)} refunded`,
      },
      {
        label: "Active experiences",
        value: fmtInt(stats.experiences),
        icon: MapPin,
        iconCls: "bg-success/12 text-success-strong",
        trend: null,
        sub: "live & bookable",
      },
      {
        label: "Pending approvals",
        value: fmtInt(stats.pendingExperiences),
        icon: Hourglass,
        iconCls: "bg-warning/12 text-warning-strong",
        trend: null,
        sub: "queue needs review",
        onClick: () => setTab("approvals"),
        cta: "Review",
      },
      {
        label: "Open reports",
        value: fmtInt(stats.openReports),
        icon: Flag,
        iconCls: "bg-destructive/10 text-destructive",
        trend: null,
        sub: `${fmtInt(stats.suspendedUsers)} suspended users`,
        onClick: () => setTab("reports"),
        cta: "Triage",
      },
    ];
  }, [stats]);

  // ---------- auth gates ----------

  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 sm:px-6">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="rounded-2xl border border-border bg-card p-10 text-center"
        >
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-flame-gradient">
            <ShieldCheck size={26} className="text-white" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold">Admin console</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Sign in as an admin to open the console and moderate the marketplace.
          </p>
          <Button
            variant="flame"
            className="mt-6 rounded-full px-6"
            onClick={() => requireAuth("Sign in as an admin to open the console")}
          >
            Sign in
          </Button>
        </motion.div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 sm:px-6">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="rounded-2xl border border-border bg-card p-10 text-center"
        >
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-destructive/10">
            <ShieldAlert size={26} className="text-destructive" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold">Admins only</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This area is restricted to VYBE administrators. Your account does not have console
            access.
          </p>
          <Button
            variant="outline"
            className="mt-6 rounded-full px-6 font-bold"
            onClick={() => navigate({ name: "discover" })}
          >
            Back to discover
          </Button>
        </motion.div>
      </div>
    );
  }

  // ---------- main console ----------

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {/* ===== header band =====
          [R45-D1] the quiet PageHeader grammar (host dashboard's pattern):
          the ink banner duplicated the KPI strip below 1:1 and signaled
          freshness three ways — title + one merged Updated·Refresh chip now; */}
      <motion.header
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: "easeOut" }}
        className="rounded-2xl border border-border bg-card"
      >
        <div className="flex flex-col gap-4 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3.5">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-flame/10 text-flame-deep">
              <ShieldCheck size={19} />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                Admin console
              </h1>
              <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                {/* [R59/D-10] LiveDateStamp owns the 30s tick (see its definition) */}
                <LiveDateStamp />
                {user.name}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {lastUpdated && (
              <span className="text-xs font-medium text-muted-foreground">
                {/* [R58/N1-reviewer] time-only refresh stamp — deliberate
                    variant (no date part; the audit covers date formats) */}
                Updated {lastUpdated.toLocaleTimeString("en-US")}
              </span>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void load()}
              disabled={loading}
              className="rounded-full"
              aria-label="Refresh admin data"
            >
              <RefreshCw size={14} className={cn(loading && "animate-spin")} />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
          </div>
        </div>
      </motion.header>

      {/* ===== tabs ===== */}
      <Tabs value={tab} onValueChange={setTab} className="mt-6">
        <div
          ref={tabStripRef}
          className="overflow-x-auto no-scrollbar pb-1 max-sm:pe-8 max-sm:[mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)]"
        >
          <TabsList className="h-auto w-fit rounded-full p-1">
            <TabsTrigger value="overview" className="rounded-full px-4 py-2 text-sm font-semibold">
              Overview
            </TabsTrigger>
            <TabsTrigger
              value="approvals"
              className="rounded-full px-4 py-2 text-sm font-semibold"
            >
              Approvals
              {pendingExps.length > 0 && (
                <CountBadge count={pendingExps.length} className="ms-1 h-5 min-w-5 px-1.5" />
              )}
            </TabsTrigger>
            <TabsTrigger value="users" className="rounded-full px-4 py-2 text-sm font-semibold">
              Users
            </TabsTrigger>
            <TabsTrigger value="reports" className="rounded-full px-4 py-2 text-sm font-semibold">
              Reports
              {openReports.length > 0 && (
                <CountBadge count={openReports.length} className="ms-1 h-5 min-w-5 px-1.5" />
              )}
            </TabsTrigger>
            {/* [R61/2-b] community-content moderation queue (POST/REVIEW reports
                — the tab badge counts OPEN content reports).
                [A3-M4/R63] COMMUNITY reports joined the queue */}
            <TabsTrigger value="moderation" className="rounded-full px-4 py-2 text-sm font-semibold">
              Moderation
              {moderationCounts.OPEN > 0 && (
                <CountBadge
                  count={moderationCounts.OPEN}
                  className="ms-1 h-5 min-w-5 bg-destructive/10 px-1.5 text-destructive"
                />
              )}
            </TabsTrigger>
            <TabsTrigger value="payouts" className="rounded-full px-4 py-2 text-sm font-semibold">
              Payouts
              {pendingPayouts.length > 0 && (
                <CountBadge count={pendingPayouts.length} className="ms-1 h-5 min-w-5 px-1.5" />
              )}
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ---------- OVERVIEW ---------- */}
        <TabsContent value="overview" className="mt-6">
          {showSkeleton ? (
            <AdminSkeleton />
          ) : showError && error ? (
            <ErrorState message={error} onRetry={() => void load()} />
          ) : stats ? (
            <motion.div
              key="overview"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="space-y-6"
            >
              {/* KPI cards */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {kpis.map((k, i) => (
                  <KpiCard key={k.label} kpi={k} index={i} />
                ))}
              </div>

              {/* charts */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-border bg-card p-5">
                  <h2 className="font-display text-base font-bold">Signups</h2>
                  <p className="text-xs text-muted-foreground">New accounts per month</p>
                  <div className="mt-4 h-60">
                    <figure className="h-full">
                      <div
                        role="img"
                        aria-label={`Monthly signups bar chart: ${signupsSummary}`}
                        className="h-full"
                      >
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={stats.signupsByMonth}
                            margin={{ top: 4, right: 4, left: -18, bottom: 0 }}
                          >
                            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                            <XAxis
                              dataKey="month"
                              tickLine={false}
                              axisLine={false}
                              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                            />
                            <YAxis
                              allowDecimals={false}
                              tickLine={false}
                              axisLine={false}
                              width={38}
                              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                            />
                            <RTooltip
                              cursor={{ fill: "color-mix(in oklab, var(--flame) 7%, transparent)" }}
                              content={<ChartTip />}
                            />
                            <Bar
                              dataKey="count"
                              name="Signups"
                              fill="var(--flame)"
                              radius={[6, 6, 0, 0]}
                              maxBarSize={30}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <figcaption className="sr-only">{signupsSummary}</figcaption>
                    </figure>
                  </div>
                </div>

                <div className="rounded-2xl border border-border bg-card p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-bold">Bookings &amp; GMV</h2>
                      <p className="text-xs text-muted-foreground">Monthly volume and value</p>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-semibold text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ background: "var(--chart-2)" }}
                        />
                        Bookings
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ background: "var(--flame)" }}
                        />
                        GMV
                      </span>
                    </div>
                  </div>
                  <div className="mt-4 h-60">
                    <figure className="h-full">
                      <div
                        role="img"
                        aria-label={`Monthly bookings and GMV bar chart: ${bookingsSummary}`}
                        className="h-full"
                      >
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={stats.bookingsByMonth}
                            margin={{ top: 4, right: 4, left: -18, bottom: 0 }}
                          >
                            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                            <XAxis
                              dataKey="month"
                              tickLine={false}
                              axisLine={false}
                              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                            />
                            <YAxis
                              yAxisId="count"
                              allowDecimals={false}
                              tickLine={false}
                              axisLine={false}
                              width={38}
                              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                            />
                            <YAxis
                              yAxisId="gmv"
                              orientation="right"
                              tickLine={false}
                              axisLine={false}
                              width={44}
                              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                              tickFormatter={(v: number) =>
                                v >= 1000
                                  ? `$${(v / 1000).toFixed(v < 10000 ? 1 : 0).replace(/\.0$/, "")}k`
                                  : `$${Math.round(v)}`
                              }
                            />
                            <RTooltip
                              cursor={{ fill: "color-mix(in oklab, var(--flame) 7%, transparent)" }}
                              content={<ChartTip moneyKeys={["GMV"]} />}
                            />
                            <Bar
                              yAxisId="count"
                              dataKey="bookings"
                              name="Bookings"
                              fill="var(--chart-2)"
                              radius={[6, 6, 0, 0]}
                              maxBarSize={26}
                            />
                            <Bar
                              yAxisId="gmv"
                              dataKey="gmv"
                              name="GMV"
                              fill="var(--flame)"
                              radius={[6, 6, 0, 0]}
                              maxBarSize={26}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <figcaption className="sr-only">{bookingsSummary}</figcaption>
                    </figure>
                  </div>
                </div>
              </div>

              {/* recent bookings */}
              <div className="rounded-2xl border border-border bg-card p-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold">Recent bookings</h2>
                    {/* [R64-A] the count moved out of the subtitle (Load more
                        grows the list past any fixed "15") — the chip carries
                        the live count; the subtitle stays descriptive */}
                    <p className="text-xs text-muted-foreground">
                      Latest bookings across the marketplace
                    </p>
                  </div>
                  <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-bold text-muted-foreground">
                    {fmtInt(visibleBookings.length)} shown
                  </span>
                </div>
                {/* [R64-A] server-backed booking search (?tab=bookings&q=) —
                    code, guest, host, experience title; the users-tab input
                    grammar (44px target) */}
                <div className="relative mt-3 w-full sm:ms-auto sm:w-72">
                  <Search
                    size={15}
                    className="absolute start-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    value={bookingQuery}
                    onChange={(e) => setBookingQuery(e.target.value)}
                    placeholder="Search code, guest, host…"
                    className="h-11 rounded-full ps-10"
                    aria-label="Search bookings"
                    aria-controls="admin-bookings-table"
                  />
                </div>
                <div id="admin-bookings-table" className="mt-4 overflow-x-auto vybe-scroll rounded-xl border border-border hidden md:block">
                  {visibleBookings.length > 0 ? (
                    <Table className="min-w-[520px] lg:min-w-[720px]">
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="pl-4">Code</TableHead>
                          <TableHead>Guest</TableHead>
                          <TableHead>Experience</TableHead>
                          <TableHead className="hidden lg:table-cell">Starts</TableHead>
                          <TableHead className="hidden text-right lg:table-cell">Guests</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                          <TableHead className="pr-4 text-right">Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visibleBookings.map((b) => (
                          <TableRow key={b.id}>
                            <TableCell className="pl-4 font-mono text-xs font-semibold text-muted-foreground">
                              {b.code}
                            </TableCell>
                            <TableCell className="font-medium">{b.guestName}</TableCell>
                            <TableCell className="max-w-56 truncate">{b.experienceTitle}</TableCell>
                            <TableCell className="hidden text-muted-foreground lg:table-cell">
                              {fmtDateTime(b.startAt)}
                            </TableCell>
                            <TableCell className="hidden text-right lg:table-cell">{b.guests}</TableCell>
                            <TableCell className="text-right font-display font-bold">
                              {formatUsd(b.totalAmount)}
                            </TableCell>
                            <TableCell className="pr-4 text-right">
                              <StatusBadge status={b.status} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    /* [R61/2-b] shared EmptyState (bits) replaces the hand-rolled
                       inline pair; inside the desktop scroll box the atom's
                       dashed card chrome yields to the container frame */
                    <EmptyState
                      icon={CalendarCheck}
                      title="No bookings yet"
                      body="The marketplace is quiet — bookings will appear here."
                      className="rounded-xl border-none p-8 sm:p-10"
                    />
                  )}
                </div>
                {/* mobile: stacked cards instead of sideways scroll (F1-7) */}
                <div className="mt-4 space-y-2 md:hidden">
                  {/* Load more below reveals the rest: the 15-row first paint
                      widens to the server page once it runs */}
                  {bookingsTab.rows.length > 0 ? (
                    visibleBookings.map((b) => <MobileBookingCard key={b.id} booking={b} />)
                  ) : (
                    <EmptyState
                      icon={CalendarCheck}
                      title="No bookings yet"
                      body="The marketplace is quiet — bookings will appear here."
                      /* [R61/2-b] mobile-sized padding (the CommunitiesView
                         feed-empty precedent) */
                      className="p-6 sm:p-8"
                    />
                  )}
                </div>

                {/* [R64-A] server-tab feedback + continuation (bookings) —
                    the search fetches ?tab=bookings pages; Load more follows
                    nextCursor (null = last page, button hidden) */}
                {bookingsTab.error && (
                  <TabErrorBanner message={bookingsTab.error} onRetry={bookingsTab.retry} />
                )}
                {bookingsTab.loading && <TabFetchingRow label="Searching bookings…" />}
                {bookingsTab.nextCursor && (
                  <TabLoadMore
                    label="Load more bookings"
                    loading={bookingsTab.loading}
                    disabled={busyKey !== null}
                    onClick={bookingsTab.loadMore}
                    controls="admin-bookings-table"
                  />
                )}
              </div>
            </motion.div>
          ) : null}
        </TabsContent>

        {/* ---------- APPROVALS ---------- */}
        <TabsContent value="approvals" className="mt-6">
          {showSkeleton ? (
            <AdminSkeleton />
          ) : showError && error ? (
            <ErrorState message={error} onRetry={() => void load()} />
          ) : (
            <motion.div
              key="approvals"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
            >
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold">Moderation queue</h2>
                  <p className="text-sm text-muted-foreground">
                    {pendingExps.length === 0
                      ? "Nothing waiting: new submissions appear automatically."
                      : `${pendingExps.length} listing${pendingExps.length === 1 ? "" : "s"} awaiting review`}
                  </p>
                </div>
                {/* [R64-A] server-backed listing search (?tab=experiences&q=) —
                    title, city, host name, category; the three sections below
                    (queue / archived / live) re-lens the server rows, and Load
                    more at the tab bottom deepens every section at once */}
                <div className="relative w-full sm:w-72">
                  <Search
                    size={15}
                    className="absolute start-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    value={experiencesTab.query}
                    onChange={(e) => experiencesTab.setQuery(e.target.value)}
                    placeholder="Search listings, cities, hosts…"
                    className="h-11 rounded-full ps-10"
                    aria-label="Search listings"
                    aria-controls="admin-approvals-queue"
                  />
                </div>
              </div>

              {pendingExps.length === 0 ? (
                <EmptyState
                  icon={PartyPopper}
                  title="Queue is clear, nice work!"
                  body="Every submission has been reviewed. New listings land here automatically."
                  action={
                    <Button
                      variant="outline"
                      className="rounded-full"
                      onClick={() => setTab("overview")}
                    >
                      Back to overview
                    </Button>
                  }
                />
              ) : (
                <div id="admin-approvals-queue" className="grid gap-4 lg:grid-cols-2">
                  {pendingExps.map((exp) => (
                    <ApprovalCard
                      key={exp.id}
                      exp={exp}
                      busy={busyKey !== null}
                      onApprove={() => void approveExp(exp)}
                      onReject={() => {
                        // [B-6/R51-N1/R54] prefill the stored reason: re-rejecting
                        // without retyping sent an empty note and silently wiped
                        // the persisted rejectionNote server-side; null stays blank.
                        // slice(0,300) mirrors the server's cap (reviewer N3, defensive)
                        setRejectExpNote((exp.rejectionNote ?? "").slice(0, 300));
                        setRejectExp(exp);
                      }}
                      onFeature={() => void toggleFeature(exp)}
                      onPreview={() => navigate({ name: "experience", id: exp.id })}
                    />
                  ))}
                </div>
              )}

              {archivedExps.length > 0 && (
                <div className="mt-6">
                  <button
                    onClick={() => setShowArchived((s) => !s)}
                    className="flex w-full items-center justify-between rounded-2xl border border-border bg-card px-4 py-3 text-start transition-colors hover:bg-muted/40"
                    aria-expanded={showArchived}
                  >
                    <span className="flex items-center gap-2 text-sm font-bold">
                      <ChevronDown
                        size={16}
                        className={cn("transition-transform", showArchived && "rotate-180")}
                      />
                      Rejected &amp; paused
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold text-muted-foreground">
                        {archivedExps.length}
                      </span>
                    </span>
                    <span className="text-xs font-semibold text-muted-foreground">
                      {showArchived ? "Hide" : "Show"}
                    </span>
                  </button>
                  {showArchived && (
                    <div className="mt-3 max-h-96 space-y-2 overflow-y-auto vybe-scroll pr-1">
                      {archivedExps.map((exp) => (
                        <ArchivedRow
                          key={exp.id}
                          exp={exp}
                          busy={busyKey !== null}
                          onApprove={() => void approveExp(exp)}
                          onActivate={() => setActivateTarget(exp)}
                          onFeature={() => void toggleFeature(exp)}
                          onPreview={() => navigate({ name: "experience", id: exp.id })}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* live listings: contextual Pause so APPROVED listings can be hidden without rejection (J1-6) */}
              {liveExps.length > 0 && (
                <div className="mt-6">
                  <button
                    onClick={() => setShowLive((s) => !s)}
                    className="flex w-full items-center justify-between rounded-2xl border border-border bg-card px-4 py-3 text-start transition-colors hover:bg-muted/40"
                    aria-expanded={showLive}
                  >
                    <span className="flex items-center gap-2 text-sm font-bold">
                      <ChevronDown
                        size={16}
                        className={cn("transition-transform", showLive && "rotate-180")}
                      />
                      Live &amp; bookable
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold text-muted-foreground">
                        {liveExps.length}
                      </span>
                    </span>
                    <span className="text-xs font-semibold text-muted-foreground">
                      {showLive ? "Hide" : "Show"}
                    </span>
                  </button>
                  {showLive && (
                    <div className="mt-3 max-h-96 space-y-2 overflow-y-auto vybe-scroll pr-1">
                      {liveExps.map((exp) => (
                        <LiveListingRow
                          key={exp.id}
                          exp={exp}
                          busy={busyKey !== null}
                          onPause={() => setPauseTarget(exp)}
                          onFeature={() => void toggleFeature(exp)}
                          onPreview={() => navigate({ name: "experience", id: exp.id })}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* [R64-A] server-tab feedback + continuation (listings) — the
                  search fetches ?tab=experiences pages over title/city/host/
                  category; Load more follows nextCursor (null = last page,
                  button hidden) and deepens every section above */}
              {experiencesTab.error && (
                <TabErrorBanner message={experiencesTab.error} onRetry={experiencesTab.retry} />
              )}
              {experiencesTab.loading && <TabFetchingRow label="Searching listings…" />}
              {experiencesTab.nextCursor &&
                (pendingExps.length > 0 ||
                  (showArchived && archivedExps.length > 0) ||
                  (showLive && liveExps.length > 0)) && (
                <TabLoadMore
                  label="Load more listings"
                  loading={experiencesTab.loading}
                  disabled={busyKey !== null}
                  onClick={experiencesTab.loadMore}
                  controls="admin-approvals-queue"
                />
              )}
            </motion.div>
          )}
        </TabsContent>

        {/* ---------- USERS ---------- */}
        <TabsContent value="users" className="mt-6">
          {showSkeleton ? (
            <AdminSkeleton />
          ) : showError && error ? (
            <ErrorState message={error} onRetry={() => void load()} />
          ) : (
            <motion.div
              key="users"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
            >
              <div className="rounded-2xl border border-border bg-card p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-display text-lg font-bold">People</h2>
                    <p className="text-sm text-muted-foreground">
                      {/* [R62-C/7] exact KPI count (stats.users), not the
                          route-capped loaded-slice length — the Users tab card
                          and the "first 200" cap footnote below stay honest
                          when the marketplace outgrows the take:200 window */}
                      {fmtInt(stats?.users ?? data?.users.length ?? 0)} accounts
                      {stats && stats.suspendedUsers > 0
                        ? ` · ${fmtInt(stats.suspendedUsers)} suspended`
                        : ""}
                    </p>
                  </div>
                  <div className="relative w-full sm:w-72">
                    <Search
                      size={15}
                      className="absolute start-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      value={userQuery}
                      onChange={(e) => setUserQuery(e.target.value)}
                      placeholder="Search name or email…"
                      className="h-10 rounded-full ps-10"
                      aria-label="Search users by name or email"
                      aria-controls="admin-users-table"
                    />
                  </div>
                </div>

                {/* [R61/2-b] role/status facet filters — pill chips with
                    aria-pressed (THE selectable-unit grammar) + slice counts,
                    rendered by the shared FilterPill atom (reports-tab
                    lineage); facets compose with the search box above. Role set
                    mirrors the schema enum GUEST|HOST|BUSINESS|ADMIN, status the
                    ACTIVE|SUSPENDED pair. */}
                <div className="mt-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:gap-6">
                  <div
                    className="flex flex-wrap items-center gap-2"
                    role="group"
                    aria-label="Filter users by role"
                  >
                    <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                      Role
                    </span>
                    {(["ALL", "GUEST", "HOST", "BUSINESS", "ADMIN"] as const).map((value) => (
                      <FilterPill
                        key={value}
                        label={filterLabel(value)}
                        count={userRoleCounts[value]}
                        selected={roleFilter === value}
                        onClick={() => setRoleFilter(value)}
                      />
                    ))}
                  </div>
                  <div
                    className="flex flex-wrap items-center gap-2"
                    role="group"
                    aria-label="Filter users by account status"
                  >
                    <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                      Status
                    </span>
                    {(["ALL", "ACTIVE", "SUSPENDED"] as const).map((value) => (
                      <FilterPill
                        key={value}
                        label={filterLabel(value)}
                        count={userStatusCounts[value]}
                        selected={statusFilter === value}
                        onClick={() => setStatusFilter(value)}
                      />
                    ))}
                  </div>
                </div>

                {/* [R61/2-b] filter honesty: the narrowed count is relative to
                    the LOADED slice; the R60-C cap footnote below stays keyed on
                    the RAW route-capped length so filters can never hide the
                    "up to 200" disclosure. [R64-A] the loaded slice is the
                    server page once one exists — the role facet narrows within
                    it, the exact total rides the line below. [R64-A/RV-F1b]
                    fallback-mode only: in server mode the exact-total line
                    below is the truth and this loaded-slice line would stack a
                    duplicate "Showing" disclosure (serverMode = a page exists) */}
                {!usersTab.serverMode &&
                  (roleFilter !== "ALL" || statusFilter !== "ALL" || userQuery.trim()) && (
                  <p className="mt-3 px-1 text-xs text-muted-foreground">
                    Showing {fmtInt(filteredUsers.length)} of {fmtInt(usersTab.rows.length)}{" "}
                    loaded accounts.
                  </p>
                )}

                {/* [R60-C] cap honesty: the route returns at most 200 users
                    (take:200) while the KPI card's count is exact — when the
                    returned list is at the cap the tab count can silently
                    undercount; one shared footnote covers the desktop table
                    and the mobile cards below. Filters only narrow WITHIN the
                    loaded slice, so this stays visible whenever they apply.
                    [R64-A] upgraded: once a server page exists the route's
                    EXACT filtered count (db.count on the same where, mirrored
                    in X-Total-Count) takes over as "Showing X of Y" — the
                    refine hint rides it and shows only while a filter is
                    active; the cap note stays ONLY for the initial-paint slice
                    (no server fetch yet), where it is still the truth. */}
                {usersTab.serverMode ? (
                  <p className="mt-3 px-1 text-xs text-muted-foreground">
                    Showing {fmtInt(usersTab.rows.length)} of{" "}
                    {fmtInt(usersTab.total ?? usersTab.rows.length)} accounts
                    {userQuery.trim() || statusFilter !== "ALL"
                      ? " — refine your search or filters."
                      : "."}
                  </p>
                ) : (
                  data?.users.length === USERS_ROUTE_CAP && (
                    <p className="mt-3 px-1 text-xs text-muted-foreground">
                      Showing the first {USERS_ROUTE_CAP} — refine your search or filters.
                    </p>
                  )
                )}

                <div id="admin-users-table" className="mt-4 overflow-x-auto vybe-scroll rounded-xl border border-border hidden md:block">
                  {filteredUsers.length === 0 ? (
                    /* [R61/2-b] shared EmptyState (bits) for the filtered-to-zero
                       case — one presentation across every admin table; inside
                       the desktop scroll box the atom's dashed card chrome
                       yields to the container frame */
                    <EmptyState
                      icon={Users2}
                      title="No accounts match"
                      body="Try a different search, or clear the role and status filters."
                      className="rounded-xl border-none p-8 sm:p-10"
                    />
                  ) : (
                    <Table className="min-w-[560px] lg:min-w-[760px]">
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="pl-4">User</TableHead>
                          <TableHead>Role</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="hidden lg:table-cell">Rating</TableHead>
                          <TableHead className="text-right">Bookings</TableHead>
                          <TableHead className="hidden lg:table-cell">Joined</TableHead>
                          <TableHead className="pr-4 text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredUsers.map((u) => (
                          <TableRow key={u.id}>
                            <TableCell className="pl-4">
                              {/* [R61/2-b] profile deep-link: the row's identity
                                  block opens the user's public profile
                                  (#/profile/<id>, the R14-B route the community
                                  feed's author rows already use) — the
                                  CommunitiesView author-button grammar verbatim */}
                              <button
                                type="button"
                                onClick={() => navigate({ name: "profile", id: u.id })}
                                aria-label={`View profile of ${u.name}`}
                                className="group flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <Avatar name={u.name} color={u.avatarColor} size={34} />
                                <div className="min-w-0">
                                  <p className="max-w-44 truncate text-sm font-semibold leading-tight group-hover:text-primary group-hover:underline">
                                    {u.name}
                                  </p>
                                  <p className="max-w-44 truncate text-xs text-muted-foreground">
                                    {u.email}
                                  </p>
                                </div>
                              </button>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1.5">
                                <IdentityBadge role={u.role} />
                                {u.accountType === "BUSINESS" && u.role !== "BUSINESS" && (
                                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                                    BIZ
                                  </span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              <StatusBadge status={u.status} />
                            </TableCell>
                            <TableCell className="hidden lg:table-cell">
                              {u.rating > 0 ? (
                                <RatingStars rating={u.rating} size={12} />
                              ) : (
                                <span className="text-xs text-muted-foreground"><span aria-hidden="true">&mdash;</span><span className="sr-only">No ratings yet</span></span>
                              )}
                            </TableCell>
                            <TableCell className="text-right text-sm font-semibold">
                              {fmtInt(u.bookingCount)}
                            </TableCell>
                            <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                              {formatDateShort(u.createdAt)}
                            </TableCell>
                            <TableCell className="pr-4 text-right">
                              {u.role === "ADMIN" ? (
                                <UITooltip>
                                  <TooltipTrigger asChild>
                                    <span className="inline-flex">
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-9 w-9 rounded-full"
                                        disabled
                                        aria-label={`${u.name}, admin account`}
                                      >
                                        <MoreVertical size={15} />
                                      </Button>
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent>Admin account</TooltipContent>
                                </UITooltip>
                              ) : (
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-9 w-9 rounded-full"
                                      aria-label={`Actions for ${u.name}`}
                                    >
                                      <MoreVertical size={15} />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="rounded-xl">
                                    {/* [R61/2-b] labeled path to the same
                                        #/profile/<id> deep-link as the identity
                                        cell above */}
                                    <DropdownMenuItem
                                      onClick={() => navigate({ name: "profile", id: u.id })}
                                    >
                                      <Eye size={14} /> View profile
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    {u.status === "SUSPENDED" ? (
                                      <DropdownMenuItem
                                        onClick={() =>
                                          setSuspendTarget({ user: u, action: "activate" })
                                        }
                                      >
                                        <ShieldCheck size={14} /> Activate account
                                      </DropdownMenuItem>
                                    ) : (
                                      <DropdownMenuItem
                                        onClick={() =>
                                          setSuspendTarget({ user: u, action: "suspend" })
                                        }
                                        className="text-destructive focus:text-destructive"
                                      >
                                        <ShieldOff size={14} /> Suspend account
                                      </DropdownMenuItem>
                                    )}
                                    <DropdownMenuSeparator />
                                    {u.isHost ? (
                                      <DropdownMenuItem
                                        onClick={() => setDemoteTarget(u)}
                                      >
                                        <UserMinus size={14} /> Remove host
                                      </DropdownMenuItem>
                                    ) : (
                                      <DropdownMenuItem
                                        onClick={() =>
                                          void userAction(
                                            u,
                                            "promote_host",
                                            `${u.name} is now a host`
                                          )
                                        }
                                      >
                                        <UserPlus size={14} /> Promote to host
                                      </DropdownMenuItem>
                                    )}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
                {/* mobile: stacked user cards instead of sideways scroll (F1-7) */}
                <div className="mt-4 space-y-2 md:hidden">
                  {filteredUsers.length === 0 ? (
                    <EmptyState
                      icon={Users2}
                      title="No accounts match"
                      body="Try a different search, or clear the role and status filters."
                      /* [R61/2-b] mobile-sized padding (the CommunitiesView
                         feed-empty precedent) */
                      className="p-6 sm:p-8"
                    />
                  ) : (
                    <>
                      {/* [R5-C-7] disclose the mobile cap instead of silently truncating */}
                      {filteredUsers.length > 15 && (
                        <p className="px-1 text-xs text-muted-foreground">
                          Showing first 15 of {filteredUsers.length}. Refine the search to narrow it down.
                        </p>
                      )}
                      {filteredUsers.slice(0, 15).map((u) => (
                      <div key={u.id} className="rounded-2xl border border-border bg-card p-4">
                        <div className="flex items-center gap-2.5">
                          {/* [R61/2-b] same #/profile/<id> deep-link as the
                              desktop identity cell */}
                          <button
                            type="button"
                            onClick={() => navigate({ name: "profile", id: u.id })}
                            aria-label={`View profile of ${u.name}`}
                            className="group flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Avatar name={u.name} color={u.avatarColor} size={34} />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold leading-tight group-hover:text-primary group-hover:underline">
                                {u.name}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                            </div>
                          </button>
                          <StatusBadge status={u.status} />
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                          <IdentityBadge role={u.role} />
                          {u.accountType === "BUSINESS" && u.role !== "BUSINESS" && (
                            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                              BIZ
                            </span>
                          )}
                          {u.rating > 0 ? (
                            <RatingStars rating={u.rating} size={12} />
                          ) : (
                            <span className="text-xs text-muted-foreground">No ratings yet</span>
                          )}
                          <span className="text-xs text-muted-foreground">
                            &middot; {fmtInt(u.bookingCount)} bookings &middot; joined {formatDateShort(u.createdAt)}
                          </span>
                        </div>
                        {u.role !== "ADMIN" && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {u.status === "SUSPENDED" ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyKey !== null}
                                onClick={() => setSuspendTarget({ user: u, action: "activate" })}
                                className="rounded-full font-bold"
                              >
                                <ShieldCheck size={13} /> Activate
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyKey !== null}
                                onClick={() => setSuspendTarget({ user: u, action: "suspend" })}
                                className="rounded-full text-destructive hover:text-destructive"
                              >
                                <ShieldOff size={13} /> Suspend
                              </Button>
                            )}
                            {u.isHost ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyKey !== null}
                                onClick={() => setDemoteTarget(u)}
                                className="rounded-full"
                              >
                                <UserMinus size={13} /> Remove host
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyKey !== null}
                                onClick={() => void userAction(u, "promote_host", `${u.name} is now a host`)}
                                className="rounded-full"
                              >
                                <UserPlus size={13} /> Promote
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                      ))}
                    </>
                  )}
                </div>

                {/* [R64-A] server-tab feedback + continuation (users) — the
                    search + status pills fetch ?tab=users pages; Load more
                    follows nextCursor (null = last page, button hidden),
                    appending id-deduped rows */}
                {usersTab.error && (
                  <TabErrorBanner message={usersTab.error} onRetry={usersTab.retry} />
                )}
                {usersTab.loading && <TabFetchingRow label="Searching accounts…" />}
                {usersTab.nextCursor && (
                  <TabLoadMore
                    label="Load more accounts"
                    loading={usersTab.loading}
                    disabled={busyKey !== null}
                    onClick={usersTab.loadMore}
                    controls="admin-users-table"
                  />
                )}
              </div>
            </motion.div>
          )}
        </TabsContent>

        {/* ---------- REPORTS ---------- */}
        <TabsContent value="reports" className="mt-6">
          {showSkeleton ? (
            <AdminSkeleton />
          ) : showError && error ? (
            <ErrorState message={error} onRetry={() => void load()} />
          ) : (
            <motion.div
              key="reports"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
            >
              {/* [R45-D6] the active state is the quiet ink pill (the tabs'
                  grammar) — a flame gradient reads as CTA energy, not a
                  filter state (the R44 FilterBar lesson). [R61/2-b] the row
                  now renders through the shared FilterPill atom, which adds
                  the aria-pressed selectable-unit grammar.
                  [R64-A] the pills now drive the server `status` param
                  (?tab=reports) and the search box joins them — the pill
                  grammar is byte-preserved; the container takes the
                  moderation-tab responsive header shape to seat the input
                  (pills left, search right) */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div
                  className="flex flex-wrap items-center gap-2"
                  role="group"
                  aria-label="Filter reports by status"
                >
                  {(["ALL", "OPEN", "RESOLVED", "DISMISSED"] as const).map((value) => (
                    <FilterPill
                      key={value}
                      label={filterLabel(value)}
                      count={reportCounts[value]}
                      selected={reportFilter === value}
                      onClick={() => setReportFilter(value)}
                    />
                  ))}
                </div>
                {/* [R64-A] server-backed queue search — reason, details,
                    target id, resolver name; hits rows the old client-side
                    filter could never see beyond the take:100 cap */}
                <div className="relative w-full sm:w-72">
                  <Search
                    size={15}
                    className="absolute start-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    value={reportQuery}
                    onChange={(e) => setReportQuery(e.target.value)}
                    placeholder="Search reason, details, target…"
                    className="h-11 rounded-full ps-10"
                    aria-label="Search reports"
                    aria-controls="admin-reports-grid"
                  />
                </div>
              </div>

              {/* [R60-C] cap honesty: reports are capped at take:100 while the
                  KPI card's open-reports count is exact — disclose when the
                  returned queue is at the cap (filters only narrow within it)
                  [R64-A] upgraded: with a server page active the route's exact
                  total (db.count on the same where — X-Total-Count parity)
                  replaces the "first 100" note; search/status now reach every
                  row, so the refine hint rides the new "Showing X of Y" line
                  and the cap note stays ONLY for the initial-paint slice */}
              {reportsTab.serverMode ? (
                <p className="mt-3 px-1 text-xs text-muted-foreground">
                  Showing {fmtInt(reportsTab.rows.length)} of{" "}
                  {fmtInt(reportsTab.total ?? reportsTab.rows.length)} reports
                  {reportQuery.trim() || reportFilter !== "ALL"
                    ? " — refine your search or filters."
                    : "."}
                </p>
              ) : (
                data?.reports.length === REPORTS_ROUTE_CAP && (
                  <p className="mt-3 px-1 text-xs text-muted-foreground">
                    Showing the first {REPORTS_ROUTE_CAP} — search or filter to narrow it down.
                  </p>
                )
              )}

              {filteredReports.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    icon={Flag}
                    title={`No ${reportFilter === "ALL" ? "" : `${reportFilter.toLowerCase()} `}reports`}
                    body="Community reports land here for triage."
                  />
                </div>
              ) : (
                <div id="admin-reports-grid" className="mt-4 grid gap-3 lg:grid-cols-2">
                  {filteredReports.map((r) => {
                    // [F21] navigate to the reported target when its surface
                    // exists: EXPERIENCE/REVIEW -> experience view, POST ->
                    // community deep-link, USER -> public profile [R14-C].
                    // [A3-M4/R63-RV-M2] COMMUNITY -> the community itself
                    // (communityId, null when gone) — the reports-tab mirror
                    // of the moderation map's branch.
                    // Deleted targets hide the affordance: null ids for
                    // review/post/listing rows, and USER rows whose target no
                    // longer resolves (the overview serializer previews those
                    // exactly as "Unknown user").
                    const navView: View | null =
                      r.targetType === "POST" || r.targetType === "COMMUNITY"
                        ? r.communityId
                          ? { name: "communities", id: r.communityId }
                          : null
                        : r.targetType === "EXPERIENCE" || r.targetType === "REVIEW"
                          ? r.experienceId
                            ? { name: "experience", id: r.experienceId }
                            : null
                          : r.targetType === "USER"
                            ? r.targetId && r.targetPreview !== "Unknown user"
                              ? { name: "profile", id: r.targetId }
                              : null
                            : null;
                    return (
                      <ReportCard
                        key={r.id}
                        report={r}
                        busy={busyKey !== null}
                        onResolve={() => setReportTarget({ report: r, action: "resolve" })}
                        onDismiss={() => setReportTarget({ report: r, action: "dismiss" })}
                        onDeleteContent={
                          r.targetType === "POST" || r.targetType === "REVIEW"
                            ? () => setDeleteContentTarget(r)
                            : undefined
                        }
                        onOpenTarget={
                          navView
                            ? () => {
                              navigate(navView);
                              // [R61/2-b] POST targets: after the community view
                              // mounts, scroll the reported post into view and
                              // lay the static tokenized highlight on it
                              if (r.targetType === "POST")
                                focusReportedPost(r.targetId, r.targetPreview);
                            }
                            : undefined
                        }
                      />
                    );
                  })}
                </div>
              )}

              {/* [R64-A] server-tab feedback + continuation (reports) — the
                  search + status pills fetch ?tab=reports pages; Load more
                  follows the merged-tier cursor (null = last page, hidden) */}
              {reportsTab.error && (
                <TabErrorBanner message={reportsTab.error} onRetry={reportsTab.retry} />
              )}
              {reportsTab.loading && <TabFetchingRow label="Searching reports…" />}
              {reportsTab.nextCursor && (
                <TabLoadMore
                  label="Load more reports"
                  loading={reportsTab.loading}
                  disabled={busyKey !== null}
                  onClick={reportsTab.loadMore}
                  controls="admin-reports-grid"
                />
              )}
            </motion.div>
          )}
        </TabsContent>

        {/* ---------- MODERATION — [R61/2-b] community-content queue ---------- */}
        <TabsContent value="moderation" className="mt-6">
          {showSkeleton ? (
            <AdminSkeleton />
          ) : showError && error ? (
            <ErrorState message={error} onRetry={() => void load()} />
          ) : (
            <motion.div
              key="moderation"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
            >
              <div className="rounded-2xl border border-border bg-card p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-display text-lg font-bold">Community moderation</h2>
                    {/* [A3-M4/R63] copy widened — communities are reportable and
                        actionable in this queue now */}
                    <p className="text-sm text-muted-foreground">
                      Flagged posts, reviews, and communities in one queue — triage, then act.
                    </p>
                  </div>
                  {/* [R61/2-b] status lens — the same aria-pressed FilterPill
                      grammar as the Reports tab, counting the content subset */}
                  <div className="flex flex-wrap items-center gap-2">
                    {(["ALL", "OPEN", "RESOLVED", "DISMISSED"] as const).map((value) => (
                      <FilterPill
                        key={value}
                        label={filterLabel(value)}
                        count={moderationCounts[value]}
                        selected={moderationFilter === value}
                        onClick={() => setModerationPick(value)}
                      />
                    ))}
                  </div>
                </div>

                {/* [R60-C lineage] cap honesty mirror: this queue re-lenses the
                    SAME take:100 reports array the Reports tab renders as cards
                    — disclose at the shared cap (filters only narrow within it)
                    [R64-A] reworded to stay truthful: the queue still lenses
                    the payload slice (the R61 re-lens design — no server wiring
                    of its own), while the Reports tab's server search now
                    reaches BEYOND the cap — the note points there instead of
                    implying a local filter would surface hidden rows */}
                {data?.reports.length === REPORTS_ROUTE_CAP && (
                  <p className="mt-3 px-1 text-xs text-muted-foreground">
                    Showing the first {REPORTS_ROUTE_CAP} loaded — search the Reports tab to reach
                    older reports.
                  </p>
                )}

                {filteredModeration.length === 0 ? (
                  <EmptyState
                    className="mt-4"
                    icon={ShieldCheck}
                    title={
                      moderationFilter === "ALL"
                        ? "Nothing to moderate"
                        : `No ${filterLabel(moderationFilter).toLowerCase()} content reports`
                    }
                    body="Flagged posts, reviews, and communities land here for triage."
                  />
                ) : (
                  <>
                    <div className="mt-4 overflow-x-auto vybe-scroll rounded-xl border border-border hidden md:block">
                      <Table className="min-w-[640px] lg:min-w-[880px]">
                        <TableHeader>
                          <TableRow className="hover:bg-transparent">
                            <TableHead className="pl-4">Reported content</TableHead>
                            <TableHead>Reason</TableHead>
                            <TableHead className="hidden lg:table-cell">Reporter</TableHead>
                            <TableHead className="hidden lg:table-cell">Filed</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="pr-4 text-right">Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredModeration.map((r) => {
                            // [F21 lineage] the same null-gated navigation map
                            // the reports tab uses, narrowed to content targets:
                            // POST -> the community feed the post renders in,
                            // REVIEW -> the listing the review lives on.
                            // [A3-M4/R63] COMMUNITY -> the community itself
                            // (communityId, null when gone). Deleted targets
                            // hide the affordance (null ids).
                            const view: View | null =
                              r.targetType === "POST" || r.targetType === "COMMUNITY"
                                ? r.communityId
                                  ? { name: "communities", id: r.communityId }
                                  : null
                                : r.experienceId
                                  ? { name: "experience", id: r.experienceId }
                                  : null;
                            const target = TARGET_META[r.targetType];
                            const reason = reasonMeta(r.reason);
                            const ReasonIcon = reason.icon;
                            // [A3-M4/R63] guarded community delete — offered only
                            // while the community still exists (communityId null
                            // = gone; the endpoint would 404)
                            const communityId = r.communityId ?? null;
                            const deleteCommunity =
                              r.targetType === "COMMUNITY" && communityId
                                ? () =>
                                    setCommunityTarget({
                                      id: communityId,
                                      name: communityNameFromPreview(r.targetPreview),
                                    })
                                : null;
                            return (
                              <TableRow key={r.id}>
                                <TableCell className="pl-4">
                                  <div className="flex items-center gap-2">
                                    {target && (
                                      <span
                                        className={cn(
                                          "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide",
                                          target.cls
                                        )}
                                      >
                                        {target.label}
                                      </span>
                                    )}
                                    {r.targetPreview ? (
                                      <span
                                        className="max-w-64 truncate text-sm font-medium"
                                        title={r.targetPreview}
                                      >
                                        {r.targetPreview}
                                      </span>
                                    ) : (
                                      <span className="text-xs text-muted-foreground">
                                        No preview
                                      </span>
                                    )}
                                  </div>
                                </TableCell>
                                <TableCell>
                                  <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[11px] font-bold">
                                    <ReasonIcon size={12} aria-hidden /> {reason.label}
                                  </span>
                                </TableCell>
                                <TableCell className="hidden lg:table-cell">
                                  <div className="flex items-center gap-2">
                                    <Avatar
                                      name={r.reporter.name}
                                      color={r.reporter.avatarColor}
                                      size={26}
                                    />
                                    <span className="text-sm font-medium">{r.reporter.name}</span>
                                  </div>
                                </TableCell>
                                <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                                  {relativeTime(r.createdAt)}
                                </TableCell>
                                <TableCell>
                                  <StatusBadge status={r.status} />
                                  {/* [A3-M5/R63] resolve/dismiss audit stamp —
                                      legacy rows (null name) keep the bare
                                      badge as before */}
                                  {r.status !== "OPEN" && r.resolvedByName ? (
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      {r.status === "RESOLVED" ? "Resolved" : "Dismissed"} by{" "}
                                      {r.resolvedByName}
                                      {r.resolvedAt ? ` · ${relativeTime(r.resolvedAt)}` : null}
                                    </p>
                                  ) : null}
                                </TableCell>
                                <TableCell className="pr-4 text-right">
                                  {/* [R61/2-b] row actions REUSE the existing
                                      endpoints + confirmations: view ->
                                      navigate (F21 map), resolve/dismiss ->
                                      the report confirm AlertDialog (PATCH
                                      /api/admin/reports/[id]), delete content
                                      -> the destructive confirm (DELETE
                                      /api/admin/posts|reviews/[id]) — zero new
                                      backend routes. [A3-M4/R63] COMMUNITY rows
                                      swap the destructive item to the guarded
                                      community cascade (DELETE
                                      /api/admin/communities/[id]) */}
                                  <div className="flex items-center justify-end gap-1.5">
                                    {view ? (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={busyKey !== null}
                                        onClick={() => {
                                          navigate(view);
                                          // [R61/2-b] POST: scroll + static
                                          // highlight once the feed paints
                                          if (r.targetType === "POST") {
                                            focusReportedPost(r.targetId, r.targetPreview);
                                          }
                                        }}
                                        className="h-8 rounded-full font-bold"
                                      >
                                        <Eye size={13} />{" "}
                                        {r.targetType === "POST"
                                          ? "View post"
                                          : r.targetType === "COMMUNITY"
                                            ? "Open community"
                                            : "Open listing"}
                                      </Button>
                                    ) : null}
                                    {r.status === "OPEN" ? (
                                      <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-8 w-8 rounded-full"
                                            aria-label={`Actions for the report on ${
                                              r.targetPreview ?? r.targetId
                                            }`}
                                          >
                                            <MoreVertical size={15} />
                                          </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end" className="rounded-xl">
                                          <DropdownMenuItem
                                            onClick={() =>
                                              setReportTarget({ report: r, action: "resolve" })
                                            }
                                          >
                                            <Check size={14} /> Resolve
                                          </DropdownMenuItem>
                                          <DropdownMenuItem
                                            onClick={() =>
                                              setReportTarget({ report: r, action: "dismiss" })
                                            }
                                          >
                                            <X size={14} /> Dismiss
                                          </DropdownMenuItem>
                                          <DropdownMenuSeparator />
                                          {/* [A3-M4/R63] COMMUNITY rows swap the
                                              destructive item to the guarded
                                              community cascade; gone
                                              communities (null communityId)
                                              offer neither destructive item */}
                                          {r.targetType === "COMMUNITY" ? (
                                            deleteCommunity ? (
                                              <DropdownMenuItem
                                                onClick={deleteCommunity}
                                                className="text-destructive focus:text-destructive"
                                              >
                                                <Trash2 size={14} /> Delete community
                                              </DropdownMenuItem>
                                            ) : null
                                          ) : (
                                            <DropdownMenuItem
                                              onClick={() => setDeleteContentTarget(r)}
                                              className="text-destructive focus:text-destructive"
                                            >
                                              <Trash2 size={14} /> Delete content
                                            </DropdownMenuItem>
                                          )}
                                        </DropdownMenuContent>
                                      </DropdownMenu>
                                    ) : !view ? (
                                      <span className="text-xs text-muted-foreground">
                                        <span aria-hidden="true">&mdash;</span>
                                        <span className="sr-only">No actions available</span>
                                      </span>
                                    ) : null}
                                  </div>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                    {/* mobile: stacked moderation cards instead of sideways
                        scroll (F1-7) */}
                    <div className="mt-4 space-y-2 md:hidden">
                      {/* [R5-C-7 lineage] disclose the mobile 15-item slice */}
                      {filteredModeration.length > 15 && (
                        <p className="px-1 text-xs text-muted-foreground">
                          Showing first 15 of {filteredModeration.length}. Open the moderation
                          table on a wider screen to review the rest.
                        </p>
                      )}
                      {filteredModeration.slice(0, 15).map((r) => {
                        // [F21 lineage + A3-M4/R63] the same null-gated nav map
                        // as the desktop rows above: POST/COMMUNITY -> the
                        // community surface, REVIEW -> the listing
                        const view: View | null =
                          r.targetType === "POST" || r.targetType === "COMMUNITY"
                            ? r.communityId
                              ? { name: "communities", id: r.communityId }
                              : null
                            : r.experienceId
                              ? { name: "experience", id: r.experienceId }
                              : null;
                        // [A3-M4/R63] guarded community delete (communityId
                        // null = the community is gone; nothing to delete)
                        const communityId = r.communityId ?? null;
                        const deleteCommunity =
                          r.targetType === "COMMUNITY" && communityId
                            ? () =>
                                setCommunityTarget({
                                  id: communityId,
                                  name: communityNameFromPreview(r.targetPreview),
                                })
                            : undefined;
                        return (
                          <ModerationCard
                            key={r.id}
                            report={r}
                            busy={busyKey !== null}
                            viewLabel={
                              view
                                ? r.targetType === "POST"
                                  ? "View post"
                                  : r.targetType === "COMMUNITY"
                                    ? "Open community"
                                    : "Open listing"
                                : null
                            }
                            onView={
                              view
                                ? () => {
                                    navigate(view);
                                    // [R61/2-b] POST: scroll + static highlight
                                    if (r.targetType === "POST") {
                                      focusReportedPost(r.targetId, r.targetPreview);
                                    }
                                  }
                                : undefined
                            }
                            onResolve={() => setReportTarget({ report: r, action: "resolve" })}
                            onDismiss={() => setReportTarget({ report: r, action: "dismiss" })}
                            onDeleteContent={
                              r.targetType === "POST" || r.targetType === "REVIEW"
                                ? () => setDeleteContentTarget(r)
                                : undefined
                            }
                            onDeleteCommunity={deleteCommunity}
                          />
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </motion.div>
          )}
        </TabsContent>

        {/* ---------- PAYOUTS ---------- */}
        <TabsContent value="payouts" className="mt-6">
          {showSkeleton ? (
            <AdminSkeleton />
          ) : showError && error ? (
            <ErrorState message={error} onRetry={() => void load()} />
          ) : (
            <motion.div
              key="payouts"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-border bg-card p-5">
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-warning/12 text-warning-strong">
                      <Wallet size={18} />
                    </span>
                    <div>
                      <p className="font-display text-2xl font-bold tracking-tight">
                        {formatUsd(payoutTotals.pending)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {payoutTotals.pendingCount} pending request
                        {payoutTotals.pendingCount === 1 ? "" : "s"} awaiting transfer
                      </p>
                    </div>
                  </div>
                </div>
                <div className="rounded-2xl border border-border bg-card p-5">
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-success/12 text-success-strong">
                      <Banknote size={18} />
                    </span>
                    <div>
                      <p className="font-display text-2xl font-bold tracking-tight">
                        {formatUsd(payoutTotals.paid)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {payoutTotals.paidCount} payout
                        {payoutTotals.paidCount === 1 ? "" : "s"} sent to hosts
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-border bg-card p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-display text-lg font-bold">Payout requests</h2>
                    <p className="text-sm text-muted-foreground">Latest requests from hosts</p>
                  </div>
                  {/* [R64-A] server-backed payout search (?tab=payouts&q=) —
                      host name, method, note, destination label; the users-tab
                      input grammar (44px target) */}
                  <div className="relative w-full sm:w-72">
                    <Search
                      size={15}
                      className="absolute start-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      value={payoutQuery}
                      onChange={(e) => setPayoutQuery(e.target.value)}
                      placeholder="Search host, method, destination…"
                      className="h-11 rounded-full ps-10"
                      aria-label="Search payout requests"
                      aria-controls="admin-payouts-table"
                    />
                  </div>
                </div>
                {/* [R60-C] cap honesty: payouts are capped at take:100 (newest
                    first) — disclose when the returned list is at the cap; one
                    shared footnote covers the desktop table and mobile cards
                    [R64-A] upgraded: with a server page active the route's
                    exact total (X-Total-Count parity) takes over and search
                    reaches beyond the cap; the cap note stays for the
                    initial-paint slice */}
                {payoutsTab.serverMode ? (
                  <p className="mt-2 px-1 text-xs text-muted-foreground">
                    Showing {fmtInt(payoutsTab.rows.length)} of{" "}
                    {fmtInt(payoutsTab.total ?? payoutsTab.rows.length)} requests
                    {payoutQuery.trim() ? " — refine your search." : "."}
                  </p>
                ) : (
                  data?.payouts.length === PAYOUTS_ROUTE_CAP && (
                    <p className="mt-2 px-1 text-xs text-muted-foreground">
                      Showing the first {PAYOUTS_ROUTE_CAP} — newest first.
                    </p>
                  )
                )}
                <div id="admin-payouts-table" className="mt-4 overflow-x-auto vybe-scroll rounded-xl border border-border hidden md:block">
                  {payoutsTab.rows.length > 0 ? (
                    /* [A3-M5/R63] min-widths widened one slot for the
                       Destination column (the R60-C note-column rhythm) */
                    <Table className={anyPayoutNote ? "min-w-[600px] lg:min-w-[840px]" : "min-w-[480px] lg:min-w-[720px]"}>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="pl-4">Host</TableHead>
                          <TableHead>Method</TableHead>
                          {/* [A3-M5/R63] destination column — the overview's
                              stamped label, muted em dash on legacy nulls */}
                          <TableHead className="hidden lg:table-cell">Destination</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="hidden lg:table-cell">Requested</TableHead>
                          {/* [R60-C] Note column appears only when some row carries
                              one; every row then renders a cell so Actions stays last */}
                          {anyPayoutNote && <TableHead className="hidden lg:table-cell">Note</TableHead>}
                          <TableHead className="pr-4 text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {payoutsTab.rows.map((p) => (
                          <TableRow key={p.id}>
                            <TableCell className="pl-4">
                              <div className="flex items-center gap-2.5">
                                <Avatar name={p.hostName} size={30} />
                                <span className="text-sm font-semibold">{p.hostName}</span>
                              </div>
                            </TableCell>
                            <TableCell className="text-xs font-semibold text-muted-foreground">
                              {p.method.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase())}
                            </TableCell>
                            <TableCell
                              className="hidden max-w-44 truncate text-xs text-muted-foreground lg:table-cell"
                              title={p.destinationLabel ?? undefined}
                            >
                              {p.destinationLabel ?? (
                                <span className="text-xs text-muted-foreground">
                                  <span aria-hidden="true">&mdash;</span>
                                  <span className="sr-only">No destination on file</span>
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="text-right font-display font-bold">
                              {formatUsd(p.amount)}
                            </TableCell>
                            <TableCell>
                              <StatusBadge status={p.status} />
                            </TableCell>
                            <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                              {relativeTime(p.createdAt)}
                            </TableCell>
                            {/* [R60-C] quiet rejection note — truncated with the
                                full text on the title attr; muted dash when null */}
                            {anyPayoutNote && (
                              <TableCell
                                className="hidden max-w-48 truncate text-xs text-muted-foreground lg:table-cell"
                                title={p.note ?? undefined}
                              >
                                {p.note ?? (
                                  <>
                                    <span aria-hidden="true">&mdash;</span>
                                    <span className="sr-only">No note</span>
                                  </>
                                )}
                              </TableCell>
                            )}
                            <TableCell className="pr-4 text-right">
                              {p.status === "PENDING" ? (
                                <div className="flex justify-end gap-2">
                                  <Button
                                    size="sm"
                                    variant="success"
                                    disabled={busyKey !== null}
                                    onClick={() => {
                                      setPayNote("");
                                      setPayMethod(p.method);
                                      setPayTarget(p);
                                    }}
                                    className="rounded-full font-bold"
                                  >
                                    <Banknote size={13} /> Mark paid
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={busyKey !== null}
                                    onClick={() => {
                                      setRejectPayoutNote("");
                                      setRejectPayout(p);
                                    }}
                                    className="rounded-full text-destructive hover:text-destructive"
                                  >
                                    <Ban size={13} /> Reject
                                  </Button>
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground"><span aria-hidden="true">&mdash;</span><span className="sr-only">No actions available</span></span>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    /* [R61/2-b] shared EmptyState (bits) replaces the hand-rolled
                       inline pair; inside the desktop scroll box the atom's
                       dashed card chrome yields to the container frame */
                    <EmptyState
                      icon={Wallet}
                      title="No payout requests yet"
                      body="Host earnings will queue up here for review."
                      className="rounded-xl border-none p-8 sm:p-10"
                    />
                  )}
                </div>
                {/* mobile: stacked payout cards instead of sideways scroll (F1-7) */}
                <div className="mt-4 space-y-2 md:hidden">
                  {payoutsTab.rows.length > 0 ? (
                    <>
                      {/* Load more below reveals the rest: 15-row first paint, full server page after */}
                      {(payoutsTab.serverMode ? payoutsTab.rows : payoutsTab.rows.slice(0, 15)).map((p) => (
                      <div key={p.id} className="rounded-2xl border border-border bg-card p-4">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Avatar name={p.hostName} size={30} />
                            <span className="truncate text-sm font-semibold">{p.hostName}</span>
                          </div>
                          <StatusBadge status={p.status} />
                        </div>
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                          <span className="font-semibold text-muted-foreground">
                            {p.method.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase())}
                          </span>
                          <span className="text-muted-foreground">{relativeTime(p.createdAt)}</span>
                          <span className="font-display text-sm font-bold">{formatUsd(p.amount)}</span>
                        </div>
                        {/* [A3-M5/R63] destination under the method line —
                            truncated, full text on the title attr (the
                            rejection-note precedent) */}
                        {p.destinationLabel && (
                          <p
                            className="mt-1.5 truncate text-xs text-muted-foreground"
                            title={p.destinationLabel}
                          >
                            {p.destinationLabel}
                          </p>
                        )}
                        {/* [R60-C] rejection note — only when present, muted prose
                            (mirrors the host payout rows) */}
                        {p.note && (
                          <p className="mt-2 text-xs text-muted-foreground">Note: {p.note}</p>
                        )}
                        {p.status === "PENDING" && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="success"
                              disabled={busyKey !== null}
                              onClick={() => {
                                setPayNote("");
                                setPayMethod(p.method);
                                setPayTarget(p);
                              }}
                              className="rounded-full font-bold"
                            >
                              <Banknote size={13} /> Mark paid
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyKey !== null}
                              onClick={() => {
                                setRejectPayoutNote("");
                                setRejectPayout(p);
                              }}
                              className="rounded-full text-destructive hover:text-destructive"
                            >
                              <Ban size={13} /> Reject
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                    </>
                  ) : (
                    <EmptyState
                      icon={Wallet}
                      title="No payout requests yet"
                      body="Host earnings will queue up here for review."
                      /* [R61/2-b] mobile-sized padding (the CommunitiesView
                         feed-empty precedent) */
                      className="p-6 sm:p-8"
                    />
                  )}
                </div>

                {/* [R64-A] server-tab feedback + continuation (payouts) — the
                    search fetches ?tab=payouts pages; Load more follows the
                    merged-tier cursor (null = last page, button hidden) */}
                {payoutsTab.error && (
                  <TabErrorBanner message={payoutsTab.error} onRetry={payoutsTab.retry} />
                )}
                {payoutsTab.loading && <TabFetchingRow label="Searching payouts…" />}
                {payoutsTab.nextCursor && (
                  <TabLoadMore
                    label="Load more payouts"
                    loading={payoutsTab.loading}
                    disabled={busyKey !== null}
                    onClick={payoutsTab.loadMore}
                    controls="admin-payouts-table"
                  />
                )}
              </div>
            </motion.div>
          )}
        </TabsContent>
      </Tabs>

      {/* ===== confirm: pause listing (J1-6) ===== */}
      <AlertDialog
        open={!!pauseTarget}
        onOpenChange={(o) => {
          if (!o) setPauseTarget(null);
        }}
      >
        <AlertDialogContent
          className="rounded-3xl sm:max-w-md"
          // [W3-rest-2/R54] R48-c pattern: replace Radix's no-trigger no-op
          // (focus lands on <body>) with the captured live-row Pause opener
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = pauseTargetOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">Pause “{pauseTarget?.title ?? ""}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The listing is hidden from discover immediately and guests can no longer book it.
              Future confirmed bookings are cancelled with a full refund, and the host is notified.
              You can reactivate it any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmPauseExp();
              }}
              disabled={busyKey !== null}
              className={cn(buttonVariants({ variant: "destructive" }), "rounded-full font-bold")}
            >
              {busyKey === `exp:${pauseTarget?.id}:pause` ? "Pausing…" : "Pause listing"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ===== confirm: activate listing (J1-6) ===== */}
      <AlertDialog
        open={!!activateTarget}
        onOpenChange={(o) => {
          if (!o) setActivateTarget(null);
        }}
      >
        <AlertDialogContent
          className="rounded-3xl sm:max-w-md"
          // [W3-rest-2/R54] R48-c pattern: replace Radix's no-trigger no-op
          // (focus lands on <body>) with the captured archived-row Activate opener
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = activateTargetOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">Activate “{activateTarget?.title ?? ""}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The admin hold is cleared and the listing returns to live and bookable. The host is
              notified automatically.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmActivateExp();
              }}
              disabled={busyKey !== null}
              className={cn(buttonVariants({ variant: "success" }), "rounded-full font-bold")}
            >
              {busyKey === `exp:${activateTarget?.id}:activate` ? "Activating…" : "Activate listing"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ===== confirm: suspend / activate user ===== */}
      <AlertDialog
        open={!!suspendTarget}
        onOpenChange={(o) => {
          if (!o) setSuspendTarget(null);
        }}
      >
        <AlertDialogContent
          className="rounded-3xl sm:max-w-md"
          // [W3-rest-2/R54] R48-c pattern: replace Radix's no-trigger no-op
          // (focus lands on <body>) with the captured user-row Suspend/Restore opener
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = suspendTargetOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">
              {suspendTarget?.action === "activate"
                ? "Restore this account?"
                : `Suspend ${suspendTarget?.user.name ?? ""}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {suspendTarget?.action === "activate"
                ? "They will regain full access, and listings paused by suspension will be re-approved automatically."
                : "Their account will be locked immediately and all live listings will be paused. You can restore access at any time."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmUserStatus();
              }}
              disabled={busyKey !== null}
              className={cn(
                suspendTarget?.action === "activate"
                  ? buttonVariants({ variant: "success" })
                  : "bg-destructive text-white hover:bg-destructive/90",
                "rounded-full font-bold"
              )}
            >
              {suspendTarget?.action === "activate"
                ? busyKey
                  ? "Restoring…"
                  : "Restore access"
                : busyKey
                  ? "Suspending…"
                  : "Suspend account"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ===== confirm: remove host access (demote_host) [R62-C/1] ===== */}
      <AlertDialog
        open={!!demoteTarget}
        onOpenChange={(o) => {
          if (!o) setDemoteTarget(null);
        }}
      >
        <AlertDialogContent
          className="rounded-3xl sm:max-w-md"
          // [R62-C/1] R48-c pattern: replace Radix's no-trigger no-op (focus
          // lands on <body>) with the captured user-row Remove-host opener
          // (desktop action-menu item, mobile card button)
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = demoteTargetOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">
              Remove host access for {demoteTarget?.name ?? ""}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Their listings will be paused and future bookings canceled with refunds. They keep
              their guest account, and you can re-grant host access at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmUserDemote();
              }}
              disabled={busyKey !== null}
              className={cn("bg-destructive text-white hover:bg-destructive/90", "rounded-full font-bold")}
            >
              {busyKey === `user:${demoteTarget?.id}:demote_host` ? "Removing…" : "Remove host"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ===== confirm: resolve / dismiss report (Round-4 C-F11) ===== */}
      <AlertDialog
        open={!!reportTarget}
        onOpenChange={(o) => {
          if (!o) setReportTarget(null);
        }}
      >
        <AlertDialogContent
          className="rounded-3xl sm:max-w-md"
          // [W3-rest-2/R54] R48-c pattern: replace Radix's no-trigger no-op
          // (focus lands on <body>) with the captured report-card Resolve/Dismiss opener
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = reportTargetOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">
              {reportTarget?.action === "dismiss" ? "Dismiss this report?" : "Resolve this report?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {reportTarget?.action === "dismiss"
                ? "The report will be closed with no action taken against the content. This can't be undone."
                : "The report will be permanently marked as resolved. This can't be undone."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmReportAction();
              }}
              disabled={busyKey !== null}
              className={cn(
                reportTarget?.action === "dismiss"
                  ? buttonVariants({ variant: "outline" })
                  : buttonVariants({ variant: "success" }),
                "rounded-full font-bold"
              )}
            >
              {busyKey === `report:${reportTarget?.report.id}:${reportTarget?.action}`
                ? "Working…"
                : reportTarget?.action === "dismiss"
                  ? "Dismiss report"
                  : "Resolve report"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ===== confirm: delete reported content [R5-D-7] ===== */}
      <AlertDialog
        open={!!deleteContentTarget}
        onOpenChange={(o) => {
          if (!o) setDeleteContentTarget(null);
        }}
      >
        <AlertDialogContent
          className="rounded-3xl sm:max-w-md"
          // [W3-rest-2/R54] R48-c pattern: replace Radix's no-trigger no-op
          // (focus lands on <body>) with the captured report-card Delete-content opener
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = deleteContentTargetOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">
              {deleteContentTarget?.targetType === "POST"
                ? "Delete this post?"
                : "Delete this review?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              The reported {deleteContentTarget?.targetType === "POST" ? "post" : "review"}{" "}
              will be permanently removed. Every pending report on it will be closed as resolved
              and all reporters will be notified. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmDeleteContent();
              }}
              disabled={busyKey !== null}
              className={cn(buttonVariants({ variant: "destructive" }), "rounded-full font-bold")}
            >
              {busyKey === `report:${deleteContentTarget?.id}:delete`
                ? "Deleting…"
                : "Delete content"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ===== confirm: delete reported community [A3-M4/R63] ===== */}
      <AlertDialog
        open={!!communityTarget}
        onOpenChange={(o) => {
          if (!o) setCommunityTarget(null);
        }}
      >
        <AlertDialogContent
          className="rounded-3xl sm:max-w-md"
          // [A3-M4/R63] R48-c pattern: replace Radix's no-trigger no-op (focus
          // lands on <body>) with the captured moderation-row Delete-community
          // opener (desktop action-menu item, mobile card button)
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = communityTargetOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">
              {communityTarget?.name
                ? `Delete community “${communityTarget.name}”?`
                : "Delete community?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the community, its posts, and all memberships. This cannot
              be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmDeleteCommunity();
              }}
              disabled={busyKey !== null}
              className={cn(buttonVariants({ variant: "destructive" }), "rounded-full font-bold")}
            >
              {busyKey === `community:${communityTarget?.id}:delete`
                ? "Deleting…"
                : "Delete community"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ===== reject experience (optional note) ===== */}
      <Dialog
        open={!!rejectExp}
        onOpenChange={(o) => {
          if (!o) setRejectExp(null);
        }}
      >
        <DialogContent
          className="rounded-3xl sm:max-w-md"
          // [W3-rest/R53] R48-c pattern: replace Radix's no-trigger no-op (focus
          // lands on <body>) with the captured approval-card Reject opener
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = rejectExpOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">Reject “{rejectExp?.title}”?</DialogTitle>
            <DialogDescription>
              The host will be notified. Add an optional note explaining the decision.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={rejectExpNote}
            onChange={(e) => setRejectExpNote(e.target.value)}
            maxLength={300}
            rows={3}
            placeholder="Optional note to the host…"
            className="rounded-xl"
            aria-label="Rejection note"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">{rejectExpNote.length}/300</span>
            <div className="flex gap-2">
              <Button variant="outline" className="rounded-full" onClick={() => setRejectExp(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                className="rounded-full font-bold"
                disabled={busyKey !== null}
                onClick={() => void confirmRejectExp()}
              >
                {busyKey === `exp:${rejectExp?.id}:reject` ? "Rejecting…" : "Reject listing"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ===== reject payout (optional note) ===== */}
      <Dialog
        open={!!rejectPayout}
        onOpenChange={(o) => {
          if (!o) setRejectPayout(null);
        }}
      >
        <DialogContent
          className="rounded-3xl sm:max-w-md"
          // [W3-rest/R53] R48-c pattern: replace Radix's no-trigger no-op (focus
          // lands on <body>) with the captured payout-row Reject opener
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = rejectPayoutOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">
              Reject payout from {rejectPayout?.hostName}?
            </DialogTitle>
            <DialogDescription>
              The request will be marked rejected and the host notified.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={rejectPayoutNote}
            onChange={(e) => setRejectPayoutNote(e.target.value)}
            maxLength={200}
            rows={3}
            placeholder="Optional note to the host…"
            className="rounded-xl"
            aria-label="Rejection note"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">{rejectPayoutNote.length}/200</span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => setRejectPayout(null)}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                className="rounded-full font-bold"
                disabled={busyKey !== null}
                onClick={() => void confirmRejectPayout()}
              >
                {busyKey === `payout:${rejectPayout?.id}:reject` ? "Rejecting…" : "Reject payout"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ===== pay payout: confirm + optional note / transfer method [R62-C/2] ===== */}
      <Dialog
        open={!!payTarget}
        onOpenChange={(o) => {
          if (!o) setPayTarget(null);
        }}
      >
        <DialogContent
          className="rounded-3xl sm:max-w-md"
          // [R62-C/2] R48-c pattern: replace Radix's no-trigger no-op (focus
          // lands on <body>) with the captured payout-row Mark-paid opener
          // (desktop table + mobile card)
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = payTargetOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">
              Mark {formatUsd(payTarget?.amount ?? 0)} paid to {payTarget?.hostName ?? ""}?
            </DialogTitle>
            <DialogDescription>
              The request will be marked paid and the host notified of the transfer. This can't be
              undone. Add an optional note and confirm the destination.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="payout-method">Transfer method</Label>
            {/* [R5-B-8] the ledger's two method codes — seeded from the
                payout's stored method when the dialog opened */}
            <Select value={payMethod} onValueChange={(v) => setPayMethod(v)}>
              <SelectTrigger id="payout-method" className="h-11 rounded-xl">
                <SelectValue placeholder="Transfer method" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="BANK_TRANSFER">Bank transfer</SelectItem>
                <SelectItem value="PAYPAL">PayPal</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Textarea
            value={payNote}
            onChange={(e) => setPayNote(e.target.value)}
            maxLength={200}
            rows={3}
            placeholder="Optional note to the host…"
            className="rounded-xl"
            aria-label="Payout note"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">{payNote.length}/200</span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => setPayTarget(null)}
              >
                Cancel
              </Button>
              <Button
                variant="success"
                className="rounded-full font-bold"
                disabled={busyKey !== null}
                onClick={() => void confirmPayPayout()}
              >
                {busyKey === `payout:${payTarget?.id}:pay` ? "Marking paid…" : "Mark paid"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// =====================================================================
// sub-components
// =====================================================================

function ApprovalCard({
  exp,
  busy,
  onApprove,
  onReject,
  onFeature,
  onPreview,
}: {
  exp: AdminExperienceRow;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
  onFeature: () => void;
  onPreview: () => void;
}) {
  return (
    <div
      className="rounded-2xl border border-t-2 border-border bg-card p-4"
      // [R60-C] tokenized category accent — bits.categoryColorVar reads the
      // theme-aware --cat-* vars (unknown keys fall back to --flame); the
      // raw-hex CATEGORY_COLORS map broke dark mode and is retired
      style={{ borderTopColor: categoryColorVar(exp.category) }}
    >
      <div className="flex flex-col gap-3 sm:flex-row">
        <button
          onClick={onPreview}
          className="relative h-36 w-full shrink-0 overflow-hidden rounded-xl sm:h-32 sm:w-40"
          aria-label={`Preview ${exp.title}`}
        >
          <VybeImage
            src={exp.images[0] || "/favicon.svg"}
            alt={exp.title}
            sizes="180px"
            className="transition-opacity duration-200 hover:opacity-90 motion-reduce:transition-none"
          />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-display font-bold leading-snug">{exp.title}</h3>
            {exp.featured && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-volt px-2 py-0.5 text-[11px] font-bold text-volt-ink">
                <Star size={10} className="fill-current" /> Featured
              </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Avatar name={exp.hostName} size={16} />
              {exp.hostName}
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin size={11} /> {exp.city}
            </span>
            <span className="inline-flex items-center gap-1">
              <CalendarClock size={11} /> {exp.upcomingSlots} upcoming slot
              {exp.upcomingSlots === 1 ? "" : "s"}
            </span>
            <span className="inline-flex items-center gap-1">
              <CategoryChip categoryKey={exp.category} />
            </span>
            {exp.rating > 0 && <RatingStars rating={exp.rating} size={11} />}
            <span>{relativeTime(exp.createdAt)}</span>
          </div>
          <p className="mt-2 font-display text-lg font-bold">
            {formatUsd(exp.price)}
            <span className="text-xs font-medium text-muted-foreground"> /person</span>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="success"
              disabled={busy}
              onClick={onApprove}
              className="rounded-full font-bold"
            >
              <Check size={14} /> Approve
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={onReject}
              className="rounded-full text-destructive hover:text-destructive"
            >
              <X size={14} /> Reject
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={onFeature}
              className="rounded-full"
            >
              <Star size={14} className={exp.featured ? "fill-current" : undefined} />
              {exp.featured ? "Unfeature" : "Feature"}
            </Button>
            <Button size="sm" variant="ghost" onClick={onPreview} className="rounded-full">
              <Eye size={14} /> Preview
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ArchivedRow({
  exp,
  busy,
  onApprove,
  onActivate,
  onFeature,
  onPreview,
}: {
  exp: AdminExperienceRow;
  busy: boolean;
  onApprove: () => void;
  onActivate: () => void;
  onFeature: () => void;
  onPreview: () => void;
}) {
  const paused = exp.status === "PAUSED";
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
      <StatusBadge status={exp.status} />
      <button
        onClick={onPreview}
        className="font-display text-sm font-bold hover:underline"
        aria-label={`Preview ${exp.title}`}
      >
        {exp.title}
      </button>
      <span className="text-xs text-muted-foreground">
        by {exp.hostName} · {exp.city} · {formatUsd(exp.price)}
      </span>
      <div className="ml-auto flex gap-2">
        {paused ? (
          // admin lock cleared → listing returns to APPROVED (J1-6)
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={onActivate}
            className="h-8 rounded-full font-bold text-success-strong hover:bg-success/10 hover:text-success-strong"
          >
            <Play size={13} /> Activate
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={onApprove}
            className="h-8 rounded-full font-bold text-success-strong hover:bg-success/10 hover:text-success-strong"
          >
            <Check size={13} /> Approve
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={onFeature}
          className="h-8 rounded-full"
        >
          <Star size={13} className={exp.featured ? "fill-current" : undefined} />
          {exp.featured ? "Unfeature" : "Feature"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onPreview} className="h-8 rounded-full">
          <Eye size={13} /> Preview
        </Button>
      </div>
    </div>
  );
}

// live & bookable listings: contextual Pause (J1-6) hides without auto-cancelling
// into "rejected"; bookings still auto-cancel per the API's moderation rules
function LiveListingRow({
  exp,
  busy,
  onPause,
  onFeature,
  onPreview,
}: {
  exp: AdminExperienceRow;
  busy: boolean;
  onPause: () => void;
  onFeature: () => void;
  onPreview: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
      <button
        onClick={onPreview}
        className="font-display text-sm font-bold hover:underline"
        aria-label={`Preview ${exp.title}`}
      >
        {exp.title}
      </button>
      <span className="text-xs text-muted-foreground">
        by {exp.hostName} · {exp.city} · {formatUsd(exp.price)} · {exp.upcomingSlots} upcoming
      </span>
      {exp.featured && (
        <span className="inline-flex items-center gap-1 rounded-full bg-volt px-2 py-0.5 text-[11px] font-bold text-volt-ink">
          <Star size={10} className="fill-current" /> Featured
        </span>
      )}
      <div className="ml-auto flex gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={onPause}
          className="h-8 rounded-full text-warning-strong hover:bg-warning/10 hover:text-warning-strong"
        >
          <Pause size={13} /> Pause
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={onFeature}
          className="h-8 rounded-full"
        >
          <Star size={13} className={exp.featured ? "fill-current" : undefined} />
          {exp.featured ? "Unfeature" : "Feature"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onPreview} className="h-8 rounded-full">
          <Eye size={13} /> Preview
        </Button>
      </div>
    </div>
  );
}

function ReportCard({
  report,
  busy,
  onResolve,
  onDismiss,
  onDeleteContent,
  onOpenTarget,
}: {
  report: AdminReportRow;
  busy: boolean;
  onResolve: () => void;
  onDismiss: () => void;
  onDeleteContent?: () => void;
  onOpenTarget?: () => void;
}) {
  const target = TARGET_META[report.targetType];
  // [R61/2-b] shared resolver (also feeds the moderation queue rows)
  const reason = reasonMeta(report.reason);
  const ReasonIcon = reason.icon;
  return (
    <div className="flex flex-col rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Avatar
            name={report.reporter.name}
            color={report.reporter.avatarColor}
            size={32}
          />
          <div>
            <p className="text-sm font-semibold leading-tight">{report.reporter.name}</p>
            <p className="text-xs text-muted-foreground">
              reported {relativeTime(report.createdAt)}
            </p>
          </div>
        </div>
        <StatusBadge status={report.status} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {target && (
          <span
            className={cn(
              "inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide",
              target.cls
            )}
          >
            {target.label}
          </span>
        )}
        {report.targetPreview &&
          (onOpenTarget ? (
            <button
              onClick={onOpenTarget}
              className="inline-flex max-w-56 items-center gap-1 text-start text-xs font-semibold text-foreground hover:underline"
              aria-label={`Open reported ${target?.label.toLowerCase() ?? "target"}`}
            >
              <span className="min-w-0 truncate">{report.targetPreview}</span>
              <ArrowUpRight size={12} className="shrink-0" aria-hidden />
            </button>
          ) : (
            <span className="max-w-56 truncate text-xs font-medium text-muted-foreground">
              {report.targetPreview}
            </span>
          ))}
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[11px] font-bold">
          <ReasonIcon size={12} aria-hidden /> {reason.label}
        </span>
      </div>

      {/* [A3-M5/R63] resolve/dismiss audit stamp — legacy rows (null name)
          render the bare status badge as before, no secondary line */}
      {report.status !== "OPEN" && report.resolvedByName ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {report.status === "RESOLVED" ? "Resolved" : "Dismissed"} by {report.resolvedByName}
          {report.resolvedAt ? ` · ${relativeTime(report.resolvedAt)}` : null}
        </p>
      ) : null}

      {report.details && (
        <p className="mt-2.5 grow rounded-xl bg-muted/60 px-3 py-2 text-sm text-foreground/80">
          “{report.details}”
        </p>
      )}

      {report.status === "OPEN" && (
        <div className="mt-3 flex gap-2 sm:justify-end">
          <Button
            size="sm"
            variant="success"
            disabled={busy}
            onClick={onResolve}
            className="rounded-full font-bold"
          >
            <Check size={13} /> Resolve
          </Button>
          {onDeleteContent && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={onDeleteContent}
              className="rounded-full text-destructive hover:text-destructive"
            >
              <Trash2 size={13} /> Delete content
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={onDismiss}
            className="rounded-full"
          >
            <X size={13} /> Dismiss
          </Button>
        </div>
      )}
    </div>
  );
}

// [R61/2-b] mobile moderation row — the ReportCard action grammar (view /
// resolve / dismiss / delete content) stacked in the F1-7 card shape; the
// parent owns navigation + the confirm-dialog targets (same setters the
// desktop table rows call). [A3-M4/R63] COMMUNITY rows carry the guarded
// delete-community action instead of the post/review content delete
function ModerationCard({
  report: r,
  busy,
  viewLabel,
  onView,
  onResolve,
  onDismiss,
  onDeleteContent,
  onDeleteCommunity,
}: {
  report: AdminReportRow;
  busy: boolean;
  viewLabel: string | null;
  onView?: () => void;
  onResolve: () => void;
  onDismiss: () => void;
  onDeleteContent?: () => void;
  onDeleteCommunity?: () => void;
}) {
  const target = TARGET_META[r.targetType];
  const reason = reasonMeta(r.reason);
  const ReasonIcon = reason.icon;
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        {target && (
          <span
            className={cn(
              "inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide",
              target.cls
            )}
          >
            {target.label}
          </span>
        )}
        <StatusBadge status={r.status} />
      </div>
      {r.targetPreview && (
        <p className="mt-2 truncate text-sm font-semibold leading-tight" title={r.targetPreview}>
          {r.targetPreview}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[11px] font-bold text-foreground">
          <ReasonIcon size={12} aria-hidden /> {reason.label}
        </span>
        <span>by {r.reporter.name}</span>
        <span>&middot; {relativeTime(r.createdAt)}</span>
        {/* [A3-M5/R63] resolve/dismiss audit stamp — legacy rows (null name)
            render the meta row as before */}
        {r.status !== "OPEN" && r.resolvedByName ? (
          <span>
            &middot; {r.status === "RESOLVED" ? "Resolved" : "Dismissed"} by {r.resolvedByName}
            {r.resolvedAt ? ` · ${relativeTime(r.resolvedAt)}` : null}
          </span>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {viewLabel && onView && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={onView}
            className="rounded-full font-bold"
          >
            <Eye size={13} /> {viewLabel}
          </Button>
        )}
        {r.status === "OPEN" && (
          <>
            <Button
              size="sm"
              variant="success"
              disabled={busy}
              onClick={onResolve}
              className="rounded-full font-bold"
            >
              <Check size={13} /> Resolve
            </Button>
            {/* [A3-M4/R63] COMMUNITY rows swap the destructive action for the
                guarded community cascade */}
            {onDeleteCommunity && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={onDeleteCommunity}
                className="rounded-full text-destructive hover:text-destructive"
              >
                <Trash2 size={13} /> Delete community
              </Button>
            )}
            {onDeleteContent && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={onDeleteContent}
                className="rounded-full text-destructive hover:text-destructive"
              >
                <Trash2 size={13} /> Delete content
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={onDismiss}
              className="rounded-full"
            >
              <X size={13} /> Dismiss
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
