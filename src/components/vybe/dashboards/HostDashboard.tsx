"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useLayoutEffect,
  type ReactNode,
  cloneElement,
  isValidElement,
} from "react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  Plus,
  Wallet,
  Users,
  Star,
  Eye,
  Pause,
  Play,
  CalendarPlus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  X,
  Check,
  XCircle,
  PartyPopper,
  Pencil,
  MapPin,
  Clock,
  ImagePlus,
  CalendarDays,
  Loader2,
  Flame,
  MessageSquare,
  RefreshCw,
  CircleAlert,
  Landmark,
  MoreVertical,
  Lock,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
// [R62-B] delete-listing confirm (AlertDialog) + its "..." card menu
// (DropdownMenu) — the AdminDashboard/TripsView patterns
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useVybe } from "@/lib/store";
import { get, post, patch, del } from "@/lib/api";
import { CATEGORIES, CITIES, TAG_OPTIONS, HOST_SHARE_RATE, SERVICE_FEE_RATE } from "@/lib/constants";
import type { HostStats, BookingDTO, HostSummary, PayoutDTO, ExperienceDTO } from "@/lib/types";
import { Avatar } from "../Brand";
import {
  CategoryIcon,
  CategoryChip,
  RatingStars,
  EmptyState,
  FeaturedBadge,
  IdentityBadge,
  MediaFrame,
  PageHeader,
  StatusBadge,
  VybeImage,
  adjacentRadioIndex,
  categoryColorVar,
  formatUsd,
  formatPrice,
  formatDuration,
  formatDateLong,
  formatDateShort,
} from "../bits";
import { Stepper } from "../Stepper";
import { cn } from "@/lib/utils";

// [R36/QA1-12] real, computed claims (SocialProof.tsx pattern): fee/share
// percents derive from the pricing constants, never hardcoded
const SERVICE_FEE_PCT = Math.round(SERVICE_FEE_RATE * 100); // 12
const HOST_SHARE_PCT = Math.round(HOST_SHARE_RATE * 100); // 88

// [W3-rest/R52] iso layout-effect alias (BookingModal/TripsView pattern): it
// runs before Radix's passive mount-focus steals activeElement, and the
// window guard keeps SSR clean (useLayoutEffect warns when server-rendered).
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// [B-5/R51] payout destinations the host can pick at request time — the
// ledger stores UPPER_SNAKE codes and the API accepts exactly this enum
type PayoutMethod = "BANK_TRANSFER" | "PAYPAL";
const PAYOUT_METHODS: { value: PayoutMethod; label: string }[] = [
  { value: "BANK_TRANSFER", label: "Bank transfer" },
  { value: "PAYPAL", label: "PayPal" },
];
// [B-5/R51] explicit labels beat the generic humanizer for the known codes
// ("PayPal", not "Paypal"); exotic admin-stamped codes still fall through
function payoutMethodLabel(method: string): string {
  const known = PAYOUT_METHODS.find((m) => m.value === method)?.label;
  if (known) return known;
  return (method || "Payout")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
}

// ---------- local DTOs ----------

interface HostListingSlot {
  id: string;
  startAt: string;
  spotsTotal: number;
  spotsLeft: number;
  // [R30-11] live bookings on this slot (host/admin GET only; absent for
  // public consumers) — booked dates swap delete for cancel-with-refund
  bookings?: number;
}

interface HostListing {
  id: string;
  title: string;
  tagline: string;
  category: string;
  city: string;
  price: number;
  status: string; // PENDING | APPROVED | REJECTED | PAUSED
  // [B-6/R51] admin reject reason (null = none was given; never fabricated)
  rejectionNote: string | null;
  // [R62-B] admin-lock flags from the overview DTO: suspendedByAdmin=true on
  // a PAUSED row is the moderation lock — the PATCH resume path 403s on it, so
  // the card renders a locked state instead of a Resume button. Approve
  // clears it, so APPROVED rows are never locked.
  suspendedByAdmin: boolean;
  // restore marker for admin user-suspend pauses (carried for DTO parity; the
  // lock itself is always the suspendedByAdmin flag above)
  pausedBySuspension: boolean;
  rating: number;
  reviewCount: number;
  bookingCount: number;
  viewCount: number;
  featured: boolean;
  images: string[];
  createdAt: string;
  nextSlots: HostListingSlot[];
}

type HostBooking = BookingDTO & { guest: HostSummary };

// The overview API returns `availableBalance` inside stats (see /api/host/overview)
// even though the shared HostStats type omits it, so extend locally.
type HostStatsWithBalance = HostStats & { availableBalance: number };

// [A2-M4/R63] payout rows now carry the masked destination label (the server
// masks on write — the full value is never stored); local extension of the
// shared PayoutDTO, same dialect as HostStatsWithBalance above
type HostPayout = PayoutDTO & { destinationLabel: string | null };

interface OverviewData {
  stats: HostStatsWithBalance;
  bookings: HostBooking[];
  listings: HostListing[];
  payouts: HostPayout[];
  // [A2-M4/R63] saved payout defaults (masked server-side) the overview route
  // additionally returns — the request form surfaces destinationLabel as its
  // "Last used" hint; method is the stored PayoutMethod code, null = none
  payoutDefaults: { method: string | null; destinationLabel: string | null };
}

// ---------- constants ----------

const CITY_COORDS: Record<string, { lat: number; lng: number; country: string }> = {
  Dubai: { lat: 25.2048, lng: 55.2708, country: "United Arab Emirates" },
  Riyadh: { lat: 24.7136, lng: 46.6753, country: "Saudi Arabia" },
  Jeddah: { lat: 21.4858, lng: 39.1925, country: "Saudi Arabia" },
  Lisbon: { lat: 38.7223, lng: -9.1393, country: "Portugal" },
  Barcelona: { lat: 41.3874, lng: 2.1686, country: "Spain" },
  Tokyo: { lat: 35.6762, lng: 139.6503, country: "Japan" },
  Bali: { lat: -8.4095, lng: 115.1889, country: "Indonesia" },
  Marrakech: { lat: 31.6295, lng: -7.9811, country: "Morocco" },
  "Mexico City": { lat: 19.4326, lng: -99.1332, country: "Mexico" },
  "New York": { lat: 40.7128, lng: -74.006, country: "United States" },
};

// [R61/⑧-stock-picker] PRESET_IMAGES (17 hardcoded stock photos shown as a
// prod "Gallery" picker) was REMOVED from the wizard surface this round.
// Verified importers before deleting: it had exactly one consumer in this
// file (the StepPhotos picker pool). The seed's overlapping CDN URLs live in
// scripts/seed-images.json — a separate list, not an importer, untouched.

// [R63 register] pre-existing canvas palette — raw hex by design: canvas
// fillStyle cannot use Tailwind tokens; documented deviation
// (not theme-tokens-eligible)
const CONFETTI_COLORS = ["#FF5A30", "#D6F94C", "#F59E0B", "#2FA97D", "#E84AA0", "#B45ADF"];

// [R62-B] the overview route's booking-list slice cap (take:150) — the tab
// count shows the exact stats.totalBookings aggregate, so the cap needs its
// own disclosure footnote (R60-C admin pattern)
const BOOKINGS_ROUTE_CAP = 150;

// ---------- small helpers ----------

function fmtSlotDate(iso: string): string {
  // [R58/P2#10] rides the shared long format (weekday + month + day + time) —
  // the slot-chip " · " separator variant retired
  return formatDateLong(iso);
}

// [B-18/R51] median first-reply latency in minutes → human units ("42m",
// "3h 20m", "2d 4h"); sub-minute replies are honest, not rounded to 0
// [R51-N4/R55] boundary fix: the old mixed rounding (Math.round on the
// minutes, Math.floor on the hours) overflowed at unit boundaries — 59.6m
// rendered "60m" and 119.6m rendered "1h 60m" ("1d 24h" in the day branch).
// Decision: round the total ONCE (half-up) and decompose the rounded value
// in pure integer units, so a boundary value carries coherently into the
// next unit — 59.6m → "1h", 119.6m → "2h", 2879.6m → "2d". Day-branch
// hours use floor (minutes are dropped there, same as before).
function fmtReplyMins(mins: number): string {
  if (mins < 1) return "under a minute";
  const total = Math.round(mins); // [R51-N4/R55] the single rounding point
  if (total < 60) return `${total}m`;
  if (total < 48 * 60) {
    const h = Math.floor(total / 60);
    const m = total % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  return h > 0 ? `${d}d ${h}h` : `${d}d`;
}

function nowLocalValue(): string {
  const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

function nextWeekendSlots(spots: number): { startAt: string; spotsTotal: number }[] {
  const out: { startAt: string; spotsTotal: number }[] = [];
  const today = new Date();
  const offset = (6 - today.getDay() + 7) % 7 || 7; // strictly upcoming Saturday
  for (let i = 0; i < 4; i++) {
    out.push({
      startAt: new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset + i * 7, 18, 0, 0, 0).toISOString(),
      spotsTotal: spots,
    });
  }
  return out;
}

function nextDailySlots(spots: number): { startAt: string; spotsTotal: number }[] {
  const out: { startAt: string; spotsTotal: number }[] = [];
  const today = new Date();
  for (let i = 1; i <= 7; i++) {
    out.push({
      startAt: new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, 19, 0, 0, 0).toISOString(),
      spotsTotal: spots,
    });
  }
  return out;
}

function sortByUpcomingFirst(bookings: HostBooking[]): HostBooking[] {
  const order: Record<string, number> = { CONFIRMED: 0, COMPLETED: 1, CANCELLED: 2 };
  return [...bookings].sort((a, b) => {
    const so = (order[a.status] ?? 3) - (order[b.status] ?? 3);
    if (so !== 0) return so;
    const ta = new Date(a.slot?.startAt ?? a.createdAt).getTime();
    const tb = new Date(b.slot?.startAt ?? b.createdAt).getTime();
    return a.status === "CONFIRMED" ? ta - tb : tb - ta;
  });
}

// ---------- main dashboard ----------

export function HostDashboard({ initialCreate = false }: { initialCreate?: boolean }) {
  // per-field selectors keep re-renders scoped to what the dashboard actually uses
  const user = useVybe((s) => s.user);
  const navigate = useVybe((s) => s.navigate);
  const requireAuth = useVybe((s) => s.requireAuth);
  const refreshUser = useVybe((s) => s.refreshUser);
  const [data, setData] = useState<OverviewData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<"bookings" | "listings" | "earnings">("bookings");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardKey, setWizardKey] = useState(0);
  const [busyListingId, setBusyListingId] = useState<string | null>(null);
  const [becomingHost, setBecomingHost] = useState(false);
  // [R30-10] host-side booking cancel (full refund path existed in the API
  // with zero UI callers — a host who could not run a booking had no exit)
  const [cancelBookingTarget, setCancelBookingTarget] = useState<HostBooking | null>(null);
  const [cancelBookingBusy, setCancelBookingBusy] = useState(false);
  // [B-7] host-side check-in / no-show: mark-completed window (opens at slot
  // start, the exact complement of the cancelable predicate below it in the
  // row) — the manual leg of the complete route
  const [completeBookingTarget, setCompleteBookingTarget] = useState<HostBooking | null>(null);
  const [completeBookingBusy, setCompleteBookingBusy] = useState(false);

  // [W3-rest/R52] R48-c focus-restore for the cancel/complete confirms: the
  // openers are the booking row's icon buttons, still mounted while the
  // dialogs run. The iso layout effect captures activeElement before Radix's
  // passive mount-focus steals it; after a successful cancel/complete the row
  // re-renders without its action and the restore no-ops (accepted R48 W2
  // behavior class — TripsView precedent).
  const cancelBookingOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!cancelBookingTarget) return;
    cancelBookingOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [cancelBookingTarget]);
  const completeBookingOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!completeBookingTarget) return;
    completeBookingOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [completeBookingTarget]);

  const openedCreateRef = useRef(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await get<OverviewData>("/api/host/overview");
      setData(res);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Could not load your dashboard");
    }
  }, []);

  useEffect(() => {
    if (user) void load();
    else setData(null);
  }, [user, load]);

  const openWizard = useCallback(() => {
    setWizardKey((k) => k + 1);
    setWizardOpen(true);
  }, []);

  // initialCreate opens the wizard once a signed-in host is available
  useEffect(() => {
    if (!initialCreate || openedCreateRef.current) return;
    if (user?.isHost) {
      openedCreateRef.current = true;
      openWizard();
    }
  }, [initialCreate, user, openWizard]);

  const toggleListing = async (listing: HostListing) => {
    setBusyListingId(listing.id);
    try {
      const next = listing.status === "APPROVED" ? "PAUSED" : "APPROVED";
      await patch(`/api/experiences/${listing.id}`, { status: next });
      toast.success(
        next === "PAUSED"
          ? `"${listing.title}" paused: guests can no longer book it`
          : `"${listing.title}" is live again`
      );
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the listing");
    } finally {
      setBusyListingId(null);
    }
  };

  // [R30-10] host cancels a booking → PATCH /api/bookings/:id (host leg of the
  // existing cancel route: full refund, spot release, both parties notified)
  const confirmCancelBooking = async () => {
    if (!cancelBookingTarget) return;
    setCancelBookingBusy(true);
    try {
      await patch(`/api/bookings/${cancelBookingTarget.id}`, { reason: "Cancelled by the host" });
      toast.success(`Booking ${cancelBookingTarget.code} cancelled: the guest is refunded in full and notified`);
      setCancelBookingTarget(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not cancel the booking");
    } finally {
      setCancelBookingBusy(false);
    }
  };

  // [B-7] host marks a started booking completed → POST /api/bookings/:id/complete
  // (check-in AND no-show close the same way — no separate no-show state)
  const confirmCompleteBooking = async () => {
    if (!completeBookingTarget) return;
    setCompleteBookingBusy(true);
    try {
      await post(`/api/bookings/${completeBookingTarget.id}/complete`, {});
      toast.success(
        `Booking ${completeBookingTarget.code} completed: the guest is asked to leave a review and your balance is updated`
      );
      setCompleteBookingTarget(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not complete the booking");
    } finally {
      setCompleteBookingBusy(false);
    }
  };

  // [A4-4] content edits are re-queued to PENDING by the API, so reflect that locally
  const editListing = (updated: HostListing) => {
    setData((d) =>
      d ? { ...d, listings: d.listings.map((x) => (x.id === updated.id ? updated : x)) } : d
    );
  };

  const becomeHost = async () => {
    setBecomingHost(true);
    try {
      await patch("/api/profile", { becomeHost: true });
      toast.success("Welcome to the host side, your dashboard is ready");
      await refreshUser();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not switch to host mode");
    } finally {
      setBecomingHost(false);
    }
  };

  const closeWizard = useCallback(() => {
    setWizardOpen(false);
    setTab("listings");
    void load();
  }, [load]);

  // ---------- not signed in ----------
  if (!user) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="rounded-3xl border border-dashed border-border bg-card p-10 text-center sm:p-16"
        >
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-flame-gradient">
            <Flame size={26} className="text-white" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold sm:text-3xl">
            Your host dashboard awaits
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Sign in to manage your listings, bookings, guests and payouts, everything that keeps
            your experiences humming.
          </p>
          <Button
            variant="flame"
            className="mt-6 rounded-full px-6"
            onClick={() => requireAuth("Sign in to access your host dashboard")}
          >
            Sign in
          </Button>
        </motion.div>
      </div>
    );
  }

  // ---------- signed in but not a host yet ----------
  if (!user.isHost) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="rounded-3xl border border-dashed border-border bg-card p-10 text-center sm:p-16"
        >
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-muted">
            <PartyPopper size={26} className="text-foreground" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold sm:text-3xl">
            Turn your passion into income
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            You are signed in as a guest. Switch on hosting to list experiences, host travelers and
            keep {HOST_SHARE_PCT}% of every booking.
          </p>
          <Button
            variant="flame"
            className="mt-6 rounded-full px-6"
            onClick={becomeHost}
            disabled={becomingHost}
          >
            {becomingHost && <Loader2 size={16} className="animate-spin" />}
            {becomingHost ? "Switching you on…" : "Become a host"}
          </Button>
        </motion.div>
      </div>
    );
  }

  // ---------- loading ----------
  if (!data && !loadError) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-10 w-64 rounded-full" />
          <Skeleton className="h-10 w-44 rounded-full" />
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="mt-6 h-72 rounded-2xl" />
        <Skeleton className="mt-8 h-9 w-72 rounded-full" />
        <div className="mt-6 space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  // ---------- load error ----------
  if (loadError && !data) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="rounded-3xl border border-destructive/30 bg-card p-12 text-center">
          <h1 className="font-display text-xl font-bold">Something went sideways</h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{loadError}</p>
          <Button variant="flame" className="mt-5 rounded-full" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const isBusiness = user.accountType === "BUSINESS";
  const firstName = user.name.split(/\s+/)[0];
  const { stats } = data;
  // sr-only chart summary computed from the data (G1-13)
  const revenueMonths = stats.revenueByMonth;
  const revenueFirst = revenueMonths[0]?.revenue ?? 0;
  const revenueLast = revenueMonths.at(-1)?.revenue ?? 0;
  const revenueSummary =
    revenueMonths.length > 0
      ? `Revenue trended ${revenueLast >= revenueFirst ? "up" : "down"} from ${formatUsd(revenueFirst)} to ${formatUsd(revenueLast)} over the last ${revenueMonths.length} months`
      : "No revenue recorded yet";
  const sortedBookings = sortByUpcomingFirst(data.bookings);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {/* header */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
      >
        <PageHeader
          title={isBusiness ? "Business dashboard" : `Welcome back, ${firstName}`}
          subtitle={
            (isBusiness
              ? "Listings, bookings and payouts for your team, all in one place."
              : "Here is what is happening with your experiences today.") +
            (stats.pendingListings > 0
              ? ` ${stats.pendingListings} listing${stats.pendingListings === 1 ? " is" : "s are"} in review.`
              : "")
          }
          actions={
            <>
              <IdentityBadge role={isBusiness ? "BUSINESS" : "HOST"} />
              {user.reviewCount > 0 && <RatingStars rating={user.rating} />}
              <Button variant="flame" className="rounded-full px-5" onClick={openWizard}>
                <Plus size={16} /> Create an experience
              </Button>
            </>
          }
        />
      </motion.div>

      {/* stats */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, delay: 0.05 }}
        className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <div className="col-span-2 rounded-2xl bg-flame-gradient p-5 text-white">
          <div className="flex items-center gap-2 text-white">
            <Wallet size={16} />
            <span className="text-xs font-semibold uppercase tracking-wide">Available to withdraw</span>
          </div>
          <p className="mt-2 font-display text-2xl font-bold sm:text-3xl">
            {formatUsd(stats.availableBalance)}
          </p>
          <p className="mt-1 text-xs text-white">completed earnings minus payouts</p>
        </div>
        <StatCard
          label="Upcoming bookings"
          value={stats.upcomingBookings}
          sub={`${stats.totalBookings} all-time`}
        />
        <StatCard
          label="Upcoming guests"
          value={stats.upcomingGuests}
          sub="across confirmed bookings"
        />
        <StatCard
          label="Avg rating"
          value={stats.avgRating > 0 ? stats.avgRating.toFixed(1) : "New"}
          star
          sub={`${stats.reviewCount} ${stats.reviewCount === 1 ? "review" : "reviews"}`}
        />
        <StatCard
          label="Occupancy"
          value={`${stats.occupancyRate}%`}
          sub="spots booked · next 30 days"
          progress={stats.occupancyRate}
        />
        {/* [B-18/R51] real responsiveness (median first-reply latency from
            conversation history; schema's fictional responseRate default is
            never surfaced). "—" when there is no history. */}
        <StatCard
          label="Median reply"
          value={stats.medianReplyMins != null ? fmtReplyMins(stats.medianReplyMins) : "—"}
          sub={
            stats.responseRate != null
              ? `answers ${stats.responseRate}% of inquiries`
              : "New host — no inquiries yet"
          }
        />
        {/* [B-20/R51] views→bookings conversion — honest aggregate, "—" until
            the listings have any views */}
        <StatCard
          label="Views to bookings"
          value={
            stats.bookingConversion != null
              ? // [R51-N4/R55] clamp at display: bookings can outpace views
                // (the booking counter can predate the view counter), and a
                // raw "134%" conversion reads as a bug — the honest ceiling
                // is 100 (and the floor 0)
                `${Math.min(100, Math.max(0, stats.bookingConversion))}%`
              : "—"
          }
          sub={
            // [R57/R56-N3] defensive display clamp — the counter reads 0,
            // never negative (the ratio above is already server-clamped)
            stats.totalViews > 0
              ? `${stats.totalViews.toLocaleString("en-US")} views · ${Math.max(0, stats.netBookings).toLocaleString("en-US")} bookings`
              : "no listing views yet"
          }
        />
      </motion.div>

      {/* revenue chart */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, delay: 0.1 }}
        className="mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-bold">Revenue</h2>
            <p className="text-xs text-muted-foreground">Last 6 months · after the {SERVICE_FEE_PCT}% service fee</p>
          </div>
          <Badge variant="outline" className="rounded-full">
            {stats.totalBookings} booking{stats.totalBookings === 1 ? "" : "s"} lifetime
          </Badge>
        </div>
        <div className="mt-4 h-56 w-full">
          <figure className="h-full">
            <div
              role="img"
              aria-label={`Monthly revenue bar chart: ${revenueSummary}`}
              className="h-full"
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.revenueByMonth} margin={{ top: 4, right: 4, left: -12, bottom: 0 }}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    width={44}
                  />
                  <Tooltip
                    cursor={{ fill: "color-mix(in srgb, var(--flame) 8%, transparent)" }}
                    formatter={(value) => [formatUsd(Number(value)), "Revenue"]}
                    contentStyle={{
                      background: "var(--card)",
                      border: "1px solid var(--border)",
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                    labelStyle={{ color: "var(--foreground)", fontWeight: 600 }}
                    itemStyle={{ color: "var(--flame)" }}
                  />
                  <Bar dataKey="revenue" fill="var(--flame)" radius={[6, 6, 0, 0]} maxBarSize={38} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <figcaption className="sr-only">{revenueSummary}</figcaption>
          </figure>
        </div>
      </motion.div>

      {/* tabs */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, delay: 0.15 }}
      >
        <Tabs value={tab} onValueChange={(v) => setTab(v as "bookings" | "listings" | "earnings")} className="mt-8">
          {/* [R57/R50-N2] 36px hit targets — Trips parity (admin is 44px;
              the shared-tab recipe note stays in ROADMAP) */}
          <TabsList className="h-auto w-full justify-start overflow-x-auto rounded-full p-1 sm:w-fit dark:*:data-[state=active]:border-border dark:*:data-[state=active]:bg-card">
            <TabsTrigger value="bookings" className="rounded-full min-h-9 px-4 py-2 sm:px-5">
              {/* [R62-B] exact aggregate, not the loaded slice: the route caps
                  the list at take:150 while stats.totalBookings counts all — the
                  old slice-length label silently undercounted */}
              Bookings ({stats.totalBookings})
            </TabsTrigger>
            <TabsTrigger value="listings" className="rounded-full min-h-9 px-4 py-2 sm:px-5">
              Listings ({data.listings.length})
            </TabsTrigger>
            <TabsTrigger value="earnings" className="rounded-full min-h-9 px-4 py-2 sm:px-5">
              Earnings
            </TabsTrigger>
          </TabsList>

          <TabsContent value="bookings" className="mt-5">
            {sortedBookings.length === 0 ? (
              <EmptyState
                icon={CalendarDays}
                title="No bookings yet"
                body="Once guests book your experiences, every reservation lands here with guest details and payout info."
                action={
                  <Button variant="flame" className="rounded-full" onClick={openWizard}>
                    <Plus size={16} /> Create your first experience
                  </Button>
                }
              />
            ) : (
              <>
                <div className="space-y-3">
                  {sortedBookings.map((b) => (
                    <BookingRow
                      key={b.id}
                      booking={b}
                      onOpen={() => navigate({ name: "experience", id: b.experience.id })}
                      onCancel={() => setCancelBookingTarget(b)}
                      onComplete={() => setCompleteBookingTarget(b)}
                    />
                  ))}
                </div>
                {/* [R62-B] cap honesty (R60-C admin footnote pattern): the route
                    returns the latest 150 bookings while the tab count above is
                    the exact aggregate — when the slice is at the cap, disclose
                    instead of silently truncating */}
                {data.bookings.length >= BOOKINGS_ROUTE_CAP && (
                  <p className="mt-3 px-1 text-xs text-muted-foreground">
                    Showing your latest {BOOKINGS_ROUTE_CAP} bookings.
                  </p>
                )}
              </>
            )}
          </TabsContent>

          <TabsContent value="listings" className="mt-5">
            <ListingsTab
              listings={data.listings}
              busyId={busyListingId}
              onToggle={toggleListing}
              onChanged={() => void load()}
              onCreate={openWizard}
              onView={(l) => navigate({ name: "experience", id: l.id })}
              onEdited={editListing}
            />
          </TabsContent>

          <TabsContent value="earnings" className="mt-5">
            <EarningsTab
              stats={stats}
              payouts={data.payouts}
              payoutDefaults={data.payoutDefaults}
              onChanged={() => void load()}
            />
          </TabsContent>
        </Tabs>
      </motion.div>

      {/* creation wizard */}
      <CreateWizard
        key={wizardKey}
        open={wizardOpen}
        hostId={user.id}
        defaultCity={user.city && CITIES.includes(user.city) ? user.city : ""}
        onClose={closeWizard}
      />

      {/* [R30-10] host cancel-booking confirm — mirrors the TripsView guest
          dialog: what it costs the guest (nothing) and who gets told */}
      <Dialog open={!!cancelBookingTarget} onOpenChange={(o) => !o && !cancelBookingBusy && setCancelBookingTarget(null)}>
        <DialogContent
          className="rounded-3xl sm:max-w-md"
          // [W3-rest/R52] R48-c pattern: replace Radix's no-trigger no-op (focus
          // lands on <body>) with the captured row opener; after a successful
          // cancel the row loses its action and the restore no-ops (accepted)
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = cancelBookingOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">Cancel this booking?</DialogTitle>
            <DialogDescription>
              {cancelBookingTarget && (
                <>
                  {cancelBookingTarget.experience.title} · {cancelBookingTarget.guests}{" "}
                  {cancelBookingTarget.guests === 1 ? "guest" : "guests"} ·{" "}
                  {cancelBookingTarget.slot ? fmtSlotDate(cancelBookingTarget.slot.startAt) : "no date"}
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-2xl bg-warning/10 p-4 text-sm font-semibold text-warning-strong">
              The guest is refunded in full ({formatUsd(cancelBookingTarget?.totalAmount ?? 0)}) and
              notified immediately. The spots go back on sale right away.
            </div>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1 rounded-full" onClick={() => setCancelBookingTarget(null)} disabled={cancelBookingBusy}>
                Keep booking
              </Button>
              <Button variant="destructive" className="flex-1 rounded-full" onClick={() => void confirmCancelBooking()} disabled={cancelBookingBusy}>
                {cancelBookingBusy && <Loader2 size={15} className="animate-spin" />}
                {cancelBookingBusy ? "Cancelling…" : "Cancel booking"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* [B-7] host check-in / no-show confirm — the positive mirror of the
          cancel dialog above: what closing the session means for both sides */}
      <Dialog open={!!completeBookingTarget} onOpenChange={(o) => !o && !completeBookingBusy && setCompleteBookingTarget(null)}>
        <DialogContent
          className="rounded-3xl sm:max-w-md"
          // [W3-rest/R52] R48-c pattern: replace Radix's no-trigger no-op (focus
          // lands on <body>) with the captured row opener; after a successful
          // complete the row loses its action and the restore no-ops (accepted)
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = completeBookingOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">Mark this booking completed?</DialogTitle>
            <DialogDescription>
              {completeBookingTarget && (
                <>
                  {completeBookingTarget.experience.title} · {completeBookingTarget.guests}{" "}
                  {completeBookingTarget.guests === 1 ? "guest" : "guests"} ·{" "}
                  {completeBookingTarget.slot ? fmtSlotDate(completeBookingTarget.slot.startAt) : "no date"}
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-2xl bg-success/15 p-4 text-sm font-semibold text-success-strong">
              This checks in the party and closes the session. The guest is asked to leave a review and
              ≈{formatUsd((completeBookingTarget?.totalAmount ?? 0) * HOST_SHARE_RATE)} is added to
              your balance right away. Guests who didn't show are closed the same way today — VYBE has
              no separate no-show state.
            </div>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1 rounded-full" onClick={() => setCompleteBookingTarget(null)} disabled={completeBookingBusy}>
                Not yet
              </Button>
              <Button variant="success" className="flex-1 rounded-full" onClick={() => void confirmCompleteBooking()} disabled={completeBookingBusy}>
                {completeBookingBusy && <Loader2 size={15} className="animate-spin" />}
                {completeBookingBusy ? "Completing…" : "Mark completed"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------- status chip for use on photos ----------

const PHOTO_STATUS_DOT: Record<string, string> = {
  APPROVED: "bg-success",
  CONFIRMED: "bg-success",
  PENDING: "bg-warning",
  PENDING_REVIEW: "bg-warning",
  REJECTED: "bg-destructive",
  SUSPENDED: "bg-destructive",
};

/** Solid, theme-aware status chip for overlaying photos (a tinted badge is
 * illegible over imagery): card surface + foreground text + coloured dot. */
function PhotoStatus({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-card/90 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-foreground",
        className
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", PHOTO_STATUS_DOT[status] ?? "bg-muted-foreground")} />
      {status.replace(/_/g, " ")}
    </span>
  );
}

// ---------- stat card ----------

function StatCard({
  label,
  value,
  sub,
  progress,
  star,
}: {
  label: string;
  value: ReactNode;
  sub: string;
  progress?: number;
  star?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      {/* [R45-D3] one KPI grammar with AdminDashboard: number first, quiet
          sentence-case label under it — the old icon-row + uppercase-label
          grammar was a second dialect (the flame money tile above stays the
          one gradient exception) */}
      <p className="font-display text-2xl font-bold">
        {value}
        {star && <Star size={15} className="ms-1 inline fill-star text-star" />}
      </p>
      <p className="mt-1 text-xs font-medium text-muted-foreground">{label}</p>
      {typeof progress === "number" && <Progress value={progress} className="mt-2.5 h-1.5" />}
      <p className="mt-1.5 text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}

// ---------- bookings ----------

function BookingRow({
  booking,
  onOpen,
  onCancel,
  onComplete,
}: {
  booking: HostBooking;
  onOpen: () => void;
  onCancel: () => void;
  onComplete: () => void;
}) {
  const navigate = useVybe((s) => s.navigate);
  const [msgBusy, setMsgBusy] = useState(false);
  // [R30-10] the cancel action only exists for future CONFIRMED bookings —
  // past/ended/completed/cancelled rows have nothing left to cancel
  const cancelable =
    booking.status === "CONFIRMED" &&
    !!booking.slot?.startAt &&
    new Date(booking.slot.startAt).getTime() > Date.now();
  // [B-7] the complete action is the exact mirror: CONFIRMED and the slot
  // already started (check-in at the venue or a no-show — both close here;
  // the auto-complete job would eventually do the same flip)
  const completable =
    booking.status === "CONFIRMED" &&
    !!booking.slot?.startAt &&
    new Date(booking.slot.startAt).getTime() <= Date.now();

  // host-initiated DM: POST /api/conversations is deduped server-side, so this
  // is idempotent: re-opening just jumps back into the existing thread (J1-4)
  const messageGuest = async () => {
    setMsgBusy(true);
    try {
      const res = await post<{ conversationId: string }>("/api/conversations", {
        partnerId: booking.guest.id,
        experienceId: booking.experience.id,
      });
      navigate({ name: "messages", id: res.conversationId });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not open chat");
    } finally {
      setMsgBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:gap-4">
      <button
        onClick={onOpen}
        className="block w-full shrink-0 sm:w-28"
        aria-label={booking.experience.title}
      >
        <MediaFrame
          src={booking.experience.images[0] || "/favicon.svg"}
          alt={booking.experience.title}
          ratio="card"
          rounded="rounded-xl"
          sizes="120px"
        />
      </button>
      <div className="min-w-0 flex-1">
        {/* [R50] title-first scan order (audit P1#5): guest rows lead with the
            experience title; the host rows put the status chip + code above it
            — same entity, two scan orders. Title leads, code+status join the
            meta line, money stays the right rail */}
        <button onClick={onOpen} className="block w-full text-start">
          <h3 className="truncate font-display font-bold hover:underline">{booking.experience.title}</h3>
        </button>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <StatusBadge status={booking.status} />
          <span className="font-mono text-xs text-muted-foreground">{booking.code}</span>
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <CalendarDays size={12} /> {booking.slot ? fmtSlotDate(booking.slot.startAt) : <><span aria-hidden="true">&mdash;</span><span className="sr-only">No date scheduled</span></>}
          </span>
          <span className="inline-flex items-center gap-1">
            <Users size={12} /> {booking.guests} {booking.guests === 1 ? "guest" : "guests"}
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin size={12} /> {booking.experience.city}
          </span>
        </p>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end sm:justify-center sm:gap-1">
        <p className="font-display text-lg font-bold">{formatUsd(booking.totalAmount)}</p>
        <div className="flex flex-wrap items-center gap-2 sm:max-w-[22rem] sm:justify-end">
          <div className="flex min-w-0 max-w-[10rem] items-center gap-2 sm:max-w-[14rem]">
            <Avatar name={booking.guest.name} color={booking.guest.avatarColor} size={22} />
            <span className="min-w-0 truncate text-xs text-muted-foreground">{booking.guest.name}</span>
          </div>
          <Button
            variant="outline"
            size="icon"
            className="h-11 w-11 shrink-0 rounded-full"
            onClick={() => void messageGuest()}
            disabled={msgBusy}
            aria-label={`Message ${booking.guest.name} about this booking`}
          >
            {msgBusy ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <MessageSquare size={15} />
            )}
          </Button>
          {cancelable && (
            <Button
              variant="outline"
              className="h-11 w-11 shrink-0 rounded-full px-0 text-destructive hover:text-destructive sm:w-auto sm:px-4"
              onClick={onCancel}
              aria-label={`Cancel booking ${booking.code} (full refund to the guest)`}
            >
              <XCircle size={15} />
              <span className="hidden sm:inline">Cancel</span>
            </Button>
          )}
          {completable && (
            <Button
              variant="outline"
              className="h-11 w-11 shrink-0 rounded-full px-0 text-[var(--success-strong)] hover:text-[var(--success-strong)] sm:w-auto sm:px-4"
              onClick={onComplete}
              aria-label={`Mark booking ${booking.code} as completed (check-in or no-show)`}
            >
              <Check size={15} />
              <span className="hidden sm:inline">Complete</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- listings ----------

function ListingsTab({
  listings,
  busyId,
  onToggle,
  onChanged,
  onCreate,
  onView,
  onEdited,
}: {
  listings: HostListing[];
  busyId: string | null;
  onToggle: (l: HostListing) => void;
  onChanged: () => void;
  onCreate: () => void;
  onView: (l: HostListing) => void;
  onEdited: (l: HostListing) => void;
}) {
  if (listings.length === 0) {
    return (
      <EmptyState
        icon={CalendarPlus}
        title="No listings yet"
        body="Create your first experience: it takes about 5 minutes and goes in front of travelers the moment it is approved."
        action={
          <Button variant="flame" className="rounded-full" onClick={onCreate}>
            <Plus size={16} /> New listing
          </Button>
        }
      />
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {listings.length} listing{listings.length === 1 ? "" : "s"} · new listings are usually
          approved within 24 hours
        </p>
        <Button variant="flame" size="sm" className="rounded-full" onClick={onCreate}>
          <Plus size={14} /> New listing
        </Button>
      </div>
      <div className={cn("grid gap-4", listings.length > 1 ? "sm:grid-cols-2 xl:grid-cols-3" : "max-w-md")}>
        {listings.map((l) => (
          <ListingCard
            key={l.id}
            listing={l}
            busy={busyId === l.id}
            onToggle={() => onToggle(l)}
            onChanged={onChanged}
            onView={() => onView(l)}
            onEdited={() => onEdited({ ...l, status: "PENDING" })}
          />
        ))}
      </div>
    </div>
  );
}

function ListingCard({
  listing,
  busy,
  onToggle,
  onChanged,
  onView,
  onEdited,
}: {
  listing: HostListing;
  busy: boolean;
  onToggle: () => void;
  onChanged: () => void;
  onView: () => void;
  onEdited: () => void;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  // [R62-B] delete-listing confirm — trigger-less AlertDialog (the
  // AdminDashboard confirm pattern) opened from the card's "..." menu
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // [W3-rest/R52] R48-c focus-restore: the opener is the card's "..." menu
  // trigger, still mounted while the AlertDialog runs; an unmounted card
  // no-ops (accepted). The iso layout effect beats Radix's passive
  // mount-focus — same pattern as the cancel/complete confirms above.
  const deleteOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!deleteOpen) return;
    deleteOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [deleteOpen]);

  // [R62-B] DELETE /api/experiences/:id — 409 (bookings on record) surfaces
  // verbatim so the host learns why the listing is protected instead of a
  // generic failure
  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await del(`/api/experiences/${listing.id}`);
      toast.success(`"${listing.title}" deleted`);
      setDeleteOpen(false);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete the listing");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <MediaFrame
        src={listing.images[0] || "/favicon.svg"}
        alt={listing.title}
        ratio="card"
        rounded="rounded-none"
        sizes="(max-width: 1024px) 100vw, 50vw"
      >
        {listing.status !== "APPROVED" && <div className="absolute inset-0 bg-background/55" />}
        <PhotoStatus status={listing.status} className="absolute left-3 top-3 z-10" />
        {listing.featured && <FeaturedBadge className="absolute right-3 top-3 z-10" />}
      </MediaFrame>
      <div className="space-y-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate font-display font-bold">{listing.title}</h3>
            <p className="mt-0.5 truncate text-sm text-muted-foreground">{listing.tagline}</p>
          </div>
          <p className="shrink-0 font-display font-bold">
            {formatUsd(listing.price)}
            <span className="text-xs font-normal text-muted-foreground"> /person</span>
          </p>
        </div>

        {/* [B-6/R51] rejection reason on the REJECTED card — the admin note used
            to live only in the bell notification. Quiet destructive tint; the
            fallback is honest, never a fabricated reason. */}
        {listing.status === "REJECTED" && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-3.5 py-2.5">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-destructive">
              <CircleAlert size={13} aria-hidden /> Reason from Vybe
            </p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {listing.rejectionNote ?? "No reason given"}
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
          <CategoryChip categoryKey={listing.category} />
          <RatingStars rating={listing.rating} />
          <span>{listing.reviewCount} {listing.reviewCount === 1 ? "review" : "reviews"}</span>
          <span>{listing.bookingCount} bookings</span>
          <span className="inline-flex items-center gap-1">
            <Eye size={12} /> {listing.viewCount}
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin size={12} /> {listing.city}
          </span>
        </div>

        {listing.nextSlots.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {listing.nextSlots.slice(0, 3).map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs">
                <Clock size={11} /> {fmtSlotDate(s.startAt)} · {s.spotsLeft}/{s.spotsTotal} left
              </span>
            ))}
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarPlus size={13} /> No upcoming dates. Add availability so guests can book.
          </p>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          {/* [R62-B] admin-locked PAUSED listing: suspendedByAdmin=true is the
              moderation lock — the PATCH resume path 403s ("This listing is
              locked by admin review"), so the card shows the lock state
              instead of a Resume button that always fails. Self-paused rows
              (flag false) keep their Resume button. */}
          {(listing.status === "APPROVED" ||
            (listing.status === "PAUSED" && !listing.suspendedByAdmin)) && (
            <Button variant="outline" size="sm" className="rounded-full" disabled={busy} onClick={onToggle}>
              {busy ? (
                <Loader2 size={14} className="animate-spin" />
              ) : listing.status === "APPROVED" ? (
                <Pause size={14} />
              ) : (
                <Play size={14} />
              )}
              {listing.status === "APPROVED" ? "Pause" : "Resume"}
            </Button>
          )}
          {listing.status === "PAUSED" && listing.suspendedByAdmin && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs font-semibold text-warning-strong">
              <Lock size={13} aria-hidden /> Locked by admin review
            </span>
          )}
          <Button
            variant={addOpen ? "secondary" : "outline"}
            size="sm"
            className="hidden rounded-full sm:inline-flex"
            onClick={() => setAddOpen((o) => !o)}
            aria-expanded={addOpen}
          >
            <CalendarPlus size={14} /> {addOpen ? "Hide dates" : "Add dates"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={() => setEditOpen(true)}
            aria-haspopup="dialog"
          >
            <Pencil size={14} /> Edit
          </Button>
          <Button variant="outline" size="sm" className="hidden rounded-full sm:inline-flex" onClick={onView}>
            <Eye size={14} /> View
          </Button>
          {/* [R62-B] card actions menu — destructive Delete listing lives one
              deliberate tap away (TripsView booking-row "..." pattern) */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 rounded-full"
                aria-label={`More actions for ${listing.title}`}
              >
                <MoreVertical size={15} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="rounded-xl">
              {/* G31: secondary actions fold into the menu on mobile */}
              <DropdownMenuItem className="sm:hidden" onClick={() => setAddOpen((o) => !o)}>
                <CalendarPlus size={14} /> {addOpen ? "Hide dates" : "Add dates"}
              </DropdownMenuItem>
              <DropdownMenuItem className="sm:hidden" onClick={onView}>
                <Eye size={14} /> View
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
                <Trash2 size={14} /> Delete listing
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {addOpen && (
          <AddDatesPanel listingId={listing.id} onChanged={onChanged} />
        )}

        <EditListingDialog
          listing={listing}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSaved={onEdited}
        />

        {/* [R62-B] delete-listing confirm — mirrors the AdminDashboard
            delete-content AlertDialog (destructive action, explicit copy,
            R48-c focus restore). A booked listing is rejected server-side
            with the 409 message, surfaced as an error toast. */}
        <AlertDialog
          open={deleteOpen}
          onOpenChange={(o) => {
            if (!deleting) setDeleteOpen(o);
          }}
        >
          <AlertDialogContent
            className="rounded-3xl sm:max-w-md"
            // [W3-rest/R52] R48-c pattern: return focus to the "..." menu
            // trigger; an unmounted card no-ops (accepted)
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              const opener = deleteOpenerRef.current;
              if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle className="font-display">
                Delete "{listing.title}"?
              </AlertDialogTitle>
              <AlertDialogDescription>
                This permanently removes the listing and its schedule. Booked listings
                can't be deleted.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="rounded-full" disabled={deleting}>
                Keep listing
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  void confirmDelete();
                }}
                disabled={deleting}
                className={cn(buttonVariants({ variant: "destructive" }), "rounded-full font-bold")}
              >
                {deleting ? "Deleting…" : "Delete listing"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

function AddDatesPanel({
  listingId,
  onChanged,
}: {
  listingId: string;
  onChanged: () => void;
}) {
  const [dateVal, setDateVal] = useState("");
  const [spots, setSpots] = useState("8");
  const [busy, setBusy] = useState(false);
  const [slots, setSlots] = useState<HostListingSlot[] | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  // [R30-11] cancel-date (refunds guests) confirm state
  const [cancelSlotTarget, setCancelSlotTarget] = useState<HostListingSlot | null>(null);
  const [cancellingSlot, setCancellingSlot] = useState(false);

  // [W3-rest/R52] R48-c focus-restore for the cancel-date confirm: the opener
  // is the slot row's X icon button, still mounted while the dialog runs; the
  // post-cancel slot refresh removes it and the restore no-ops (accepted R48
  // W2 class). The iso layout effect beats Radix's passive mount-focus.
  const cancelSlotOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!cancelSlotTarget) return;
    cancelSlotOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [cancelSlotTarget]);

  const loadSlots = useCallback(async () => {
    try {
      const res = await get<HostListingSlot[]>(`/api/experiences/${listingId}/availability`);
      setSlots(res);
    } catch {
      setSlots([]);
    }
  }, [listingId]);

  useEffect(() => {
    void loadSlots();
  }, [loadSlots]);

  const add = async () => {
    if (!dateVal) {
      toast.error("Pick a date and time first");
      return;
    }
    const start = new Date(dateVal);
    if (start.getTime() <= Date.now()) {
      toast.error("Pick a future date and time");
      return;
    }
    const n = Math.floor(Number(spots));
    if (!Number.isInteger(n) || n < 1 || n > 50) {
      toast.error("Spots must be between 1 and 50");
      return;
    }
    setBusy(true);
    try {
      const res = await post<{ created: number }>(`/api/experiences/${listingId}/availability`, {
        slots: [{ startAt: start.toISOString(), spotsTotal: n }],
      });
      toast.success(
        res.created > 0
          ? `${res.created} date${res.created === 1 ? "" : "s"} added to the schedule`
          : "That exact date already exists, nothing added"
      );
      setDateVal("");
      await loadSlots();
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add the date");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (slotId: string) => {
    setRemovingId(slotId);
    try {
      await del(`/api/experiences/${slotId}/availability`);
      toast.success("Date removed from the schedule");
      await loadSlots();
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove that date");
    } finally {
      setRemovingId(null);
    }
  };

  // [R30-11] cancel a booked date: PATCH action:"cancel" on the slot route
  // auto-cancels every CONFIRMED booking with full refunds + notifications —
  // the escape hatch that never existed for dates with bookings
  const cancelSlot = async () => {
    if (!cancelSlotTarget) return;
    setCancellingSlot(true);
    try {
      const res = await patch<{ bookingsCancelled: number }>(
        `/api/experiences/${cancelSlotTarget.id}/availability`,
        { action: "cancel" }
      );
      toast.success(
        res.bookingsCancelled > 0
          ? `Date cancelled: ${res.bookingsCancelled} booking${res.bookingsCancelled === 1 ? "" : "s"} refunded in full and notified`
          : "Date cancelled — no bookings were affected"
      );
      setCancelSlotTarget(null);
      await loadSlots();
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not cancel that date");
    } finally {
      setCancellingSlot(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-background/60 p-4">
      <p className="text-sm font-semibold">Add availability</p>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <Input
          type="datetime-local"
          value={dateVal}
          min={nowLocalValue()}
          onChange={(e) => setDateVal(e.target.value)}
          className="min-h-11 rounded-xl sm:flex-1"
          aria-label="New date and time"
        />
        <Input
          type="number"
          min={1}
          max={50}
          value={spots}
          onChange={(e) => setSpots(e.target.value)}
          className="min-h-11 rounded-xl sm:w-24"
          aria-label="Spots"
        />
        <Button
          variant="flame"
          className="rounded-xl"
          onClick={() => void add()}
          disabled={busy}
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add
        </Button>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">
        Upcoming open dates: guests can only book scheduled times. Dates with confirmed bookings
        cannot be removed — they can be cancelled (guests get full refunds).
      </p>
      <div className="mt-3 max-h-44 overflow-y-auto vybe-scroll">
        {slots === null ? (
          <div className="space-y-2">
            {Array.from({ length: 2 }).map((_, i) => (
              <Skeleton key={i} className="h-10 rounded-xl" />
            ))}
          </div>
        ) : slots.length === 0 ? (
          <p className="py-2 text-xs text-muted-foreground">No open dates yet. Add the first one above.</p>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border bg-card">
            {slots.map((s) => {
              const booked = (s.bookings ?? 0) > 0;
              return (
                <div key={s.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="inline-flex items-center gap-2 truncate">
                    <CalendarDays size={13} className="shrink-0 text-muted-foreground" />
                    <span className="truncate">{fmtSlotDate(s.startAt)}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {s.spotsLeft}/{s.spotsTotal} left
                    </span>
                    {booked && (
                      <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-foreground">
                        {s.bookings} booked
                      </span>
                    )}
                  </span>
                  {booked ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="relative h-7 w-7 shrink-0 rounded-lg text-muted-foreground hover:text-destructive before:absolute before:-inset-2 before:rounded-lg before:content-['']"
                      onClick={() => setCancelSlotTarget(s)}
                      aria-label={`Cancel ${fmtSlotDate(s.startAt)} — refunds its guests`}
                      title="Cancel date (refunds guests)"
                    >
                      <XCircle size={13} />
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="relative h-7 w-7 shrink-0 rounded-lg text-muted-foreground hover:text-destructive before:absolute before:-inset-2 before:rounded-lg before:content-['']"
                      onClick={() => void remove(s.id)}
                      disabled={removingId === s.id}
                      aria-label={`Remove ${fmtSlotDate(s.startAt)}`}
                    >
                      {removingId === s.id ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Trash2 size={13} />
                      )}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* [R30-11] cancel-date confirm — destructive with guest refunds */}
      <Dialog open={!!cancelSlotTarget} onOpenChange={(o) => !o && !cancellingSlot && setCancelSlotTarget(null)}>
        <DialogContent
          className="rounded-3xl sm:max-w-md"
          // [W3-rest/R52] R48-c pattern: replace Radix's no-trigger no-op (focus
          // lands on <body>) with the captured slot-row opener; a cancelled
          // date disappears from the list and the restore no-ops (accepted)
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = cancelSlotOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">Cancel this date?</DialogTitle>
            <DialogDescription>
              {cancelSlotTarget && fmtSlotDate(cancelSlotTarget.startAt)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-2xl bg-warning/10 p-4 text-sm font-semibold text-warning-strong">
              {cancelSlotTarget && cancelSlotTarget.bookings && cancelSlotTarget.bookings > 0
                ? `${cancelSlotTarget.bookings} confirmed booking${cancelSlotTarget.bookings === 1 ? "" : "s"} on this date get full refunds and notifications. `
                : "No bookings are tied to this date yet. "}
              The date comes off your schedule and stops selling immediately.
            </div>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1 rounded-full" onClick={() => setCancelSlotTarget(null)} disabled={cancellingSlot}>
                Keep date
              </Button>
              <Button variant="destructive" className="flex-1 rounded-full" onClick={() => void cancelSlot()} disabled={cancellingSlot}>
                {cancellingSlot && <Loader2 size={15} className="animate-spin" />}
                {cancellingSlot ? "Cancelling…" : "Cancel date"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------- edit listing dialog (A4-4) ----------

// [R62-B] image URL contract mirrors the create/PATCH schemas EXACTLY
// (src/app/api/experiences/route.ts and [id]/route.ts): absolute https URLs OR
// first-party /api/uploads/<uuid> upload links. The old https-only validator
// made every listing created with the wizard's device-upload store
// un-savable from the edit dialog (errors.images → Save disabled forever).
// Same regexes, same dual acceptance — the client gate can never reject a
// value the API accepts.
const IMAGE_HTTPS_RE = /^https:\/\/\S+/i;
const IMAGE_UPLOAD_RE = /^\/api\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// First-party seeded photos shipped in public/img/experiences (same as the API).
const IMAGE_SEED_RE = /^\/img\/experiences\/[a-z0-9][a-z0-9-]*\.jpg$/;
function isValidImageUrl(u: string): boolean {
  return IMAGE_HTTPS_RE.test(u) || IMAGE_UPLOAD_RE.test(u) || IMAGE_SEED_RE.test(u);
}

function EditListingDialog({
  listing,
  open,
  onOpenChange,
  onSaved,
}: {
  listing: HostListing;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSaved: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  // row-level prefill: the overview row carries title/tagline/price/images
  const [title, setTitle] = useState(listing.title);
  const [tagline, setTagline] = useState(listing.tagline);
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState(String(listing.price));
  const [maxGuests, setMaxGuests] = useState("");
  // [B-17/R51] min party size becomes editable in the edit flow too (string
  // state like the other numeric fields; prefilled from the detail DTO)
  const [minGuests, setMinGuests] = useState("1");
  // [R61/⑧-edit-parity] the six wizard-editable fields this dialog silently
  // could not edit: category, city, durationMins, highlights, included,
  // toBring. Row-level prefill for category/city (the overview row carries
  // both); duration + the list fields prefill from the detail DTO below,
  // exactly like description/maxGuests already did.
  const [category, setCategory] = useState(listing.category);
  const [city, setCity] = useState(listing.city);
  // [R61/⑧-edit-parity] the city the detail DTO loaded — the geo quad
  // (country/lat/lng) is only sent when the host actually CHANGES city, so an
  // unrelated edit never re-derives (and silently moves) the stored pin. The
  // seeded demo rows carry jittered coordinates that the CITY_COORDS table
  // does not know about; a change re-derives the canonical pin on purpose.
  const [origCity, setOrigCity] = useState(listing.city);
  const [durationMins, setDurationMins] = useState("");
  const [highlights, setHighlights] = useState<string[]>([]);
  const [included, setIncluded] = useState<string[]>([]);
  const [toBring, setToBring] = useState<string[]>([]);
  const [meetingPoint, setMeetingPoint] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [imagesText, setImagesText] = useState(listing.images.join("\n"));
  // Round-4 [C-F2]: a failed detail fetch must not leave the dialog on the empty
  // row-level prefill (Save would sit disabled on bogus field errors): surface
  // an inline retry instead and only apply the prefill once it succeeds
  const [detailError, setDetailError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // [W3-rest/R52] R48-c focus-restore: the opener is the listing card's Edit
  // button, mounted for the dialog's whole life (HelpDialog pattern — this
  // dialog receives open as a prop); capture activeElement on open before
  // Radix's passive mount-focus steals it. An unmounted card no-ops (accepted).
  const openerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!open) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  // the full record (description, guests limits, tags…) only comes from the
  // experience detail API: fetch it each time the dialog opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    get<ExperienceDTO>(`/api/experiences/${listing.id}`)
      .then((dto) => {
        if (cancelled) return;
        setDetailError(null);
        setTitle(dto.title);
        setTagline(dto.tagline);
        setDescription(dto.description);
        setPrice(String(dto.price));
        setMaxGuests(String(dto.maxGuests));
        setMinGuests(String(dto.minGuests));
        // [R61/⑧-edit-parity] full-field prefill for the six parity fields
        setCategory(dto.category);
        setCity(dto.city);
        setOrigCity(dto.city);
        setDurationMins(String(dto.durationMins));
        setHighlights(dto.highlights);
        setIncluded(dto.included);
        setToBring(dto.toBring);
        setMeetingPoint(dto.meetingPoint ?? "");
        setTags(dto.tags);
        setImagesText(dto.images.join("\n"));
      })
      .catch((e) => {
        // Round-4 [C-F2]: keep the dialog open with a retry instead of the
        // silently-broken empty prefill
        if (cancelled) return;
        setDetailError(
          e instanceof Error ? e.message : "Couldn't load the current listing details"
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, listing.id, attempt]);

  const images = useMemo(
    () =>
      imagesText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
    [imagesText]
  );

  const errors: Record<string, string | null> = {
    title:
      title.trim().length < 8 || title.trim().length > 80
        ? "Title must be 8 to 80 characters"
        : null,
    tagline:
      tagline.trim().length < 10 || tagline.trim().length > 140
        ? "Tagline must be 10 to 140 characters"
        : null,
    description:
      description.trim().length < 60 || description.trim().length > 4000
        ? "Description must be 60 to 4000 characters"
        : null,
    price:
      !Number.isFinite(Number(price)) || Number(price) < 1 ? "Price must be at least $1" : null,
    maxGuests:
      !Number.isInteger(Number(maxGuests)) || Number(maxGuests) < 1 || Number(maxGuests) > 50
        ? "Max guests must be between 1 and 50"
        : Number(maxGuests) < Number(minGuests)
          ? `Maximum guests cannot be below the minimum (${minGuests})`
          : null,
    // [B-17/R51] same bounds + cross-invariant as the wizard and the API
    minGuests:
      !Number.isInteger(Number(minGuests)) || Number(minGuests) < 1 || Number(minGuests) > 50
        ? "Min guests must be between 1 and 50"
        : Number(minGuests) > Number(maxGuests)
          ? `Minimum guests cannot exceed the maximum (${maxGuests})`
          : null,
    images:
      images.length < 1
        ? "Add at least one image URL"
        : images.length > 8
          ? "Up to 8 images"
          : images.some((u) => !isValidImageUrl(u))
            // [R62-B] mirrors the API schema's dual acceptance message
            ? "Images must be https URLs or VYBE uploads"
            : null,
    tags: tags.length > 8 ? "Up to 8 tags" : null,
    meetingPoint:
      meetingPoint.trim().length > 200
        ? "Meeting point must be 200 characters or fewer"
        : null,
    // [R61/⑧-edit-parity] same bounds as the wizard's validateAll + the
    // create/PATCH schemas (category enum + city list are Select-bounded in
    // the UI; the guards catch prefilled out-of-list values honestly)
    category: !category ? "Pick a category" : null,
    city: !CITIES.includes(city) ? "Pick a city" : null,
    durationMins:
      !Number.isInteger(Number(durationMins)) ||
      Number(durationMins) < 15 ||
      Number(durationMins) > 1440
        ? "Duration must be 15 to 1440 minutes"
        : null,
    highlights: highlights.length > 6 ? "Up to 6 highlights" : null,
    included: included.length > 8 ? "Up to 8 items" : null,
    toBring: toBring.length > 8 ? "Up to 8 items" : null,
  };
  const hasErrors = Object.values(errors).some(Boolean);

  const submit = async () => {
    if (hasErrors) return;
    // [R61/⑧-edit-parity] the location quad (city + country + lat + lng) is
    // derived from the shared CITY_COORDS table exactly like the wizard's
    // submit — but ONLY on a real city change (see origCity): the PATCH route
    // requires the full quad on city edits so the stored geo can never drift
    // from the name, while an unchanged city keeps its stored pin.
    const cityMeta = CITY_COORDS[city];
    setBusy(true);
    try {
      // same fields PATCH /api/experiences/:id accepts. The API re-queues
      // content edits to PENDING for re-review
      await patch(`/api/experiences/${listing.id}`, {
        title: title.trim(),
        tagline: tagline.trim(),
        description: description.trim(),
        price: Math.round(Number(price) * 100) / 100,
        maxGuests: Math.floor(Number(maxGuests)),
        minGuests: Math.floor(Number(minGuests)), // [B-17/R51] PATCH now accepts it
        category,
        ...(city !== origCity && cityMeta
          ? { city, country: cityMeta.country, lat: cityMeta.lat, lng: cityMeta.lng }
          : {}),
        durationMins: Number(durationMins),
        highlights,
        included,
        toBring,
        meetingPoint: meetingPoint.trim(),
        tags,
        images,
      });
      toast.success("Changes submitted — your listing pauses selling while in review");
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the listing");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent
        className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-lg"
        // [W3-rest/R52] R48-c pattern: return focus to the card's Edit button
        // (see openerRef above); an unmounted card no-ops (accepted)
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const opener = openerRef.current;
          if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
        }}
      >
        {/* header */}
        <div className="shrink-0 border-b border-border px-5 pb-4 pt-5 sm:px-6">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-bold">Edit listing</DialogTitle>
            <DialogDescription>
              {/* [R30-12] honest copy: a content edit re-queues the listing to
                  PENDING and it stops selling while in review — the old
                  "stays live" claim was false (PATCH delists immediately).
                  [R45-D9] one short caveat (the wizard review footer repeats
                  it; the mid-form footnote was deleted) */}
              Update the details below. Edits re-enter review · usually under
              24h — the listing pauses selling until approved.
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* form body */}
        <div className="min-h-0 flex-1 overflow-y-auto vybe-scroll px-5 py-5 sm:px-6">
          {loading && (
            <p className="mb-3 flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 size={13} className="animate-spin" /> Loading current details…
            </p>
          )}
          {detailError && !loading && (
            <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3.5">
              <p className="text-sm font-medium text-destructive-strong">
                Couldn&apos;t load the current listing details
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{detailError}</p>
              <Button
                size="sm"
                variant="flame"
                className="mt-3 rounded-full"
                onClick={() => setAttempt((a) => a + 1)}
              >
                <RefreshCw size={14} className="me-1.5" /> Retry
              </Button>
            </div>
          )}
          {!detailError && (
            <>
          <div className="space-y-4">
            <Field
              label="Title"
              htmlFor="edit-title"
              counter={`${title.trim().length}/80`}
              error={errors.title}
            >
              <Input
                id="edit-title"
                value={title}
                maxLength={80}
                onChange={(e) => setTitle(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
            <Field
              label="Tagline"
              htmlFor="edit-tagline"
              counter={`${tagline.trim().length}/140`}
              error={errors.tagline}
            >
              <Input
                id="edit-tagline"
                value={tagline}
                maxLength={140}
                onChange={(e) => setTagline(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
            <Field
              label="Description"
              htmlFor="edit-description"
              counter={`${description.trim().length}/4000`}
              error={errors.description}
            >
              <Textarea
                id="edit-description"
                value={description}
                rows={6}
                maxLength={4000}
                onChange={(e) => setDescription(e.target.value)}
                className="rounded-xl"
              />
            </Field>
            {/* [R61/⑧-edit-parity] category picker — the wizard StepBasics chip
                grid verbatim (aria-pressed selectable tiles + CategoryIcon),
                with the tokenized categoryColorVar accent */}
            <div>
              <Label>Category</Label>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {CATEGORIES.map((c) => {
                  const active = category === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setCategory(c.key)}
                      className={cn(
                        "rounded-2xl border p-3 text-start transition-all hover:bg-accent/50",
                        active ? "border-transparent bg-accent/60" : "border-border"
                      )}
                      style={active ? { outline: `2px solid ${categoryColorVar(c.key)}` } : undefined}
                      aria-pressed={active}
                    >
                      <CategoryIcon categoryKey={c.key} size={20} />
                      <p className="mt-1.5 text-xs font-bold leading-tight">{c.label}</p>
                    </button>
                  );
                })}
              </div>
              {!category && (
                <p className="mt-2 text-xs text-destructive">Pick a category to save</p>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Price per person"
                htmlFor="edit-price"
                error={errors.price}
                hint={
                  // [R25] live SAR preview: guests always see SAR, hosts enter
                  // USD — without this the host had to mentally convert 3.75×
                  Number.isFinite(Number(price)) && Number(price) > 0
                    ? `Guests see ${formatPrice(Number(price))} per person`
                    : undefined
                }
              >
                <div className="relative">
                  <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted-foreground">
                    $
                  </span>
                  <Input
                    id="edit-price"
                    type="number"
                    min={1}
                    max={10000}
                    step="0.01"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="min-h-11 rounded-xl ps-7"
                  />
                </div>
              </Field>
              <Field
                label="Max guests"
                htmlFor="edit-guests"
                error={errors.maxGuests}
                hint="1 to 50 guests per date"
              >
                <Input
                  id="edit-guests"
                  type="number"
                  min={1}
                  max={50}
                  value={maxGuests}
                  onChange={(e) => {
                    const v = e.target.value;
                    // [B-17/R51] clamp the min Select while max is typed so the
                    // pair can never go invalid from the UI (API still guards)
                    const n = Number(v);
                    if (Number.isInteger(n) && n >= 1 && Number(minGuests) > n)
                      setMinGuests(String(n));
                    setMaxGuests(v);
                  }}
                  className="min-h-11 rounded-xl"
                />
              </Field>
              {/* [B-17/R51] min party size — editable here too (prefilled from
                  the detail DTO), Select-bounded by maxGuests like the wizard */}
              <div>
                <Label>Min guests</Label>
                <Select value={minGuests} onValueChange={(v) => setMinGuests(v)}>
                  <SelectTrigger className="mt-1.5 w-full min-h-11 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from(
                      { length: Math.min(Number.isInteger(Number(maxGuests)) && Number(maxGuests) >= 1 ? Number(maxGuests) : 8, 50) },
                      (_, i) => String(i + 1)
                    ).map((n) => (
                      <SelectItem key={n} value={n}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-xs text-muted-foreground">
                  Bookings need at least this many guests
                </p>
              </div>
              {/* [R61/⑧-edit-parity] city Select — the wizard StepBasics control
                  verbatim (CITIES list); the location quad is derived at submit */}
              <div>
                <Label>City</Label>
                <Select value={city} onValueChange={(v) => setCity(v)}>
                  <SelectTrigger className="mt-1.5 w-full min-h-11 rounded-xl">
                    <SelectValue placeholder="Where does it happen?" />
                  </SelectTrigger>
                  <SelectContent>
                    {CITIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!CITIES.includes(city) && (
                  <p className="mt-2 text-xs text-destructive">Pick a city to save</p>
                )}
              </div>
            </div>
            {/* [R61/⑧-edit-parity] duration — the wizard StepPricing control
                (Field + number input + quick chips, aria-pressed chips) */}
            <Field
              label="Duration (minutes)"
              htmlFor="edit-duration"
              hint="15 to 1440 minutes"
              error={errors.durationMins}
            >
              <Input
                id="edit-duration"
                type="number"
                min={15}
                max={1440}
                step={15}
                value={durationMins}
                onChange={(e) => setDurationMins(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
            <div className="flex flex-wrap gap-1.5">
              {[
                { mins: 60, label: "1h" },
                { mins: 90, label: "1.5h" },
                { mins: 120, label: "2h" },
                { mins: 180, label: "3h" },
              ].map((d) => (
                <Button
                  key={d.mins}
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn(
                    "rounded-full",
                    Number(durationMins) === d.mins && "border-flame text-flame"
                  )}
                  aria-pressed={Number(durationMins) === d.mins}
                  onClick={() => setDurationMins(String(d.mins))}
                >
                  {d.label}
                </Button>
              ))}
            </div>
            <Field
              label="Meeting point"
              htmlFor="edit-meeting"
              counter={`${meetingPoint.trim().length}/200`}
              error={errors.meetingPoint}
            >
              <Input
                id="edit-meeting"
                value={meetingPoint}
                maxLength={200}
                onChange={(e) => setMeetingPoint(e.target.value)}
                placeholder="Where guests meet you"
                className="min-h-11 rounded-xl"
              />
            </Field>
            <Field
              label="Photos"
              htmlFor="edit-images"
              counter={`${images.length}/8`}
              error={errors.images}
              hint="One image URL per line, 1 to 8 — https URLs or VYBE upload links"
            >
              <Textarea
                id="edit-images"
                value={imagesText}
                rows={4}
                onChange={(e) => setImagesText(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
            {/* [R61/⑧-edit-parity] highlights / included / toBring — the shared
                TagListInput with the wizard's exact labels, caps, placeholders
                and hints */}
            <TagListInput
              label="Highlights"
              values={highlights}
              onChange={setHighlights}
              max={6}
              placeholder="e.g. Hidden rooftop bar at golden hour"
              hint="Up to 6: the moments guests will brag about"
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TagListInput
                label="What is included"
                values={included}
                onChange={setIncluded}
                max={8}
                placeholder="e.g. Drinks, bike rental"
                hint="Up to 8 items"
              />
              <TagListInput
                label="What to bring"
                values={toBring}
                onChange={setToBring}
                max={8}
                placeholder="e.g. Comfortable shoes, sunscreen"
                hint="Up to 8 items"
              />
            </div>
            <TagListInput
              label="Tags"
              values={tags}
              onChange={setTags}
              max={8}
              placeholder="e.g. food, hidden gem"
            />
          </div>
            </>
          )}
        </div>

        {/* footer */}
        <div className="shrink-0 border-t border-border px-5 py-4 sm:px-6">
          <div className="flex items-center justify-end gap-3">
            <Button
              variant="ghost"
              className="rounded-full"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              variant="flame"
              className="rounded-full"
              onClick={() => void submit()}
              disabled={busy || loading || hasErrors || !!detailError}
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Save
              changes
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------- earnings ----------

function EarningsTab({
  stats,
  payouts,
  payoutDefaults,
  onChanged,
}: {
  stats: HostStatsWithBalance;
  payouts: HostPayout[];
  // [A2-M4/R63] the saved masked defaults ride the overview payload
  payoutDefaults: OverviewData["payoutDefaults"];
  onChanged: () => void;
}) {
  const balance = stats.availableBalance;
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  // [B-5/R51] payout destination picked at request time — previously every
  // row silently carried the schema default (BANK_TRANSFER)
  const [method, setMethod] = useState<PayoutMethod>("BANK_TRANSFER");
  // [A2-M4/R63] optional destination for this request — bank account / IBAN
  // / PayPal email; the server masks it (only the last 4 characters persist)
  // and stamps method + masked label as the user's defaults, which resurface
  // as the Last-used hint after the refetch
  const [destination, setDestination] = useState("");
  // [R58/R51-N6] roving tabindex focus targets — arrows move the payout
  // selection AND focus, so the radiogroup is a single tab stop (C-F13)
  const methodRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    setAmount(balance > 0 ? balance.toFixed(2) : "");
  }, [balance]);

  const amt = Number(amount);
  const error =
    amount === ""
      ? null
      : !Number.isFinite(amt) || amt <= 0
        ? "Enter an amount to withdraw"
        : amt < 10
          ? "Minimum payout is $10"
          : amt > balance
            ? "Amount exceeds your available balance"
            : null;
  const canSubmit = !busy && Number.isFinite(amt) && amt >= 10 && amt <= balance;

  const submit = async () => {
    if (!canSubmit) return;
    // [A2-M4/R63] destination is optional: present means trimmed ≥ 6 chars;
    // empty omits the field entirely so the pre-contract payload stays valid
    const dest = destination.trim();
    if (dest.length > 0 && dest.length < 6) {
      toast.error("Destination must be at least 6 characters");
      return;
    }
    const rounded = Math.round(amt * 100) / 100;
    setBusy(true);
    try {
      await post<{ id: string; status: string; method: string }>("/api/host/payouts", {
        amount: rounded,
        method,
        // [A2-M4/R63] sent only when filled — the server masks it (never
        // stores the full value) and persists the masked label + method as
        // the user's defaults; the onChanged refetch resurfaces both
        ...(dest ? { destination: dest } : {}),
      });
      toast.success(
        `${formatUsd(rounded)} payout requested via ${payoutMethodLabel(method)}: it is being processed`
      );
      setAmount("");
      // [R63-RV-N5] clear the raw destination too — a lingering full account
      // number would silently ride the next request (and the input should not
      // hold sensitive text between requests anyway)
      setDestination("");
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not request the payout");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="font-display text-2xl font-bold">{formatUsd(balance)}</p>
          <p className="mt-1 text-xs font-medium text-muted-foreground">Available balance</p>
          <p className="mt-1.5 text-xs text-muted-foreground">request a payout below once approved</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="font-display text-2xl font-bold">{formatUsd(stats.pendingPayout)}</p>
          <p className="mt-1 text-xs font-medium text-muted-foreground">Pending payout</p>
          <p className="mt-1.5 text-xs text-muted-foreground">currently being processed</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="font-display text-2xl font-bold">{formatUsd(stats.paidPayout)}</p>
          <p className="mt-1 text-xs font-medium text-muted-foreground">Paid out</p>
          <p className="mt-1.5 text-xs text-muted-foreground">lifetime earnings withdrawn</p>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <h3 className="font-display font-bold">Request a payout</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Payouts are processed by VYBE once your request is approved. Minimum $10 per transfer.
        </p>
        {/* [B-5/R51] compact destination picker — two toggle chips, no hover
            transforms/shadows (house policy), radiogroup semantics for AT */}
        <div className="mt-4">
          <Label>Payout method</Label>
          <div
            className="mt-1.5 flex flex-wrap gap-1.5"
            role="radiogroup"
            aria-label="Payout method"
          >
            {PAYOUT_METHODS.map((m, i) => (
              <button
                key={m.value}
                type="button"
                role="radio"
                aria-checked={method === m.value}
                disabled={busy}
                onClick={() => setMethod(m.value)}
                onKeyDown={(e) => {
                  // [C-F13/R58] arrows select + focus the adjacent payout method
                  const next = adjacentRadioIndex(
                    e.key,
                    PAYOUT_METHODS.findIndex((x) => x.value === method),
                    PAYOUT_METHODS.length
                  );
                  if (next < 0) return;
                  e.preventDefault();
                  setMethod(PAYOUT_METHODS[next].value);
                  // focus target: refs like the other three radiogroups
                  methodRefs.current[next]?.focus();
                }}
                tabIndex={method === m.value ? 0 : -1}
                ref={(el) => {
                  methodRefs.current[i] = el;
                }}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  method === m.value
                    ? "border-flame bg-accent/40 text-flame-deep"
                    : "border-border text-muted-foreground hover:bg-accent/60"
                )}
              >
                {m.value === "BANK_TRANSFER" ? (
                  <Landmark size={15} aria-hidden />
                ) : (
                  <Wallet size={15} aria-hidden />
                )}
                {m.label}
              </button>
            ))}
          </div>
        </div>
        {/* [A2-M4/R63] optional destination — the server masks it (only the
            last 4 characters persist) and the saved default surfaces as the
            Last-used hint, never the raw value */}
        <div className="mt-3">
          <Label htmlFor="payout-destination">Destination</Label>
          <p className="mt-1 text-xs text-muted-foreground">
            Bank account, IBAN, or PayPal email. Stored masked — we keep only the last 4 characters.
          </p>
          <Input
            id="payout-destination"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            maxLength={60}
            placeholder="IBAN or PayPal email"
            className="mt-1.5 min-h-11 rounded-xl"
          />
          {payoutDefaults.destinationLabel && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              Last used: {payoutDefaults.destinationLabel}
            </p>
          )}
        </div>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="sm:flex-1">
            <div className="relative">
              <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted-foreground">
                $
              </span>
              <Input
                type="number"
                min={10}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="min-h-11 rounded-xl ps-7"
                aria-label="Payout amount"
                placeholder="0.00"
              />
            </div>
            {error && <p className="mt-1.5 text-xs font-medium text-destructive">{error}</p>}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[25, 50, 100].map((pct) => (
              <Button
                key={pct}
                variant="outline"
                size="sm"
                className="rounded-full"
                disabled={balance < 10}
                onClick={() => setAmount(((balance * pct) / 100).toFixed(2))}
              >
                {pct}%
              </Button>
            ))}
          </div>
          <Button
            variant="flame"
            className="rounded-full sm:w-40"
            disabled={!canSubmit}
            onClick={() => void submit()}
          >
            {busy && <Loader2 size={15} className="animate-spin" />}
            {busy ? "Requesting…" : "Request payout"}
          </Button>
        </div>
        {balance < 10 && (
          <p className="mt-2 text-xs text-muted-foreground">
            You need at least $10 in available balance to request a payout.
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <h3 className="font-display font-bold">Payout history</h3>
        {payouts.length === 0 ? (
          /* [R50] shared EmptyState (audit P2#9) — the dashed box was
              hand-rolled; join the canonical empty-state pattern (no CTA —
              the first withdrawal is earned, not prompted) */
          <EmptyState
            className="mt-3 border-0 bg-transparent p-6 sm:p-6"
            title="No payouts yet"
            body="Your first withdrawal will show up here."
          />
        ) : (
          <>
            <div className="mt-3 max-h-96 overflow-y-auto vybe-scroll rounded-2xl border border-border hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payouts.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="text-muted-foreground">
                        {/* [R58/P2#10] shared short-date helper — the inline
                            toLocaleDateString dupe retired */}
                        {formatDateShort(p.createdAt)}
                      </TableCell>
                      <TableCell className="font-display font-bold">{formatUsd(p.amount)}</TableCell>
                      {/* [R50] humanize the payout method enum (audit P2#8);
                          [B-5/R51] explicit labels for the two host-pickable
                          destinations keep "PayPal" camel-case correct */}
                      {/* [A2-M4/R63] masked destination under the method; "—"
                          when the row predates destinations (null = never
                          captured) */}
                      <TableCell className="text-muted-foreground">
                        {payoutMethodLabel(p.method || "BANK_TRANSFER")}
                        {p.destinationLabel && <span className="block text-xs">{p.destinationLabel}</span>}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={p.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {/* [R59/D-8] mobile: stacked cards (the admin F1-7 structural
                pattern; divergence: scroll-capped at the same max-h-96 as
                the desktop sibling rather than the admin's 15-item slice —
                payout history grows by manual withdrawals, not feed churn) */}
            <div className="mt-3 max-h-96 space-y-2 overflow-y-auto vybe-scroll md:hidden">
              {payouts.map((p) => (
                <div key={p.id} className="rounded-xl border border-border p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">{formatDateShort(p.createdAt)}</span>
                    <StatusBadge status={p.status} />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-bold">{formatUsd(p.amount)}</span>
                    <span className="text-xs text-muted-foreground">
                      {/* [A2-M4/R63] masked destination beside the method;
                          "—" when the row predates destinations */}
                      {payoutMethodLabel(p.method || "BANK_TRANSFER")}{p.destinationLabel ? ` · ${p.destinationLabel}` : ""}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------- creation wizard ----------

// [R61/⑧-pricing-step-2] step order: Pricing is step 2 (index 1) — the audit
// flagged price buried at the old step 4 (it rode the Schedule step). The
// commercial shape (price + party size + duration) is one coherent step now;
// Story keeps the narrative fields (description/highlights/included/toBring/
// tags). Any change to this ORDER must pair with a WIZARD_DRAFT_VERSION bump +
// read-path migration (see the v2→v3 block below) — a stored draft's `step` is
// an INDEX, so a reorder silently re-points old drafts at the wrong screens.
const STEP_LABELS = ["Basics", "Pricing", "Story", "Photos", "Schedule", "Review"] as const;

interface WizardForm {
  title: string;
  tagline: string;
  category: string;
  city: string;
  meetingPoint: string;
  description: string;
  highlights: string[];
  included: string[];
  toBring: string[];
  tags: string[];
  maxGuests: string;
  minGuests: string;
  durationMins: string;
  images: string[];
  price: string;
  slots: { startAt: string; spotsTotal: number }[];
}

function blankForm(defaultCity: string): WizardForm {
  return {
    title: "",
    tagline: "",
    category: "",
    city: defaultCity,
    meetingPoint: "",
    description: "",
    highlights: [],
    included: [],
    toBring: [],
    tags: [],
    maxGuests: "8",
    // [B-17/R51] min party size finally settable in the wizard (the create
    // API has accepted minGuests all along; the form never sent it)
    minGuests: "1",
    durationMins: "90",
    images: [],
    price: "",
    slots: [],
  };
}

// [B-11/R52] wizard draft persistence — a versioned JSON snapshot of the
// whole WizardForm + current step, keyed per host (shared devices never
// cross-contaminate). All localStorage access is try/catch-guarded (Safari
// private mode throws) and shape-checked, so a malformed or foreign-version
// draft is discarded silently. Runs client-side only (effects below).
// [N3/R53] v2 added the write timestamp (ts): a 30-day TTL on read means a
// months-old draft (whose slots may be past-date — the server would bounce
// them anyway, reviewer N3) is silently discarded instead of restored. v1
// (R52) drafts lack ts and the shape guard rejects them.
// [R61/⑧-pricing-step-2] v3 = the step reorder (Pricing becomes step 2;
// labels shift 1→2, 2→3, 3→4, 4→5). The FORM is field-keyed so it survives
// the reorder verbatim; only the stored step INDEX changes meaning — so v2
// drafts are MIGRATED on read (form preserved, step remapped label-for-
// label via V2_TO_V3_STEP below; TTL still honored on the original ts).
// Any draft that fails the v2 shape (incl. the R52-N5/R55 numeric guards) is
// discarded quietly — the standing pattern; the next debounced write then
// stamps a fresh v3 snapshot, so stale state clears in one pass.
const WIZARD_DRAFT_VERSION = 3;
// [R61/⑧-pricing-step-2] v2's step count (the pre-reorder 5-step wizard);
// bounds the v2 step index before remapping
const V2_STEP_COUNT = 5;
// [R61/⑧-pricing-step-2] v2 step index → v3 step index (label-anchored:
// Basics 0→0, Story 1→2, Photos 2→3, Schedule 3→4, Review 4→5 — the new
// Pricing step slots in at 1 and pushes everything after it down one)
const V2_TO_V3_STEP = [0, 2, 3, 4, 5] as const;
// [N3/R53] drafts expire after 30 days of sitting untouched
const WIZARD_DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

interface WizardDraft {
  v: number;
  step: number;
  form: WizardForm;
  ts: number; // [N3/R53] write time (epoch ms) — drives the TTL
}

function wizardDraftKey(hostId: string): string {
  return `vybe:wizard-draft:${hostId}`;
}

// [R52-N5/R55] blank ("") = a field cleared mid-edit — tolerated so a
// transient empty never discards the draft; any other value must parse as a
// positive integer. Shared by the read-side shape guard AND the write-side
// debounce gate so a degenerate numeric string ("1.5", "0", "1e" — a
// paused mid-typing state) can never strand the whole draft: the write side
// simply holds the last valid draft instead (W2/R55 reviewer).
const blankOrPositiveIntStr = (v: string): boolean =>
  v === "" || (Number.isInteger(Number(v)) && Number(v) > 0);

function numericFormFieldsOk(
  f: Pick<WizardForm, "minGuests" | "maxGuests" | "durationMins">,
): boolean {
  return (
    blankOrPositiveIntStr(f.minGuests) &&
    blankOrPositiveIntStr(f.maxGuests) &&
    blankOrPositiveIntStr(f.durationMins) &&
    !(
      f.maxGuests !== "" &&
      f.minGuests !== "" &&
      Number(f.maxGuests) < Number(f.minGuests)
    )
  );
}

function isWizardDraft(d: unknown): d is WizardDraft {
  if (typeof d !== "object" || d === null) return false;
  const draft = d as Record<string, unknown>;
  if (draft.v !== WIZARD_DRAFT_VERSION) return false;
  // [N3/R53] ts is required — a finite epoch-ms write time
  if (typeof draft.ts !== "number" || !Number.isFinite(draft.ts)) return false;
  if (
    typeof draft.step !== "number" ||
    !Number.isInteger(draft.step) ||
    draft.step < 0 ||
    draft.step > STEP_LABELS.length - 1
  )
    return false;
  return wizardFormShapeOk(draft.form);
}

// [R61/⑧-pricing-step-2] v2 draft guard (the pre-reorder 5-step wizard): same
// envelope as v3 — only the version, the step bound (V2_STEP_COUNT) and the
// step MEANING differ. Reuses wizardFormShapeOk so a v2 draft must pass the
// same field/numeric/list/slot rules as a current one before it migrates.
function isWizardDraftV2(d: unknown): d is WizardDraft {
  if (typeof d !== "object" || d === null) return false;
  const draft = d as Record<string, unknown>;
  if (draft.v !== 2) return false;
  if (typeof draft.ts !== "number" || !Number.isFinite(draft.ts)) return false;
  if (
    typeof draft.step !== "number" ||
    !Number.isInteger(draft.step) ||
    draft.step < 0 ||
    draft.step > V2_STEP_COUNT - 1
  )
    return false;
  return wizardFormShapeOk(draft.form);
}

// [R61/⑧-pricing-step-2] the FORM shape is version-independent (field-keyed —
// the whole point of the v2→v3 migration): string fields, numeric-string
// guards, string-array fields, slot objects. Extracted from the old
// isWizardDraft so the v3 guard and the v2 migration validate the SAME form
// rules (R52-N5/R55 hardening included) instead of drifting copies.
function wizardFormShapeOk(f: unknown): boolean {
  if (typeof f !== "object" || f === null) return false;
  const form = f as Record<string, unknown>;
  for (const k of [
    "title",
    "tagline",
    "category",
    "city",
    "meetingPoint",
    "description",
    "maxGuests",
    "minGuests",
    "durationMins",
    "price",
  ]) {
    if (typeof form[k] !== "string") return false;
  }
  // [R52-N5/R55] shape-guard hardening: wrong shapes were already rejected,
  // but degenerate numbers passed and surfaced as cosmetic NaN spots. The
  // numeric form strings must PARSE as positive integers when non-blank;
  // a blank "" (a field cleared mid-edit at a debounce fire) is tolerated
  // so a momentarily-empty field can never discard the whole draft (the
  // R52-W1 data-loss class — publish validation still gates blanks).
  // Number.isInteger excludes NaN/±Infinity, so every numeric field here
  // and below is finite by construction. Rejected quietly: a bad draft
  // reads as no draft, never a crash. numericFormFieldsOk is shared with
  // the write side (see the debounce effect) per the W2/R55 reviewer; the
  // string loop above proved these three fields are strings, so the view
  // cast is sound.
  const numericView: Pick<WizardForm, "minGuests" | "maxGuests" | "durationMins"> = {
    minGuests: form.minGuests as string,
    maxGuests: form.maxGuests as string,
    durationMins: form.durationMins as string,
  };
  if (!numericFormFieldsOk(numericView)) return false;
  for (const k of ["highlights", "included", "toBring", "tags", "images"]) {
    const list = form[k];
    if (!Array.isArray(list) || !list.every((x) => typeof x === "string")) return false;
  }
  const slots = form.slots;
  if (
    !Array.isArray(slots) ||
    !slots.every((s) => {
      if (typeof s !== "object" || s === null) return false;
      const slot = s as Record<string, unknown>;
      const spots = slot.spotsTotal;
      // [R52-N5/R55] slot guest counts are positive integers — NaN, zero,
      // negatives and fractions are the cosmetic-NaN class
      return (
        typeof slot.startAt === "string" &&
        typeof spots === "number" &&
        Number.isInteger(spots) &&
        spots > 0
      );
    })
  )
    return false;
  return true;
}

function readWizardDraft(hostId: string): WizardDraft | null {
  try {
    const raw = window.localStorage.getItem(wizardDraftKey(hostId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    // [R61/⑧-pricing-step-2] accept the current v3 envelope, or migrate a v2
    // draft written by the pre-reorder wizard: the field-keyed FORM carries
    // over verbatim; the stale step INDEX is remapped label-for-label
    // (V2_TO_V3_STEP) so the host re-opens on the semantically same screen.
    // The hydrated snapshot / debounce / flush all see only the migrated
    // (v3-indexed) draft — old indices never leak past this read. A v2 draft
    // that fails the shape guard is discarded quietly like any malformed
    // draft (standing pattern); the next debounced write stamps v3.
    const draft = isWizardDraft(parsed)
      ? parsed
      : isWizardDraftV2(parsed)
        ? {
            v: WIZARD_DRAFT_VERSION,
            step: V2_TO_V3_STEP[parsed.step],
            form: parsed.form,
            ts: parsed.ts,
          }
        : null;
    if (!draft) return null;
    // [N3/R53] TTL: an expired draft is silently discarded (key removed) —
    // restoring a months-old draft buys nothing but stale slots. The v2
    // migration keeps the ORIGINAL ts, so old drafts still age out here.
    if (Date.now() - draft.ts > WIZARD_DRAFT_TTL_MS) {
      window.localStorage.removeItem(wizardDraftKey(hostId));
      return null;
    }
    return draft;
  } catch {
    return null; // malformed JSON or a blocked localStorage — never fatal
  }
}

// [N3/R53] the ts stamp is written here so every write path carries it by
// construction (callers pass the draft body; the function adds the clock)
function writeWizardDraft(hostId: string, draft: Omit<WizardDraft, "ts">): void {
  try {
    window.localStorage.setItem(wizardDraftKey(hostId), JSON.stringify({ ...draft, ts: Date.now() }));
  } catch {
    // private mode / quota exceeded — drafts are best-effort by design
  }
}

function clearWizardDraft(hostId: string): void {
  try {
    window.localStorage.removeItem(wizardDraftKey(hostId));
  } catch {
    // blocked localStorage — nothing to clear
  }
}

// [R56/R55-N1] the hydrated (step, form) baseline captured at restore time —
// what the skip-write-on-match predicate compares the live state against.
// Null unless a real draft hydrated, so a draftless wizard never skips.
interface WizardDraftSnapshot {
  step: number;
  form: WizardForm;
}

// [R56/R55-N1] deep equality for the form's plain-JSON shapes (strings,
// string arrays, slot objects with string/number fields — exactly what
// isWizardDraft lets through): a short structural walk; no Map/Set/Date
// cases to entertain, and NaN cannot occur (spotsTotal is integer-guarded
// on read). Reference equality short-circuits the common untouched case.
function wizardJsonDeepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keysA = Object.keys(ao);
  if (keysA.length !== Object.keys(bo).length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(bo, k) || !wizardJsonDeepEqual(ao[k], bo[k]))
      return false;
  }
  return true;
}

// [R56/R55-N1] the skip-write-on-match predicate — ONE source of truth
// shared by the debounced write AND the unmount flush (R55): a payload that
// still equals the hydrated snapshot is an untouched reopened draft and is
// not written at all (no ts refresh / TTL re-arm).
function draftMatchesHydratedSnapshot(
  snapshot: WizardDraftSnapshot | null,
  step: number,
  form: WizardForm,
): boolean {
  return snapshot !== null && snapshot.step === step && wizardJsonDeepEqual(snapshot.form, form);
}

// [B-11/R52] only a draft with real user content announces itself on restore
// (blank open-then-close round-trips stay silent — no false "Draft restored").
// [W1/R52] reviewer: numeric-only tweaks (min/max guests, duration, city) are
// real content too — without these, a tweak-only draft was silently clobbered.
function draftHasUserContent(f: WizardForm, defaultCity: string): boolean {
  return (
    f.title.trim() !== "" ||
    f.tagline.trim() !== "" ||
    f.description.trim() !== "" ||
    f.meetingPoint.trim() !== "" ||
    f.category !== "" ||
    f.price !== "" ||
    f.city !== defaultCity ||
    f.minGuests !== "1" ||
    f.maxGuests !== "8" ||
    f.durationMins !== "90" ||
    f.highlights.length > 0 ||
    f.included.length > 0 ||
    f.toBring.length > 0 ||
    f.tags.length > 0 ||
    f.images.length > 0 ||
    f.slots.length > 0
  );
}

// [R61/⑧-pricing-step-2] the per-step error arrays track STEP_LABELS order
// exactly: [0]=Basics, [1]=Pricing (NEW — price/duration/party size moved in
// from Story+Schedule), [2]=Story (description), [3]=Photos, [4]=Schedule,
// [5]=Review (terminal, no gates). submit()'s failing-index jump, stepOk and
// the stepper all read this one source, so the reorder needs no other guards.
function validateAll(f: WizardForm): string[][] {
  const e: string[][] = [[], [], [], [], [], []];
  if (f.title.trim().length < 8) e[0].push("Title needs at least 8 characters");
  if (f.title.trim().length > 80) e[0].push("Title must be 80 characters or fewer");
  if (f.tagline.trim().length < 10) e[0].push("Tagline needs at least 10 characters");
  if (f.tagline.trim().length > 140) e[0].push("Tagline must be 140 characters or fewer");
  if (!f.category) e[0].push("Pick a category");
  if (!f.city) e[0].push("Pick a city");
  if (f.meetingPoint.trim().length > 200) e[0].push("Meeting point must be 200 characters or fewer");

  const price = Number(f.price);
  if (!Number.isFinite(price) || price < 1) e[1].push("Price must be at least $1");
  const dur = Number(f.durationMins);
  if (!Number.isInteger(dur) || dur < 15 || dur > 1440) e[1].push("Duration must be 15 to 1440 minutes");
  const guests = Number(f.maxGuests);
  if (!Number.isInteger(guests) || guests < 1 || guests > 50) e[1].push("Max guests must be between 1 and 50");
  // [B-17/R51] min party size — same bound as the API, plus the cross-invariant
  const minGuests = Number(f.minGuests);
  if (!Number.isInteger(minGuests) || minGuests < 1 || minGuests > 50)
    e[1].push("Min guests must be between 1 and 50");
  if (Number.isInteger(guests) && Number.isInteger(minGuests) && minGuests > guests)
    e[1].push("Minimum guests cannot exceed the maximum");

  if (f.description.trim().length < 60) e[2].push("Description needs at least 60 characters");
  if (f.description.trim().length > 4000) e[2].push("Description must be 4000 characters or fewer");

  if (f.images.length < 1) e[3].push("Add at least one photo");
  if (f.images.length > 8) e[3].push("Keep it to 8 photos or fewer");

  if (f.slots.length < 1) e[4].push("Add at least one scheduled date");

  return e;
}

function CreateWizard({
  open,
  defaultCity,
  hostId,
  onClose,
}: {
  open: boolean;
  defaultCity: string;
  hostId: string;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  // first-open errors stay muted helper text until the step is interacted with
  const [touched, setTouched] = useState<Record<number, boolean>>({});
  const [form, setForm] = useState<WizardForm>(() => blankForm(defaultCity));
  const [submitting, setSubmitting] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [customUrls, setCustomUrls] = useState<string[]>([]);
  const [customUrl, setCustomUrl] = useState("");
  // [R25] first-party photo upload — the wizard no longer limits hosts to
  // preset stock images and pasted URLs
  const [uploading, setUploading] = useState(false);
  const [slotDate, setSlotDate] = useState("");
  const [slotSpots, setSlotSpots] = useState("");

  // [W3-rest/R52] R48-c focus-restore for the wizard and its submitted
  // celebration dialog below: the opener is whichever Create/New-listing
  // button called openWizard — still mounted behind the dialog. The iso
  // layout effect captures activeElement before Radix's passive mount-focus
  // steals it; the initialCreate deep-link opens with focus on <body>, the
  // capture is null and the restore no-ops (accepted R48 W2 class).
  const openerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!open) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  // [B-11/R52] draft persistence: hydrate the host's saved draft once per
  // open (layout effect — the restored step lands before paint; localStorage
  // is only touched client-side inside effects, never during render). A
  // blank draft (open, type nothing, close) is not restored — the fresh
  // blank form with today's default city is equivalent.
  const [draftReady, setDraftReady] = useState(false);
  // [N3/R53] the notice carries which quiet message shows: "restored" (a
  // real draft hydrated) or "fresh" (Start-fresh cleared it) — both fade in 6s
  const [draftNotice, setDraftNotice] = useState<"restored" | "fresh" | null>(null);
  // [R56/R55-N1] the hydrated baseline for skip-write-on-match: a ref (not
  // state) because only the write paths consume it, and the unmount flush
  // must read the last captured value without a closure dep.
  const hydratedSnapshotRef = useRef<WizardDraftSnapshot | null>(null);
  useIsoLayoutEffect(() => {
    if (!open) return;
    const draft = hostId ? readWizardDraft(hostId) : null;
    // [R56/R55-N1] re-armed per open — only a fresh hydration captures a
    // baseline; no restored draft means null and no write is ever skipped
    hydratedSnapshotRef.current = null;
    if (draft && draftHasUserContent(draft.form, defaultCity)) {
      setForm(draft.form);
      setStep(draft.step);
      setDraftNotice("restored");
      // [R56/R55-N1] captured here (the same place draftReady arms) — the
      // exact hydrated (step, form) the skip predicate compares against
      hydratedSnapshotRef.current = { step: draft.step, form: draft.form };
    }
    setDraftReady(true);
  }, [open, hostId]);

  // [R52-N1/R55] flush-on-unmount plumbing: pendingDraftRef holds the latest
  // to-be-written payload (the debounce effect below keeps it current); the
  // gate refs mirror the latest committed values the flush must respect.
  const pendingDraftRef = useRef<{ hostId: string; step: number; form: WizardForm } | null>(null);
  const draftReadyRef = useRef(false);
  const hostIdRef = useRef(hostId);
  const createdIdRef = useRef<string | null>(null);
  const draftClearedRef = useRef(false);
  // [R57/R56-N1] the flush's blank rule needs defaultCity, but the
  // empty-deps cleanup must not capture a stale prop — mirror it like the
  // rest.
  const defaultCityRef = useRef(defaultCity);

  // [B-11/R52] debounced 300ms draft write — no localStorage thrash per
  // keystroke. The wizard stays mounted while closed, so the last pending
  // write after a mid-draft close still lands; publish stops further writes.
  // [R52-N1/R55] the effect also mirrors its payload into pendingDraftRef:
  // set when the write is scheduled, nulled once it lands or when the gates
  // fail — the unmount flush below rescues exactly the in-window state.
  // [R56/R55-N1] an untouched reopened draft never reaches the write at all:
  // the skip-on-match branch below returns before a timer is scheduled, so
  // the stored draft's ts is not refreshed and its TTL is not re-armed.
  useEffect(() => {
    if (!draftReady || !hostId || createdId || !numericFormFieldsOk(form)) {
      // [W2/R55] gates failed — nothing to flush. A degenerate numeric
      // pause ("1.5" typed into durationMins etc.) also parks here: the
      // timer is left unscheduled and pending nulled, so localStorage
      // keeps the last VALID draft instead of writing one the restore
      // would reject wholesale.
      pendingDraftRef.current = null; // [R52-N1/R55] gates failed — nothing to flush
      return;
    }
    // [R56/R55-N1] skip-write-on-match — an untouched reopened draft is not
    // rewritten (no ts refresh / TTL re-arm); the first real edit breaks the
    // match. The untouched draft's TTL clock keeps running from its original
    // write — intended semantics: it was restored and never edited.
    // [W1/R56 reviewer] the baseline is the hydrated snapshot, not the
    // last-written storage: an edit that lands a write and is then fully
    // retyped back to the restored content also suppresses the final write,
    // leaving storage at the intermediate edit — accepted (convenience
    // feature, no fresh-content loss; a storage-based baseline would need
    // per-write JSON round-trips for a cosmetic ts/parity difference).
    if (draftMatchesHydratedSnapshot(hydratedSnapshotRef.current, step, form)) {
      pendingDraftRef.current = null; // [R56/R55-N1] untouched — nothing pending either
      return;
    }
    // [R57/R56-N1] a fully-blank form never writes — opening without typing
    // no longer creates a blank key (which never restores, and whose ts only
    // ever advanced because every blank open rewrote it); a manual blank-out
    // of a contentful draft keeps the last contentful draft in storage
    // instead of destroying it (the safer class). [N2/R57 reviewer] a blank
    // key was never TTL-immune in principle — readWizardDraft prunes any
    // stored draft lazily on open after 30 days; the no-write fix removes the
    // churn class outright.
    if (!draftHasUserContent(form, defaultCity)) {
      pendingDraftRef.current = null; // [R57/R56-N1] blank — nothing pending
      return;
    }
    pendingDraftRef.current = { hostId, step, form };
    // [R52-N1/R55] new content typed after a Start-fresh clear re-arms the
    // flush (the same W1/R52 content test the restore notice uses; continuous
    // typing keeps resetting the timer, so a landed-write reset alone would
    // strand fresh work at unmount). A blank post-clear form stays
    // suppressed: the flush must not re-create the key the user just asked
    // to remove. [N1+N3/R57 reviewer] the guard is tautological after the
    // blank skip above (form is proven contentful here) but kept as an
    // in-place re-statement of the rule.
    draftClearedRef.current = false;
    const t = window.setTimeout(() => {
      writeWizardDraft(hostId, { v: WIZARD_DRAFT_VERSION, step, form });
      pendingDraftRef.current = null; // [R52-N1/R55] written — nothing pending
      draftClearedRef.current = false; // [R52-N1/R55] a landed write re-establishes the key after a clear
    }, 300);
    return () => window.clearTimeout(t);
  }, [draftReady, hostId, createdId, step, form, defaultCity]);

  // [R52-N1/R55] latest-value mirrors for the unmount flush — a no-deps
  // effect after every commit beats closure deps for a cleanup that must
  // see the last committed state (draftReady / hostId / createdId /
  // defaultCity — R57)
  useEffect(() => {
    draftReadyRef.current = draftReady;
    hostIdRef.current = hostId;
    createdIdRef.current = createdId;
    defaultCityRef.current = defaultCity;
  });

  // [R52-N1/R55] flush-on-unmount: a full HostDashboard unmount (route
  // change, sign-out — also the wizardKey remount on re-open) inside the
  // 300ms window killed the pending timer and lost the last keystrokes.
  // The debounce effect's cleanup runs on EVERY dep change (per keystroke)
  // and may only clear the timer — writing there would thrash localStorage
  // per key — so the flush lives here: an empty-deps effect whose cleanup
  // runs exactly once at TRUE unmount, writing the still-unwritten payload
  // synchronously. [W1/R55 reviewer] it is a LAYOUT effect: a deleted
  // fiber's layout destroy runs in the mutation phase, BEFORE the new
  // wizard instance's restore layout effect reads localStorage on the
  // wizardKey remount path — a passive cleanup would be deferred past
  // that read (React 19 flushPassiveEffects) and the reopen would restore
  // stale state. Gates read from the refs above (never a stale closure):
  // draftReady, hostId, and no write after publish or Start-fresh — both
  // clear the key and set draftClearedRef, so the flush cannot resurrect
  // discarded state (content typed after a clear re-arms it — see the
  // debounce effect); pending is null after a landed write, so a published
  // or long-idle wizard flushes nothing (no double-write). Normal typing
  // still only ever hits the debounced path. [R56/R55-N1] an untouched
  // reopened draft flushes nothing here either — the shared skip predicate
  // below (skip-write-on-match, one source of truth with the debounce).
  // [R57/R56-N1] a fully-blank pending payload is not written either —
  // the blank rule below is the same one the debounced write applies.
  useIsoLayoutEffect(() => {
    return () => {
      const pending = pendingDraftRef.current;
      if (
        !pending ||
        !draftReadyRef.current ||
        !hostIdRef.current ||
        createdIdRef.current ||
        draftClearedRef.current
      )
        return; // nothing pending, or the draft was published/cleared
      // [R56/R55-N1] same rule as the debounced write (the one shared
      // predicate): if the payload still matches the hydrated snapshot the
      // draft was untouched and is NOT written at unmount either. The
      // debounce's skip branch normally already nulled pending — this
      // guards any payload that still reached the mirror.
      if (draftMatchesHydratedSnapshot(hydratedSnapshotRef.current, pending.step, pending.form)) {
        pendingDraftRef.current = null; // [R56/R55-N1] untouched — not written
        return;
      }
      // [R57/R56-N1] the same blank rule as the debounced write: a pending
      // payload with no user content (against defaultCityRef — this cleanup
      // closure must not capture a stale prop) writes nothing. The debounce's
      // blank branch normally already nulled pending — this guards any
      // payload that still reached the mirror.
      if (!draftHasUserContent(pending.form, defaultCityRef.current)) {
        pendingDraftRef.current = null; // [R57/R56-N1] blank — not written
        return;
      }
      writeWizardDraft(pending.hostId, {
        v: WIZARD_DRAFT_VERSION,
        step: pending.step,
        form: pending.form,
      });
      pendingDraftRef.current = null; // [R52-N1/R55] written — nothing pending
    };
  }, []);

  // [B-11/R52] a successful publish clears the draft — the celebration
  // dialog owns the close from here. [R52-N1/R55] also marks it cleared so
  // the unmount flush never re-creates the key the publish just removed.
  useEffect(() => {
    if (createdId && hostId) {
      clearWizardDraft(hostId);
      draftClearedRef.current = true;
    }
  }, [createdId, hostId]);

  // [B-11/R52] the quiet "Draft restored" notice fades itself out after 6s
  // (R45 "show less" — no drama, no manual dismissal to wire). [N3/R53] the
  // "Started fresh" flip reuses the same fade.
  useEffect(() => {
    if (!draftNotice) return;
    const t = window.setTimeout(() => setDraftNotice(null), 6000);
    return () => window.clearTimeout(t);
  }, [draftNotice]);

  // [N3/R53] quiet "Start fresh" (rendered beside the restored notice):
  // clears the saved draft, resets the form to blankForm + step 0 — the
  // dialog stays open. Focus parks on the persistent status line because the
  // clicked button unmounts on the notice flip (a drop to <body> would strand
  // keyboard users); Tab moves on into the form from there.
  const draftNoticeRef = useRef<HTMLParagraphElement | null>(null);
  const startFresh = () => {
    if (hostId) clearWizardDraft(hostId);
    // [R52-N1/R55] Start fresh counts as a clear too: the unmount flush
    // must not re-write the discarded state (the debounce effect still
    // schedules its regular blank-form write on the reset — existing
    // behavior, unchanged). A later landed write, or new content typed
    // after the clear (draftHasUserContent in the debounce effect), flips
    // the flag back off so fresh work still flushes.
    draftClearedRef.current = true;
    setForm(blankForm(defaultCity));
    setStep(0);
    setDraftNotice("fresh");
    draftNoticeRef.current?.focus();
  };

  const set = useCallback(
    (p: Partial<WizardForm>) => {
      setForm((f) => ({ ...f, ...p }));
      setTouched((t) => (t[step] ? t : { ...t, [step]: true }));
    },
    [step]
  );
  const errors = useMemo(() => validateAll(form), [form]);
  const stepOk = errors[step].length === 0;
  const allOk = errors.every((arr) => arr.length === 0);
  const minLocal = useMemo(() => nowLocalValue(), []);

  const toggleTag = (t: string) => {
    if (form.tags.includes(t)) {
      set({ tags: form.tags.filter((x) => x !== t) });
      return;
    }
    if (form.tags.length >= 8) {
      toast.error("Up to 8 tags: remove one first");
      return;
    }
    set({ tags: [...form.tags, t] });
  };

  // [R61/⑧-stock-picker] toggleImage was the stock-picker pool's selection
  // handler and died with the picker — the lineup's move/remove controls own
  // the same in/out semantics now (removeImage below + moveImage).

  const moveImage = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= form.images.length) return;
    const next = [...form.images];
    [next[idx], next[target]] = [next[target], next[idx]];
    set({ images: next });
  };

  const addCustomUrl = () => {
    const url = customUrl.trim();
    // [R62-B] same dual contract as the API schemas and the edit dialog's
    // validator: a pasted VYBE upload link (e.g. copied from another listing)
    // is as valid as an external https URL
    if (!isValidImageUrl(url)) {
      toast.error("Enter a valid https image URL or a VYBE upload link");
      return;
    }
    // [R61/⑧-stock-picker] dup check without the picker pool: session-added
    // URLs (customUrls — still the R55 session pool) plus the lineup itself,
    // so re-pasting a URL that is already selected (incl. a restored-draft
    // photo still in the lineup) gets the honest "already in the gallery"
    // toast instead of a silent no-op. Re-adding a REMOVED restored photo
    // still works — it is in neither list, joins customUrls + the lineup, and
    // the R55 hint self-clears (same semantics as with the stock pool).
    if (customUrls.includes(url) || form.images.includes(url)) {
      toast.error("That image is already in the gallery");
      setCustomUrl("");
      return;
    }
    setCustomUrls((c) => [...c, url]);
    setCustomUrl("");
    if (form.images.length < 8 && !form.images.includes(url)) {
      set({ images: [...form.images, url] });
    }
  };

  // [R25] upload a device photo to /api/uploads and add it to the pool + the
  // selected lineup in one go — the same flow addCustomUrl uses for pasted
  // URLs, so ordering/reordering keeps working unchanged
  const uploadPhoto = useCallback(
    async (file: File) => {
      if (form.images.length >= 8) {
        toast.error("Up to 8 photos: remove one first");
        return;
      }
      if (!/^image\//.test(file.type)) {
        toast.error("Choose an image file (JPEG, PNG, WebP or GIF)");
        return;
      }
      if (file.size > 5_000_000) {
        toast.error("Images must be 5 MB or smaller");
        return;
      }
      setUploading(true);
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/uploads", { method: "POST", body: fd, credentials: "same-origin" });
        const json = (await res.json()) as { ok: boolean; data?: { url: string }; error?: string };
        if (!res.ok || !json.ok || !json.data) {
          // expired session surfaces the auth gate — same contract as lib/api
          if (res.status === 401) useVybe.getState().handleUnauthorized();
          throw new Error(json.error ?? "Upload failed — try again");
        }
        const url = json.data.url;
        setCustomUrls((c) => (c.includes(url) ? c : [...c, url]));
        set({ images: [...form.images, url] });
        toast.success("Photo uploaded — added to your gallery");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Upload failed — try again");
      } finally {
        setUploading(false);
      }
    },
    [form.images, set]
  );

  const addSlot = () => {
    if (!slotDate) {
      toast.error("Pick a date and time first");
      return;
    }
    const start = new Date(slotDate);
    if (start.getTime() <= Date.now()) {
      toast.error("Pick a future date and time");
      return;
    }
    const n = Math.floor(Number(slotSpots || form.maxGuests || 8));
    if (!Number.isInteger(n) || n < 1 || n > 50) {
      toast.error("Spots must be between 1 and 50");
      return;
    }
    const iso = start.toISOString();
    if (form.slots.some((s) => s.startAt === iso)) {
      toast.error("That date is already scheduled");
      return;
    }
    if (form.slots.length >= 60) {
      toast.error("Schedule is full: 60 dates max per listing");
      return;
    }
    set({
      slots: [...form.slots, { startAt: iso, spotsTotal: n }].sort((a, b) =>
        a.startAt.localeCompare(b.startAt)
      ),
    });
    setSlotDate("");
    toast.success("Date added to the schedule");
  };

  const removeSlot = (iso: string) => {
    set({ slots: form.slots.filter((s) => s.startAt !== iso) });
  };

  const quickFill = (kind: "weekend" | "daily") => {
    const room = Math.max(0, 60 - form.slots.length);
    if (room === 0) {
      toast.error("Schedule is full: 60 dates max per listing");
      return;
    }
    const spots = Math.max(1, Math.floor(Number(form.maxGuests) || 8));
    const incoming = kind === "weekend" ? nextWeekendSlots(spots) : nextDailySlots(spots);
    const existing = new Set(form.slots.map((s) => s.startAt));
    const fresh = incoming
      .filter((s) => !existing.has(s.startAt) && new Date(s.startAt).getTime() > Date.now())
      .slice(0, room);
    if (fresh.length === 0) {
      toast.error("Those dates are already on the schedule");
      return;
    }
    set({
      slots: [...form.slots, ...fresh].sort((a, b) => a.startAt.localeCompare(b.startAt)),
    });
  };

  const submit = async () => {
    const failing = errors.findIndex((arr) => arr.length > 0);
    if (failing >= 0) {
      setStep(failing);
      toast.error(errors[failing][0]);
      return;
    }
    const cityMeta = CITY_COORDS[form.city];
    if (!cityMeta) {
      toast.error("Pick a city first");
      setStep(0);
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        title: form.title.trim(),
        tagline: form.tagline.trim(),
        description: form.description.trim(),
        category: form.category,
        tags: form.tags,
        city: form.city,
        country: cityMeta.country,
        lat: cityMeta.lat,
        lng: cityMeta.lng,
        ...(form.meetingPoint.trim() ? { meetingPoint: form.meetingPoint.trim() } : {}),
        price: Math.round(Number(form.price) * 100) / 100,
        durationMins: Number(form.durationMins),
        maxGuests: Number(form.maxGuests),
        minGuests: Number(form.minGuests),
        images: form.images,
        highlights: form.highlights,
        included: form.included,
        toBring: form.toBring,
        slots: [...form.slots].sort((a, b) => a.startAt.localeCompare(b.startAt)),
      };
      const res = await post<{ id: string; status: string }>("/api/experiences", payload);
      setCreatedId(res.id);
      toast.success("Submitted for review, usually approved within 24 hours");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create the experience");
    } finally {
      setSubmitting(false);
    }
  };

  if (createdId) {
    return (
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent
          className="rounded-3xl sm:max-w-lg"
          showCloseButton={false}
          // [W3-rest/R52] R48-c pattern: the submitted dialog shares the
          // wizard's open state — return focus to the captured opener (the
          // Create/New-listing button), still mounted behind the dialog
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = openerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <DialogTitle className="sr-only">Experience submitted</DialogTitle>
          <Celebration title={form.title} onDone={onClose} />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !submitting && onClose()}>
      <DialogContent
        className="top-[4dvh] flex h-[92dvh] max-h-[92dvh] translate-y-0 flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-3xl"
        // [W3-rest/R52] R48-c pattern: replace Radix's no-trigger no-op (focus
        // lands on <body>) with the captured opener; composeEventHandlers skips
        // Radix's own handler once we preventDefault
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const opener = openerRef.current;
          if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
        }}
      >
        {/* header + stepper */}
        <div className="shrink-0 border-b border-border px-5 pb-4 pt-5 sm:px-6">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-bold">Create a new experience</DialogTitle>
            <DialogDescription>
              Step {step + 1} of {STEP_LABELS.length} · {STEP_LABELS[step]}: listings go live after a quick review
            </DialogDescription>
          </DialogHeader>
          {/* [R61/⑦] the ONE shared tokenized Stepper (the same component the
              checkout renders): flame marks the current step, volt completed
              pills carry a Check, upcoming sits muted — states read without
              color alone. Completed pills stay clickable BACKWARD exactly like
              the old indicator's circles (current/upcoming display-only;
              disabled while submitting — only the INDICATOR markup changed,
              the `step` state/guards are untouched). Labels collapse below sm
              so the 6-step row keeps the verified numbers-only 375px fit; the
              header's "Step N of N" + the per-step aria grammar carry the
              count on every viewport. */}
          <Stepper
            steps={STEP_LABELS}
            currentStep={step}
            onStepSelect={setStep}
            disabled={submitting}
            hideLabelsBelowSm
            className="mt-4"
          />
          {/* [B-11/R52] quiet draft-restore notice — role="status" so SRs hear
              it once; auto-fades via the timeout effect above. [N3/R53] the
              restored state carries the quiet "Start fresh" affordance; the
              fresh flip reuses the same 6s fade (R45 "show less"). */}
          {draftNotice && (
            <p
              ref={draftNoticeRef}
              tabIndex={-1}
              role="status"
              className="mt-2 rounded text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {draftNotice === "restored" ? (
                <>
                  Draft restored<span className="sr-only"> — your unfinished experience was kept where you left off</span>
                  <span aria-hidden="true"> · </span>
                  <button
                    type="button"
                    // [N3/R53] real button: keyboard reach + the house
                    // focus-visible ring; quiet text-link styling per R45
                    onClick={startFresh}
                    className="rounded font-semibold underline underline-offset-2 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Start fresh
                  </button>
                </>
              ) : (
                <>
                  Started fresh<span className="sr-only"> — the saved draft was cleared and the form reset</span>
                </>
              )}
            </p>
          )}
        </div>

        {/* step body */}
        <div className="min-h-0 flex-1 overflow-y-auto vybe-scroll px-5 py-5 sm:px-6">
          {step === 0 && <StepBasics form={form} set={set} touched={!!touched[0]} />}
          {/* [R61/⑧-pricing-step-2] Pricing (price + party size + duration) is
              step 2 — moved in from the old Story (guests/duration) and
              Schedule (price) steps */}
          {step === 1 && <StepPricing form={form} set={set} />}
          {step === 2 && <StepStory form={form} set={set} toggleTag={toggleTag} />}
          {step === 3 && (
            <StepPhotos
              form={form}
              touched={!!touched[3]}
              sessionUrls={customUrls}
              customUrl={customUrl}
              setCustomUrl={setCustomUrl}
              addCustomUrl={addCustomUrl}
              uploading={uploading}
              onUpload={uploadPhoto}
              moveImage={moveImage}
              removeImage={(url) => set({ images: form.images.filter((x) => x !== url) })}
            />
          )}
          {step === 4 && (
            <StepSchedule
              form={form}
              slotDate={slotDate}
              setSlotDate={setSlotDate}
              slotSpots={slotSpots}
              setSlotSpots={setSlotSpots}
              addSlot={addSlot}
              removeSlot={removeSlot}
              quickFill={quickFill}
              minLocal={minLocal}
            />
          )}
          {step === 5 && <StepReview form={form} />}
        </div>

        {/* footer */}
        <div className="shrink-0 border-t border-border px-5 py-4 sm:px-6">
          {/* [R61/⑧-mobile-hint] the step-validation hint is the wizard's
              SINGLE error surface (field-level errors own their inputs). The
              audit caught it `hidden … sm:block` — mobile users saw a disabled
              Next with no reason. Repositioned ABOVE the button row so the
              same one node renders on every viewport (no desktop+mobile DOM
              duplicate): full-width and un-truncated on mobile so the reason
              is always readable, capped at the old 15rem + truncate + right
              aligned on ≥sm so it keeps anchoring the primary action. */}
          {errors[step][0] && (
            <p className="mb-2 text-xs font-medium text-muted-foreground sm:mb-0 sm:ml-auto sm:max-w-[15rem] sm:truncate sm:text-right">
              {errors[step][0]}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <Button
              variant="ghost"
              className="rounded-full"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={step === 0 || submitting}
            >
              <ChevronLeft size={16} /> Back
            </Button>
            {step < STEP_LABELS.length - 1 ? (
              <Button
                variant="flame"
                className="rounded-full"
                disabled={!stepOk || submitting}
                onClick={() => setStep((s) => s + 1)}
              >
                Next <ChevronRight size={16} />
              </Button>
            ) : (
              <Button
                variant="flame"
                className="rounded-full"
                disabled={!allOk || submitting}
                onClick={() => void submit()}
              >
                {submitting ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <PartyPopper size={16} />
                )}
                {submitting ? "Submitting…" : "Submit for review"}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------- wizard celebration ----------

function Celebration({ title, onDone }: { title: string; onDone: () => void }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        x: ((i % 9) - 4) * 46 + (i % 3) * 12,
        delay: (i % 6) * 0.09,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        size: 6 + (i % 3) * 3,
      })),
    []
  );
  return (
    <div className="relative py-6 text-center">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-48 overflow-hidden">
        {pieces.map((p, i) => (
          <motion.span
            key={i}
            className="absolute left-1/2 top-1/2 rounded-sm"
            style={{ background: p.color, width: p.size, height: p.size }}
            initial={{ x: 0, y: 20, opacity: 1, rotate: 0 }}
            animate={{ x: p.x, y: -170, opacity: 0, rotate: 220 }}
            transition={{ duration: 1.7, delay: p.delay, ease: "easeOut" }}
          />
        ))}
      </div>
      <motion.div
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 18 }}
        className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-success"
      >
        <Check size={30} className="text-white" strokeWidth={3} />
      </motion.div>
      <h2 className="mt-5 font-display text-2xl font-bold">You are almost live!</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
        &ldquo;{title}&rdquo; is submitted for review, usually approved within 24 hours. We will
        notify you the moment it goes live.
      </p>
      <Button
        variant="flame"
        className="mt-6 w-full rounded-full"
        onClick={onDone}
      >
        Back to my listings
      </Button>
    </div>
  );
}

// ---------- wizard steps ----------

function Field({
  label,
  htmlFor,
  error,
  counter,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  error?: string | null;
  counter?: string;
  hint?: string;
  children: ReactNode;
}) {
  const errorId = htmlFor ? `${htmlFor}-error` : undefined;
  // thread aria-invalid + aria-describedby onto the input so SR users hear which
  // field failed and why (G1-10). The single child carries the matching id.
  const control =
    error && errorId && isValidElement<{ id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string }>(children)
      ? cloneElement(children, { "aria-invalid": true, "aria-describedby": errorId })
      : children;
  return (
    <div>
      <div className="flex items-center justify-between">
        <Label htmlFor={htmlFor}>{label}</Label>
        {counter && (
          <span className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}>
            {counter}
          </span>
        )}
      </div>
      <div className="mt-1.5">{control}</div>
      {error ? (
        <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-destructive-strong">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function StepBasics({
  form,
  set,
  touched,
}: {
  form: WizardForm;
  set: (p: Partial<WizardForm>) => void;
  touched: boolean;
}) {
  return (
    <div className="space-y-5">
      <Field
        label="Title"
        htmlFor="wz-title"
        counter={`${form.title.trim().length}/80`}
        hint="8 to 80 characters, name it like a friend would describe it"
        error={
          form.title.trim().length > 0 && form.title.trim().length < 8
            ? "Needs at least 8 characters"
            : null
        }
      >
        <Input
          id="wz-title"
          value={form.title}
          maxLength={80}
          onChange={(e) => set({ title: e.target.value })}
          placeholder="Sunset tapas crawl through Lisbon's old town"
          className="min-h-11 rounded-xl"
        />
      </Field>

      <Field
        label="Tagline"
        htmlFor="wz-tagline"
        counter={`${form.tagline.trim().length}/140`}
        hint="10 to 140 characters, the one-liner on your card"
        error={
          form.tagline.trim().length > 0 && form.tagline.trim().length < 10
            ? "Needs at least 10 characters"
            : null
        }
      >
        <Input
          id="wz-tagline"
          value={form.tagline}
          maxLength={140}
          onChange={(e) => set({ tagline: e.target.value })}
          placeholder="Five stops, five views, zero tourist traps"
          className="min-h-11 rounded-xl"
        />
      </Field>

      <div>
        <Label>Category</Label>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {CATEGORIES.map((c) => {
            const active = form.category === c.key;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => set({ category: c.key })}
                className={cn(
                  "rounded-2xl border p-3 text-start transition-all hover:bg-accent/50",
                  active ? "border-transparent bg-accent/60" : "border-border"
                )}
                // [R61/⑧-edit-parity] category accent via the token helper
                // (dark-mode aware) instead of the raw hex from CATEGORIES —
                // the same swap the Edit dialog's new picker below uses
                style={active ? { outline: `2px solid ${categoryColorVar(c.key)}` } : undefined}
                aria-pressed={active}
              >
                <CategoryIcon categoryKey={c.key} size={20} />
                <p className="mt-1.5 text-xs font-bold leading-tight">{c.label}</p>
              </button>
            );
          })}
        </div>
        {!form.category && (
          <p className={cn("mt-2 text-xs", touched ? "text-destructive" : "text-muted-foreground")}>Pick a category to continue</p>
        )}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <Label>City</Label>
          <Select value={form.city} onValueChange={(v) => set({ city: v })}>
            <SelectTrigger className="mt-1.5 w-full min-h-11 rounded-xl">
              <SelectValue placeholder="Where does it happen?" />
            </SelectTrigger>
            <SelectContent>
              {CITIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!form.city && <p className={cn("mt-2 text-xs", touched ? "text-destructive" : "text-muted-foreground")}>Pick a city to continue</p>}
        </div>
        <Field
          label="Meeting point (optional)"
          htmlFor="wz-meeting"
          counter={`${form.meetingPoint.trim().length}/200`}
          hint="Where should guests meet you?"
        >
          <Input
            id="wz-meeting"
            value={form.meetingPoint}
            maxLength={200}
            onChange={(e) => set({ meetingPoint: e.target.value })}
            placeholder="e.g. Time Out Market front entrance"
            className="min-h-11 rounded-xl"
          />
        </Field>
      </div>
    </div>
  );
}

function StepStory({
  form,
  set,
  toggleTag,
}: {
  form: WizardForm;
  set: (p: Partial<WizardForm>) => void;
  toggleTag: (t: string) => void;
}) {
  const descLen = form.description.trim().length;
  return (
    <div className="space-y-5">
      <Field
        label="Description"
        htmlFor="wz-desc"
        counter={`${descLen}/4000`}
        hint="At least 60 characters: what guests will do, see and feel"
        error={descLen > 0 && descLen < 60 ? "Needs at least 60 characters" : null}
      >
        <Textarea
          id="wz-desc"
          rows={6}
          value={form.description}
          onChange={(e) => set({ description: e.target.value })}
          placeholder="Paint the picture: the meeting moment, the route, the food, the people, why it ends too soon…"
          className="rounded-xl"
        />
      </Field>

      <TagListInput
        label="Highlights"
        values={form.highlights}
        onChange={(v) => set({ highlights: v })}
        max={6}
        placeholder="e.g. Hidden rooftop bar at golden hour"
        hint="Up to 6: the moments guests will brag about"
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <TagListInput
          label="What is included"
          values={form.included}
          onChange={(v) => set({ included: v })}
          max={8}
          placeholder="e.g. Drinks, bike rental"
          hint="Up to 8 items"
        />
        <TagListInput
          label="What to bring"
          values={form.toBring}
          onChange={(v) => set({ toBring: v })}
          max={8}
          placeholder="e.g. Comfortable shoes, sunscreen"
          hint="Up to 8 items"
        />
      </div>

      <div>
        <div className="flex items-center justify-between">
          <Label>Vibes & tags</Label>
          <span className="text-xs text-muted-foreground">{form.tags.length}/8 selected</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {TAG_OPTIONS.map((t) => {
            const active = form.tags.includes(t);
            const full = !active && form.tags.length >= 8;
            return (
              <button
                key={t}
                type="button"
                onClick={() => toggleTag(t)}
                disabled={full}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                  active
                    ? "border-transparent bg-flame-gradient text-white"
                    : "border-border text-muted-foreground hover:bg-accent/60",
                  full && "opacity-40"
                )}
                aria-pressed={active}
              >
                {active && <Check size={12} />}
                {t}
              </button>
            );
          })}
        </div>
      </div>
      {/* [R61/⑧-pricing-step-2] max/min guests + duration moved to
          StepPricing (step 2) — the commercial shape lives together now */}
    </div>
  );
}

// [R61/⑧-pricing-step-2] step 2 — the commercial shape of the experience:
// price (moved from the old Schedule step) + party size + duration (moved
// from the old Story step). Markup moved verbatim; only the duration quick
// chips gained aria-pressed (the selectable-unit grammar).
function StepPricing({
  form,
  set,
}: {
  form: WizardForm;
  set: (p: Partial<WizardForm>) => void;
}) {
  const price = Number(form.price);
  const keep = Number.isFinite(price) && price > 0 ? Math.round(price * HOST_SHARE_RATE * 100) / 100 : 0;
  return (
    <div className="space-y-5">
      <Field
        label="Price per person (USD)"
        htmlFor="wz-price"
        hint={
          keep > 0
            ? // [R25] live SAR preview so hosts never have to mentally convert
              `Guests see ${formatPrice(price)} per person · you keep ${formatUsd(keep)} per booking (the VYBE service fee is ${SERVICE_FEE_PCT}%)`
            : "Guests pay this per person, per date — entered in USD"
        }
        error={form.price !== "" && (!Number.isFinite(price) || price < 1) ? "Price must be at least $1" : null}
      >
        <div className="relative">
          <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted-foreground">
            $
          </span>
          <Input
            id="wz-price"
            type="number"
            min={1}
            max={10000}
            step={0.01}
            value={form.price}
            onChange={(e) => set({ price: e.target.value })}
            className="min-h-11 rounded-xl ps-7"
            placeholder="45"
          />
        </div>
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label="Max guests"
          htmlFor="wz-guests"
          hint="1 to 50 guests per date"
          error={
            form.maxGuests !== "" &&
            (!Number.isInteger(Number(form.maxGuests)) ||
              Number(form.maxGuests) < 1 ||
              Number(form.maxGuests) > 50)
              ? "Must be a whole number between 1 and 50"
              : null
          }
        >
          <Input
            id="wz-guests"
            type="number"
            min={1}
            max={50}
            value={form.maxGuests}
            onChange={(e) => {
              const v = e.target.value;
              // [B-17/R51] keep min ≤ max while max is typed — the min Select
              // options rebuild from maxGuests, so a stale higher min would
              // orphan its own value (validateAll still guards the invariant)
              const n = Number(v);
              const patch: Partial<WizardForm> = { maxGuests: v };
              if (Number.isInteger(n) && n >= 1 && Number(form.minGuests) > n)
                patch.minGuests = String(n);
              set(patch);
            }}
            className="min-h-11 rounded-xl"
          />
        </Field>
        {/* [B-17/R51] min party size, Select-bounded by maxGuests so the UI can
            never produce an invalid pair (blank-form default 1 = old behavior) */}
        <div>
          <Label>Min guests</Label>
          <Select value={form.minGuests} onValueChange={(v) => set({ minGuests: v })}>
            <SelectTrigger className="mt-1.5 w-full min-h-11 rounded-xl">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from(
                { length: Math.min(Number.isInteger(Number(form.maxGuests)) && Number(form.maxGuests) >= 1 ? Number(form.maxGuests) : 8, 50) },
                (_, i) => String(i + 1)
              ).map((n) => (
                <SelectItem key={n} value={n}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="mt-1 text-xs text-muted-foreground">
            Bookings need at least this many guests
          </p>
        </div>
      </div>

      <div>
        <Field
          label="Duration (minutes)"
          htmlFor="wz-duration"
          hint="15 to 1440 minutes"
          error={
            form.durationMins !== "" &&
            (!Number.isInteger(Number(form.durationMins)) ||
              Number(form.durationMins) < 15 ||
              Number(form.durationMins) > 1440)
              ? "Must be between 15 and 1440 minutes"
              : null
          }
        >
          <Input
            id="wz-duration"
            type="number"
            min={15}
            max={1440}
            step={15}
            value={form.durationMins}
            onChange={(e) => set({ durationMins: e.target.value })}
            className="min-h-11 rounded-xl"
          />
        </Field>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[
            { mins: 60, label: "1h" },
            { mins: 90, label: "1.5h" },
            { mins: 120, label: "2h" },
            { mins: 180, label: "3h" },
          ].map((d) => (
            <Button
              key={d.mins}
              type="button"
              variant="outline"
              size="sm"
              className={cn(
                "rounded-full",
                Number(form.durationMins) === d.mins && "border-flame text-flame"
              )}
              aria-pressed={Number(form.durationMins) === d.mins}
              onClick={() => set({ durationMins: String(d.mins) })}
            >
              {d.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

function StepPhotos({
  form,
  touched,
  sessionUrls,
  customUrl,
  setCustomUrl,
  addCustomUrl,
  uploading,
  onUpload,
  moveImage,
  removeImage,
}: {
  form: WizardForm;
  touched: boolean;
  sessionUrls: string[];
  customUrl: string;
  setCustomUrl: (v: string) => void;
  addCustomUrl: () => void;
  uploading: boolean;
  onUpload: (file: File) => void;
  moveImage: (idx: number, dir: -1 | 1) => void;
  removeImage: (url: string) => void;
}) {
  // [R52-N4/R55 + R61/⑧-stock-picker] restored-draft images sit in
  // form.images but NOT in this session's added-photo list (customUrls —
  // persisting customUrls was rejected in R55: data-URL bloat in
  // localStorage plus a draft-shape version bump), so a removed restored
  // photo cannot be re-selected. This is the ONLY way form.images escapes
  // the session list (addCustomUrl and uploadPhoto both add to customUrls
  // AND the lineup together), so the predicate is exactly "restored draft
  // images missing from the session pool" — and it self-clears once the
  // host re-uploads or re-adds the photo (it joins customUrls). The R61
  // stock-picker removal did NOT change this machinery: the picker pool
  // (PRESET_IMAGES + customUrls) simply became customUrls alone.
  // Cheap live check: ≤8 lineup entries against a small session list.
  const restoredOnlyImages = form.images.some((url) => !sessionUrls.includes(url));
  return (
    <div className="space-y-5">
      {/* [R61/⑧-stock-picker] the hardcoded stock-photo picker grid (17 preset
          URLs presented as a "Gallery") is gone — the surface is upload +
          custom URL + the lineup. Step 3 stays a real step; nothing merged. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Label>Photos</Label>
          <p className="mt-1 text-xs text-muted-foreground">
            Add 1 to 8 of your own photos · the first one becomes your cover
          </p>
        </div>
        <span
          className={cn(
            "rounded-full px-2.5 py-1 text-xs font-bold",
            form.images.length === 0 && touched ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"
          )}
        >
          {form.images.length}/8 selected
        </span>
      </div>

      {/* [R25] upload from the device first — real hosts have real photos;
          pasted URLs remain as fallback below (the preset stock pool is the
          leg R61 removed) */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <label
          className={cn(
            "flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-primary/50 bg-accent/40 px-4 text-sm font-bold text-accent-foreground transition hover:border-primary hover:bg-accent/70",
            uploading && "pointer-events-none opacity-60"
          )}
        >
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="sr-only"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUpload(f);
              // reset so picking the SAME file again re-fires change
              e.target.value = "";
            }}
          />
          <ImagePlus size={15} aria-hidden />
          {uploading ? "Uploading…" : "Upload from device"}
        </label>
        <Input
          value={customUrl}
          onChange={(e) => setCustomUrl(e.target.value)}
          placeholder="Custom image URL (https://…)"
          className="rounded-xl sm:flex-1"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCustomUrl();
            }
          }}
        />
        <Button variant="outline" className="rounded-xl" onClick={addCustomUrl}>
          <ImagePlus size={15} /> Add URL
        </Button>
      </div>

      <div>
        <Label>Your lineup</Label>
        {form.images.length === 0 ? (
          <p className={cn("mt-2 text-xs", touched ? "text-destructive" : "text-muted-foreground")}>
            Add at least one photo to continue
          </p>
        ) : (
          <div className="mt-2 flex gap-2 overflow-x-auto pb-1 vybe-scroll">
            {form.images.map((url, i) => (
              <div
                key={url}
                className="relative aspect-card w-28 shrink-0 overflow-hidden rounded-xl border border-border"
              >
                <VybeImage src={url} alt={`Photo ${i + 1}`} sizes="120px" className="object-cover" />
                {i === 0 && (
                  <span className="absolute left-1 top-1 rounded-full bg-card/90 px-1.5 py-0.5 text-[11px] font-bold text-foreground">
                    Cover
                  </span>
                )}
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-around bg-background/85 py-0.5">
                  <button
                    type="button"
                    onClick={() => moveImage(i, -1)}
                    disabled={i === 0}
                    className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                    aria-label="Move photo left"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeImage(url)}
                    className="text-muted-foreground hover:text-destructive"
                    aria-label="Remove photo"
                  >
                    <X size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveImage(i, 1)}
                    disabled={i === form.images.length - 1}
                    className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                    aria-label="Move photo right"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {/* [R52-N4/R55] quiet one-line note beside the lineup — the
            "Draft restored" notice styling (muted, no drama). Rendered
            only while a restored draft image is actually in the lineup
            missing from the pool (see restoredOnlyImages above); never
            coexists with the empty-lineup error (a restored-only image
            implies images.length > 0). role="note": advisory context,
            not a status change worth interrupting SRs for. */}
        {restoredOnlyImages && (
          <p role="note" className="mt-2 text-xs text-muted-foreground">
            Restored draft photos will publish as normal — re-upload or re-add them to change your selection.
          </p>
        )}
      </div>
    </div>
  );
}

function StepSchedule({
  form,
  slotDate,
  setSlotDate,
  slotSpots,
  setSlotSpots,
  addSlot,
  removeSlot,
  quickFill,
  minLocal,
}: {
  form: WizardForm;
  slotDate: string;
  setSlotDate: (v: string) => void;
  slotSpots: string;
  setSlotSpots: (v: string) => void;
  addSlot: () => void;
  removeSlot: (iso: string) => void;
  quickFill: (kind: "weekend" | "daily") => void;
  minLocal: string;
}) {
  // [R61/⑧-pricing-step-2] the price Field (and its SAR/share preview) moved
  // to StepPricing — this step is the schedule alone now
  return (
    <div className="space-y-6">
      <div>
        <Label>Schedule your dates</Label>
        <p className="mt-1 text-xs text-muted-foreground">
          Add the times you can host: guests book a specific date. Up to 60 dates.
        </p>
        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
          <Input
            type="datetime-local"
            value={slotDate}
            min={minLocal}
            onChange={(e) => setSlotDate(e.target.value)}
            className="rounded-xl sm:flex-1"
            aria-label="Date and time"
          />
          <Input
            type="number"
            min={1}
            max={50}
            value={slotSpots}
            onChange={(e) => setSlotSpots(e.target.value)}
            placeholder="Spots"
            className="rounded-xl sm:w-28"
            aria-label="Spots"
          />
          <Button
            variant="flame"
            className="rounded-xl"
            onClick={addSlot}
          >
            <Plus size={15} /> Add date
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => quickFill("weekend")}>
            <CalendarPlus size={14} /> Next 4 weekends · 18:00
          </Button>
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => quickFill("daily")}>
            <CalendarPlus size={14} /> Daily, next 7 days · 19:00
          </Button>
        </div>
        {form.slots.length === 0 ? (
          <p className="mt-3 text-xs text-destructive">Add at least one scheduled date to continue</p>
        ) : (
          <div className="mt-3 max-h-48 overflow-y-auto vybe-scroll rounded-xl border border-border bg-card">
            <div className="divide-y divide-border">
              {form.slots.map((s) => (
                <div key={s.startAt} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="inline-flex items-center gap-2 truncate">
                    <CalendarDays size={13} className="shrink-0 text-muted-foreground" />
                    <span className="truncate">{fmtSlotDate(s.startAt)}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{s.spotsTotal} spots</span>
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="relative h-7 w-7 shrink-0 rounded-lg text-muted-foreground hover:text-destructive before:absolute before:-inset-1.5 before:rounded-lg before:content-['']"
                    onClick={() => removeSlot(s.startAt)}
                    aria-label={`Remove ${fmtSlotDate(s.startAt)}`}
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function StepReview({ form }: { form: WizardForm }) {
  const price = Number(form.price);
  const keep = Number.isFinite(price) && price > 0 ? Math.round(price * HOST_SHARE_RATE * 100) / 100 : 0;
  const cityMeta = CITY_COORDS[form.city];
  return (
    <div className="space-y-5">
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="relative aspect-card overflow-hidden bg-muted">
          {form.images[0] && (
            <VybeImage
              src={form.images[0]}
              alt={form.title}
              sizes="(max-width: 768px) 100vw, 600px"
              className="object-cover"
            />
          )}
          <div className="absolute left-3 top-3 rounded-full bg-card/90 px-1 py-0.5 backdrop-blur">
            <CategoryChip categoryKey={form.category} />
          </div>
        </div>
        <div className="p-5">
          <h3 className="font-display text-xl font-bold">{form.title || "Untitled experience"}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{form.tagline}</p>
          <p className="mt-2 line-clamp-3 text-sm">{form.description}</p>
          <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <MapPin size={12} /> {form.city}
              {cityMeta ? `, ${cityMeta.country}` : ""}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock size={12} /> {formatDuration(Number(form.durationMins) || 0)}
            </span>
            <span className="inline-flex items-center gap-1">
              {/* [B-17/R51] party-size range reads honestly — the min leg only
                  appears when it is above the default of 1 */}
              <Users size={12} />{" "}
              {Number(form.minGuests) > 1
                ? `${form.minGuests} to ${form.maxGuests} guests`
                : `up to ${form.maxGuests} guests`}
            </span>
            {form.meetingPoint.trim() && (
              <span className="inline-flex items-center gap-1">
                <MapPin size={12} /> meets at {form.meetingPoint.trim()}
              </span>
            )}
          </p>

          {form.highlights.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Highlights</p>
              <ul className="mt-1.5 space-y-1">
                {form.highlights.map((h, i) => (
                  <li key={`${h}-${i}`} className="flex items-start gap-2 text-sm">
                    <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-flame-gradient" />
                    {h}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(form.included.length > 0 || form.toBring.length > 0) && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {form.included.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Included</p>
                  <ul className="mt-1.5 space-y-1">
                    {form.included.map((h, i) => (
                      <li key={`${h}-${i}`} className="flex items-start gap-2 text-sm">
                        <Check size={14} className="mt-0.5 shrink-0 text-success" />
                        {h}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {form.toBring.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">To bring</p>
                  <ul className="mt-1.5 space-y-1">
                    {form.toBring.map((h, i) => (
                      <li key={`${h}-${i}`} className="flex items-start gap-2 text-sm">
                        <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground" />
                        {h}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {form.tags.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {form.tags.map((t) => (
                <span key={t} className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                  {t}
                </span>
              ))}
            </div>
          )}

          <div className="mt-4 rounded-2xl border border-border bg-background/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-display font-bold">
                {formatUsd(price)}
                <span className="text-xs font-normal text-muted-foreground"> /person</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {form.slots.length} date{form.slots.length === 1 ? "" : "s"} scheduled
                {form.slots.length > 0 && ` · next: ${fmtSlotDate(form.slots[0].startAt)}`}
              </p>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Guests see {formatPrice(price)} per person, and you keep {formatUsd(keep)} after the {SERVICE_FEE_PCT}%
              service fee.
            </p>
          </div>
        </div>
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Submitting sends your listing to review, usually approved within 24 hours. You can pause it
        anytime from the Listings tab, and edit details there too. Edits re-enter review · usually
        under 24h.
      </p>
    </div>
  );
}

// ---------- tag list input ----------

function TagListInput({
  label,
  values,
  onChange,
  max,
  placeholder,
  hint,
}: {
  label: string;
  values: string[];
  onChange: (v: string[]) => void;
  max: number;
  placeholder: string;
  hint?: string;
}) {
  const [draft, setDraft] = useState("");

  const add = () => {
    const v = draft.trim();
    if (!v) return;
    if (v.length > 120) {
      toast.error("Keep each item under 120 characters");
      return;
    }
    if (values.length >= max) {
      toast.error(`Up to ${max} items`);
      return;
    }
    if (values.some((x) => x.toLowerCase() === v.toLowerCase())) {
      setDraft("");
      return;
    }
    onChange([...values, v]);
    setDraft("");
  };

  return (
    <div>
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        <span className="text-xs text-muted-foreground">
          {values.length}/{max}
        </span>
      </div>
      <div className="mt-1.5 flex gap-2">
        <Input
          value={draft}
          maxLength={120}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder={placeholder}
          className="min-h-11 rounded-xl"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="shrink-0 rounded-xl"
          onClick={add}
          disabled={values.length >= max}
          aria-label={`Add to ${label}`}
        >
          <Plus size={15} />
        </Button>
      </div>
      {values.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {values.map((v, i) => (
            <span
              key={`${v}-${i}`}
              className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium"
            >
              {v}
              <button
                type="button"
                onClick={() => onChange(values.filter((_, j) => j !== i))}
                className="text-muted-foreground hover:text-destructive"
                aria-label={`Remove ${v}`}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      {hint && <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
