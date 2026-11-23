"use client";

import { useEffect, useState, useCallback, useRef, useLayoutEffect, useMemo } from "react";
import { toast } from "sonner";
import {
  ArrowLeft, Heart, Share2, MapPin, Clock, Users,
  CalendarDays, CheckCircle2, Backpack, Flag, Star, Zap,
  MessageCircle, Ban, TriangleAlert, Drama, LifeBuoy, Megaphone, CircleHelp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Avatar } from "../Brand";
import { RatingStars, CategoryChip, EmptyState, VybeImage, formatPrice, formatMoney, formatDuration, formatUsd, SAR_PER_USD } from "../bits";
import { ExperienceCard } from "../ExperienceCard";
import { useVybe } from "@/lib/store";
import { get, post } from "@/lib/api";
import type { ExperienceDTO, SlotDTO, ReviewDTO } from "@/lib/types";
import { recordRecentlyViewed } from "@/lib/recently-viewed";
import { SERVICE_FEE_RATE } from "@/lib/constants";
import { cn } from "@/lib/utils";
// [R61/⑤] the shared guests-stepper + slot-picker widget (unified with
// checkout's details step); partyCeiling is its capacity-clamp helper
import { BookingWidget, partyCeiling } from "../BookingWidget";

// [R61/⑥] YARL lightbox (core + counter + zoom plugins). Its default
// stylesheet is a foreign chrome (black overlay, glass buttons with drop
// shadows); the structural rules are imported here and re-tokened in
// globals.css under the `.vybe-lightbox` scope (see the "YARL lightbox chrome"
// block there — CityMapSection's leaflet.css import is the in-repo precedent
// for third-party CSS in a client component). counter.css is the counter
// plugin's own stylesheet (positioning + rtl flip — the plugin is NOT
// style-free, verified against dist/plugins/counter); the zoom plugin ships
// no CSS at all.
import Lightbox, { useLightboxState } from "yet-another-react-lightbox";
import Counter from "yet-another-react-lightbox/plugins/counter";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import type { RenderSlideProps } from "yet-another-react-lightbox";
import "yet-another-react-lightbox/styles.css";
import "yet-another-react-lightbox/plugins/counter.css";

// [W3-rest/R53] R48-c pattern alias (TripsView/HostDashboard precedent): runs
// before Radix's passive mount-focus steals activeElement, and the window
// guard keeps SSR clean (useLayoutEffect warns when server-rendered).
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// ---------- [R61/⑥] YARL lightbox wiring (module scope) ----------

// Gallery slides render the EXISTING VybeImage surface (optimizer → raw-URL
// rescue → RV-N1 broken-image tile), not YARL's default <img>. They are
// declared as a dedicated slide type rather than reusing YARL's image slides:
// a custom `render.slide` on a plain image slide leaves the zoom plugin's
// max-zoom math dead (it resolves maxZoom to 1 without intrinsic dimensions —
// verified against dist/plugins/zoom's useZoomImageRect), while a named type
// opted in via `zoom.supports` keeps zoom live. Module augmentation is the
// library's own extension pattern (video-plugin precedent in its dist).
declare module "yet-another-react-lightbox" {
  interface SlideTypes {
    "vybe-image": VybeImageSlide;
  }
  /** VYBE gallery photo (rendered by renderVybeSlide via VybeImage) */
  interface VybeImageSlide {
    type: "vybe-image";
    src: string;
    /** experience title — the photo's alt text (old lightbox grammar) */
    alt: string;
  }
}

// plugin list stays module-level: a fresh per-render array would re-run the
// plugin augmentations on every render for no benefit
const LIGHTBOX_PLUGINS = [Counter, Zoom];

// One-motion-engine grammar: the portal fade (opacity-only) carries the
// open/close transition; the translateX slide transition is disabled (0ms)
// — the old lightbox was a plain state swap, and framer-motion stays the only
// motion engine (YARL's internal opacity transition is the sanctioned
// "media surface inside brand chrome" exception). v3.33.1 offers no
// opacity-based slide transition, so per the ruling the slide animation is
// disabled rather than left as a translate. The zoom plugin's own scale
// animation keeps its library default. Reduced-motion: YARL zeroes the fade
// internally via useMotionPreference.
const LIGHTBOX_ANIMATION = { fade: 250, swipe: 0, navigation: 0 };

// finite = the old lightbox clamped at both ends (prev/next only rendered
// inside the range); YARL's equivalent is disabled navigation buttons.
// preload 1 = one neighbor slide mounts each side (2*1+1 slides), so the
// next/prev VybeImages' full-res stages start loading while the current
// photo is still being viewed.
const LIGHTBOX_CAROUSEL = { finite: true, preload: 1 };

// zoom: named slide types must be opted in via `supports`; 4x ceiling — the
// slides are fetched at ~viewport width by next/image (the slide renderer's
// sizes), so past 4x the raster just blurs.
const LIGHTBOX_ZOOM = { supports: ["vybe-image"], maxZoom: 4 } as const;

// a11y labels: the old lightbox announced "Photo gallery" (sr-only title) and
// "Previous/Next photo" steppers; the slide groups announce the position
// ("Photo N of M") that the grid openers' "View photo N of M" promise.
const LIGHTBOX_LABELS = {
  Lightbox: "Photo gallery",
  "Photo gallery": "Photo carousel",
  Previous: "Previous photo",
  Next: "Next photo",
  Close: "Close photo gallery",
  "{index} of {total}": "Photo {index} of {total}",
};

// Custom slide renderer: VybeImage inside the slide frame, honoring YARL's
// measured `rect` (the slide cell box in px — set explicitly, with the
// h-full/w-full classes as the pre-measurement fallback). VybeImage renders
// fill-based <Image> stages, so it needs the positioned rect-sized frame to
// anchor to; the zoom plugin wraps the frame in its own transformed wrapper
// (scale/pan ride the wrapper, the frame scales with it). The frame is
// transparent to hit-testing while unzoomed (see the globals.css scope) so
// YARL's backdrop-close target check fires over the whole cell.
const renderVybeSlide = ({ slide, rect }: RenderSlideProps) => {
  if (slide.type !== "vybe-image") return null;
  return (
    <div
      className="vybe-lightbox__slide relative h-full w-full"
      style={rect ? { width: rect.width, height: rect.height } : undefined}
    >
      <VybeImage src={slide.src} alt={slide.alt} sizes="calc(100vw - 48px)" className="object-contain" />
    </div>
  );
};

// The counter plugin renders aria-hidden (its own a11y story is the slide
// group labels) — but the position must be ANNOUNCED, so a polite live
// region mirrors the counter through the sanctioned render.controls slot +
// useLightboxState hook. The grid openers promise "View photo N of M".
function SlidePositionAnnouncer() {
  const { slides, currentIndex } = useLightboxState();
  return (
    <p className="sr-only" aria-live="polite">
      Photo {currentIndex + 1} of {slides.length}
    </p>
  );
}

export function ExperienceView({ id }: { id: string }) {
  // per-field selectors (Navbar convention): badge polls and unrelated writes
  // must not re-render this page; each slice is a stable reference
  const goBack = useVybe((s) => s.goBack);
  const navigate = useVybe((s) => s.navigate);
  const user = useVybe((s) => s.user);
  const favorites = useVybe((s) => s.favorites);
  const toggleFavorite = useVybe((s) => s.toggleFavorite);
  const requireAuth = useVybe((s) => s.requireAuth);
  const openBooking = useVybe((s) => s.openBooking);
  const bookingOpen = useVybe((s) => s.bookingExpId !== null);
  const [exp, setExp] = useState<ExperienceDTO | null>(null);
  const [slots, setSlots] = useState<SlotDTO[]>([]);
  // [R23-W2] availability has its own in-flight state: without it the sidebar
  // flashed a false "No upcoming dates" empty state between the page load and
  // the availability fetch resolving
  const [slotsLoading, setSlotsLoading] = useState(true);
  const [reviews, setReviews] = useState<{
    reviews: ReviewDTO[];
    breakdown: { star: number; count: number }[];
    // [R62-A/8] the envelope's exact match count — gates the reviews
    // "Load more" button (never the capped slice length)
    total: number;
    // [R62-RV-M5] the composite keyset cursor ("<createdAt>|<id>") for the
    // next older page — same-ms boundary rows page without skips
    nextBefore?: string;
  } | null>(null);
  const [similar, setSimilar] = useState<ExperienceDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [lightbox, setLightbox] = useState<number | null>(null);
  // document direction sampled at openLightbox time (YARL v3.33.1 has no rtl
  // prop — see openLightbox); ltr until an open samples it
  const [lightboxRtl, setLightboxRtl] = useState(false);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [guests, setGuests] = useState(1);
  const [showAllReviews, setShowAllReviews] = useState(false);
  // [R62-A/8] busy-state for the keyset reviews "Load more" (TripsView
  // loadOlder pattern: disable + swap label while the page is in flight)
  const [loadingMoreReviews, setLoadingMoreReviews] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("inappropriate");
  const [reportDetails, setReportDetails] = useState("");
  // critical failure (the experience itself) → branded "gone" state (F1-1)
  const [criticalError, setCriticalError] = useState<string | null>(null);
  // peripheral failures → section survives with an inline retry (F1-1)
  const [availError, setAvailError] = useState(false);
  const [revError, setRevError] = useState(false);
  const [simError, setSimError] = useState(false);

  // the experience's category lives in the loaded record: stash it in a ref so
  // loadSimilar can retry without depending on the loaded object
  const categoryRef = useRef<string | null>(null);

  // ---- peripheral loaders: independent, each with its own retry (F1-1) ----

  const loadAvailability = useCallback(async () => {
    setAvailError(false);
    setSlotsLoading(true);
    try {
      const slotsRes = await get<SlotDTO[]>(`/api/experiences/${id}/availability`);
      setSlots(slotsRes);
    } catch {
      setAvailError(true);
    } finally {
      setSlotsLoading(false);
    }
  }, [id]);

  const loadReviews = useCallback(async () => {
    setRevError(false);
    try {
      const revRes = await get<{ reviews: ReviewDTO[]; breakdown: { star: number; count: number }[]; total?: number; nextBefore?: string }>(
        `/api/experiences/${id}/reviews`
      );
      // [R62-A/8] `total` is additive on the envelope — an absent field (older
      // shape) degrades to the loaded slice length, the previous behavior
      setReviews({ ...revRes, total: revRes.total ?? revRes.reviews.length });
    } catch {
      setRevError(true);
    }
  }, [id]);

  // [R62-A/8 + RV-M5] keyset append: fetch the page older than the last loaded
  // review using the SERVER-provided composite cursor ("<createdAt>|<id>" —
  // createdAt alone skips same-ms rows at the boundary; a legacy shape without
  // nextBefore degrades to the oldest row's composite cursor built client-side)
  // and append. A failure toasts (the section-level revError retry block stays
  // for the initial load); an empty older page converges the total so the
  // button can't dead-loop (rows removed server-side since the first page).
  const loadMoreReviews = useCallback(async () => {
    if (!reviews || loadingMoreReviews) return;
    const oldest = reviews.reviews[reviews.reviews.length - 1];
    if (!oldest || reviews.reviews.length >= reviews.total) return;
    // prefer the server cursor; build the composite form from the oldest row
    // when the envelope predates it (older shape)
    const cursor = reviews.nextBefore ?? `${oldest.createdAt}|${oldest.id}`;
    setLoadingMoreReviews(true);
    try {
      const page = await get<{ reviews: ReviewDTO[]; total?: number; nextBefore?: string }>(
        `/api/experiences/${id}/reviews?before=${encodeURIComponent(cursor)}`
      );
      setReviews((prev) => {
        if (!prev) return prev;
        if (page.reviews.length === 0) return { ...prev, total: prev.reviews.length };
        const seen = new Set(prev.reviews.map((r) => r.id));
        // keyset pages never overlap by construction; the dedupe is belt-and-braces
        return {
          ...prev,
          reviews: [...prev.reviews, ...page.reviews.filter((r) => !seen.has(r.id))],
          total: page.total ?? prev.total,
          nextBefore: page.nextBefore,
        };
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load more reviews");
    } finally {
      setLoadingMoreReviews(false);
    }
  }, [id, reviews, loadingMoreReviews]);

  const loadSimilar = useCallback(async () => {
    setSimError(false);
    try {
      const category = categoryRef.current;
      if (!category) return;
      const all = await get<ExperienceDTO[]>(`/api/experiences?category=${category}&limit=8`);
      setSimilar(all.filter((e) => e.id !== id).slice(0, 4));
    } catch {
      setSimError(true);
    }
  }, [id]);

  const load = useCallback(async () => {
    setLoading(true);
    setCriticalError(null);
    setAvailError(false);
    setRevError(false);
    setSimError(false);
    try {
      const data = await get<ExperienceDTO>(`/api/experiences/${id}?track=1`);
      setExp(data);
      categoryRef.current = data.category;
      // respect the host's minimum group size (A4-6)
      setGuests((g) => Math.max(data.minGuests || 1, g));
      // peripheral fetches run in parallel and degrade independently
      // [B-19/R42] a paused listing takes no bookings: skip the availability
      // fetch for NON-privileged viewers (the route masks non-approved
      // listings, so the 404 would render as a network-failure retry block)
      // and close the in-flight slot skeleton. [R42-R W1] privileged viewers
      // (the listing's host or an admin) keep their real dates — the read
      // uses getState() so a stale closure can't misclassify the viewer after
      // a sign-in/out remount race. Reviews/similar still load for everyone:
      // the reviews GET mirrors the detail route's booking-holder carve-out,
      // and similar picks are a public APPROVED list.
      const viewer = useVybe.getState().user;
      const privileged = !!viewer && (viewer.id === data.hostId || viewer.role === "ADMIN");
      if (data.status !== "PAUSED" || privileged) {
        void loadAvailability();
      } else {
        setSlots([]);
        setSlotsLoading(false);
      }
      void loadReviews();
      void loadSimilar();
      setLoading(false);
    } catch (e) {
      // critical fetch failed → toast + branded "no longer exists" state (F1-1);
      // the page survives, the user decides to go back
      toast.error(e instanceof Error ? e.message : "Experience not found");
      setCriticalError(e instanceof Error ? e.message : "Experience not found");
      setLoading(false);
      return;
    }
  }, [id, loadAvailability, loadReviews, loadSimilar]);

  useEffect(() => { load(); }, [load]);

  // browser-tab title shows the experience once loaded (D-1)
  useEffect(() => {
    if (exp) document.title = `${exp.title} · VYBE`;
  }, [exp]);

  // [B-14/R53] recently-viewed record: fires when the detail payload arrives
  // (client-only effect, never during render). Repeat visits re-record — the
  // id dedupes and moves to the front of the Discover rail (30-day TTL, cap 12;
  // see src/lib/recently-viewed.ts).
  useEffect(() => {
    if (!exp) return;
    recordRecentlyViewed({
      id: exp.id,
      title: exp.title,
      city: exp.city,
      country: exp.country,
      price: exp.price,
      durationMins: exp.durationMins,
      image: exp.images[0] ?? null,
      rating: exp.rating,
      reviewCount: exp.reviewCount,
    });
  }, [exp]);

  // ---- [W3-rest/R53 → R61/⑥] R48-c focus-restore for the lightbox ----
  // Many openers (mobile hero, snap strip, sm+ grid, "+N more" overlay), one
  // ref — openLightbox captures activeElement at the click, before the state
  // update lets YARL's mount focus steal it. Every close path (Esc key,
  // backdrop tap, toolbar X — the carousel is finite, so there is no
  // swipe-past-the-end close path) funnels through YARL's
  // ACTION_CLOSE event into this component's controlled `close` prop after
  // the fade-out — closeLightbox restores the opener there; an unmounted
  // opener no-ops (accepted).
  const lightboxOpenerRef = useRef<HTMLElement | null>(null);
  const openLightbox = useCallback((i: number) => {
    lightboxOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // YARL v3.33.1 exposes no `rtl` prop (verified against dist/types.d.ts):
    // RTL is derived from the lightbox root's computed direction, which the
    // portal root would inherit from the document anyway. Sample the document
    // direction at open time and mirror it onto the portal root so the
    // lightbox follows the app's direction explicitly — never hardcoded
    // (RailSection's documentElement.dir read is the in-repo precedent).
    setLightboxRtl(
      typeof document !== "undefined" &&
        (document.documentElement.dir === "rtl" ||
          getComputedStyle(document.documentElement).direction === "rtl")
    );
    setLightbox(i);
  }, []);

  const closeLightbox = useCallback(() => {
    const opener = lightboxOpenerRef.current;
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    setLightbox(null);
  }, []);

  // YARL slides: one per photo, rendered by renderVybeSlide through VybeImage.
  // The alt keeps the old lightbox's grammar (experience title) — the slide
  // group's aria-label ("Photo N of M", LIGHTBOX_LABELS) carries the position.
  const lightboxSlides = useMemo(
    () =>
      exp ? exp.images.map((src) => ({ type: "vybe-image" as const, src, alt: exp.title })) : [],
    [exp]
  );

  // Report dialog: single opener (the toolbar Report button, still mounted
  // while the dialog runs). HostDashboard R52 pattern — the iso layout effect
  // captures activeElement when the flag flips on. The signed-out path (auth
  // modal first, replayed setReportOpen(true) after login) captures a
  // then-unmounting element and the restore no-ops (accepted R48 W2 class).
  const reportOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!reportOpen) return;
    reportOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [reportOpen]);

  const favorited = exp ? favorites.includes(exp.id) : false;

  // hosts browsing their own listing shouldn't see Reserve/Save (C-3)
  const isOwnListing = !!(
    exp && user &&
    (user.id === exp.hostId || (exp.host && user.id === exp.host.id))
  );

  const toggleFav = async () => {
    if (!exp) return;
    if (!requireAuth("Sign in to save this experience", () => { void toggleFav(); })) return;
    try {
      const favorited = await toggleFavorite(exp.id); // server-reconciled
      toast.success(favorited ? "Saved to wishlist" : "Removed from wishlist");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update wishlist");
    }
  };

  const messageHost = async () => {
    if (!exp) return;
    if (!requireAuth("Sign in to message the host", () => { void messageHost(); })) return;
    try {
      const { conversationId } = await post<{ conversationId: string }>("/api/conversations", {
        partnerId: exp.hostId,
        experienceId: exp.id,
        firstMessage: `Hi! I'm interested in "${exp.title}". Is ${slots[0] ? new Date(slots[0].startAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "the next date"} still available?`,
      });
      navigate({ name: "messages", id: conversationId });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not start chat");
    }
  };

  const submitReport = async () => {
    if (!exp) return;
    setReportBusy(true);
    try {
      await post("/api/reports", { targetType: "EXPERIENCE", targetId: exp.id, reason: reportReason, details: reportDetails || undefined });
      toast.success("Report submitted: our trust & safety team will review it");
      setReportOpen(false);
      setReportDetails("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not submit report");
    } finally {
      setReportBusy(false);
    }
  };

  // hoisted so the memoized ExperienceCard gets stable props (fresh inline
  // closures used to defeat memo on every parent render)
  const openSimilar = useCallback(
    (sid: string) => navigate({ name: "experience", id: sid }),
    [navigate]
  );

  const toggleSimilarFavorite = useCallback(
    async (sid: string) => {
      const saveIt = async () => {
        try {
          const fav = await toggleFavorite(sid);
          toast.success(fav ? "Saved to wishlist" : "Removed from wishlist");
        } catch {
          toast.error("Could not update wishlist");
        }
      };
      if (!requireAuth("Sign in to save experiences", () => { void saveIt(); })) return;
      await saveIt();
    },
    [requireAuth, toggleFavorite]
  );

  const selectedSlot = slots.find((s) => s.id === selectedSlotId) || null;
  // the selected slot's remaining seats bound the stepper (D-5); the ceiling
  // math lives in the shared BookingWidget helper (partyCeiling) so the stepper
  // inside the widget and this host-line share ONE implementation
  const slotGuestCap = selectedSlot ? partyCeiling(exp ? exp.maxGuests : 1, selectedSlot.spotsLeft) : exp?.maxGuests ?? 1;
  const subtotal = exp ? exp.price * guests : 0;
  // [R23-W1] rate comes from the pricing constant — a hardcoded 0.12 here would
  // silently drift from the server's cents math if the rate ever changes
  const serviceFee = Math.round(subtotal * SERVICE_FEE_RATE * 100) / 100;

  // shared Reserve flow for the aside CTA and the mobile sticky bar (F1-2)
  const reserve = () => {
    if (!exp) return;
    if (!requireAuth(
      "Sign in to book this experience",
      () => reserve(),
    )) return;
    if (!selectedSlot) {
      // [R23-W19] bring the picker into view (the sticky mobile bar sits far
      // from it), then say what's missing
      if (typeof document !== "undefined") {
        document.getElementById("slot-picker")?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          block: "center",
        });
      }
      toast.error("Pick a date & time first");
      return;
    }
    openBooking(exp.id, selectedSlotId, guests); // carry the user's exact selection into checkout
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6" role="status" aria-busy="true" aria-label="Loading experience">
        {/* R44: mirrors the sm+ gallery's new 340px height + 2xl radius (the
            old h-80/3xl skeleton shifted on swap) */}
        <div className="vybe-skeleton h-[340px] rounded-2xl" />
        <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_380px]">
          <div className="space-y-4">
            <div className="vybe-skeleton h-8 w-3/4 rounded" />
            <div className="vybe-skeleton h-4 w-1/2 rounded" />
            <div className="vybe-skeleton h-40 rounded-2xl" />
          </div>
          <div className="vybe-skeleton h-96 rounded-2xl" />
        </div>
      </div>
    );
  }

  // critical fetch failed: the listing is gone/hidden, but the user stays in
  // control with a branded empty state + back (F1-1)
  if (criticalError || !exp) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <EmptyState
          icon={Zap}
          title="This experience no longer exists"
          body={
            criticalError
              ? "It may have been paused or removed by its host. Check the connection, retry, or head back to keep browsing."
              : "It may have been paused or removed by its host, but there's plenty more to discover."
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="outline" className="rounded-full" onClick={goBack}>
                <ArrowLeft size={16} className="rtl:rotate-180" /> Go back
              </Button>
              {criticalError && (
                <Button variant="flame" className="rounded-full" onClick={() => void load()}>
                  Try again
                </Button>
              )}
            </div>
          }
        />
      </div>
    );
  }

  // I-2 gallery math: sm+ renders a uniform 2-col grid (left tall + right
  // column, never an empty cell) capped at 3 tiles with a "+N more" overlay
  // for the overflow; <sm renders a 4/3 hero + a snap strip with every photo.
  const photos = exp.images;
  const photoCount = photos.length;
  const gridPhotos = photos.slice(0, photoCount >= 3 ? 3 : photoCount);
  const hiddenPhotos = photoCount - gridPhotos.length;

  // [B-19/R42] only booking holders (or the host/admin) can reach a paused
  // listing — the GET route's carve-out guarantees the visitor has context.
  // Render the live row read-only: banner + no booking widgets. Double-safety:
  // the server's booking POST re-checks APPROVED, so even a stale client can't
  // actually reserve here.
  const paused = exp.status === "PAUSED";

  return (
    <div className="mx-auto max-w-7xl px-4 pb-40 sm:px-6 lg:pb-24">
      {/* breadcrumb / back — R44 fold budget: py-2.5 row (was py-5) so the
          gallery + title + booking sidebar start ~40px higher */}
      <div className="flex items-center justify-between py-2.5">
        <Button variant="ghost" onClick={goBack} className="-ms-2 rounded-full gap-1.5">
          <ArrowLeft size={16} className="rtl:rotate-180" /> Back
        </Button>
        <div className="flex items-center gap-1">
          {!isOwnListing && (
            <Button variant="ghost" size="sm" onClick={toggleFav} className="rounded-full gap-1.5">
              <Heart size={16} className={favorited ? "fill-heart text-heart" : ""} />
              {favorited ? "Saved" : "Save"}
            </Button>
          )}
          <Button
            variant="ghost" size="sm" className="rounded-full gap-1.5"
            onClick={async () => {
              // shareable hash deep-link (D-1): clipboard writes can reject (permissions/http),
              // so only toast success once the write actually resolves (C-F6)
              try {
                await navigator.clipboard.writeText(`${window.location.origin}/#/experience/${exp.id}`);
                toast.success("Link copied to clipboard");
              } catch {
                toast.error("Couldn't copy the link");
              }
            }}
          >
            <Share2 size={16} /> Share
          </Button>
          {/* [R23] hosts don't report their own listing — the guard hid it on
              the aside CTA but leaked here in the toolbar */}
          {!isOwnListing && (
            <Button
              variant="ghost" size="sm"
              onClick={() => { if (!requireAuth("Sign in to report this experience", () => setReportOpen(true))) return; setReportOpen(true); }}
              className="rounded-full gap-1.5 text-muted-foreground"
            >
              <Flag size={15} /> Report
            </Button>
          )}
        </div>
      </div>

      {/* gallery, below sm: 4/3 hero + horizontal snap strip (every photo); sm+:
          uniform fixed-height grid, left tall + right column, zero empty cells,
          " +N more" overlay for the overflow (I-2) */}
      {photoCount > 0 && (
        <>
          {/* mobile hero + snap strip */}
          <div className="sm:hidden">
            <button
              type="button"
              onClick={() => openLightbox(0)}
              aria-label={`View photo 1 of ${photoCount}`}
              className="group relative block aspect-[4/3] w-full overflow-hidden rounded-2xl bg-muted focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring"
            >
              <VybeImage
                src={photos[0]}
                alt={`${exp.title}, photo 1`}
                priority
                sizes="100vw"
                className="transition-opacity duration-200 group-hover:opacity-90 motion-reduce:transition-none"
              />
              <span className="absolute inset-0 bg-black/0 transition group-hover:bg-black/10" />
            </button>
            {photoCount > 1 && (
              <div className="mt-2 flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {photos.slice(1).map((src, idx) => {
                  const i = idx + 1;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => openLightbox(i)}
                      aria-label={`View photo ${i + 1} of ${photoCount}`}
                      className="group relative h-40 w-[72%] max-w-[340px] shrink-0 snap-start overflow-hidden rounded-2xl bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    >
                      <VybeImage
                        src={src}
                        alt={`${exp.title}, photo ${i + 1}`}
                        sizes="(max-width: 639px) 72vw"
                        className="transition-opacity duration-200 group-hover:opacity-90 motion-reduce:transition-none"
                      />
                      <span className="absolute inset-0 bg-black/0 transition group-hover:bg-black/10" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* sm+: uniform grid, 1 photo = full width, 2 = two tall halves,
              3+ = tall left + 2 stacked right ("+N more" when overflow) */}
          <div
            className={cn(
              "hidden gap-2 overflow-hidden rounded-2xl sm:grid sm:h-[340px]",
              photoCount === 1 && "sm:grid-cols-1",
              photoCount === 2 && "sm:grid-cols-2 sm:grid-rows-1",
              photoCount >= 3 && "sm:grid-cols-2 sm:grid-rows-2"
            )}
          >
            {gridPhotos.map((src, i) => {
              const isOverlayCell = hiddenPhotos > 0 && i === gridPhotos.length - 1;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => openLightbox(isOverlayCell ? gridPhotos.length : i)}
                  aria-label={isOverlayCell ? `Show all ${photoCount} photos` : `View photo ${i + 1} of ${photoCount}`}
                  className={cn(
                    "group relative overflow-hidden bg-muted focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring",
                    photoCount >= 3 && i === 0 && "sm:row-span-2"
                  )}
                >
                  <VybeImage
                    src={src}
                    alt={`${exp.title}, photo ${i + 1}`}
                    priority={i === 0}
                    sizes={i === 0 || photoCount === 2 ? "(min-width: 640px) 50vw, 100vw" : "(min-width: 640px) 50vw, 72vw"}
                    className="transition-opacity duration-200 group-hover:opacity-90 motion-reduce:transition-none"
                  />
                  <span className="absolute inset-0 bg-black/0 transition group-hover:bg-black/10" />
                  {isOverlayCell && (
                    <span className="absolute inset-0 grid place-items-center bg-black/55 transition group-hover:bg-black/65">
                      <span className="rounded-full border border-border/40 bg-background/95 px-3.5 py-1.5 text-xs font-bold text-foreground backdrop-blur">
                        +{hiddenPhotos} more
                      </span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* title block — R44: mt-4 (was mt-6); volt "Trending now" chip unified
          with the ink chip language used by Featured/MatchBadge */}
      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <CategoryChip categoryKey={exp.category} />
            {exp.featured && (
              <span className="inline-flex items-center gap-1 rounded-full bg-foreground px-2.5 py-1 text-[11px] font-bold text-background">
                <Zap size={11} aria-hidden /> Trending now
              </span>
            )}
          </div>
          <h1 className="mt-2 font-display text-3xl font-bold leading-tight sm:text-4xl">{exp.title}</h1>
          <p className="mt-2 text-lg text-muted-foreground">{exp.tagline}</p>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <RatingStars rating={exp.rating} size={16} />
              <span className="font-normal text-muted-foreground">({exp.reviewCount} {exp.reviewCount === 1 ? "review" : "reviews"})</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-muted-foreground"><MapPin size={15} /> {exp.city}, {exp.country}</span>
            <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Clock size={15} /> {formatDuration(exp.durationMins)}</span>
            <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Users size={15} /> Up to {exp.maxGuests} people</span>
          </div>
        </div>
      </div>

      {/* [B-19/R42] paused banner — the listing isn't taking new bookings right
          now. Copy stays attribution-neutral and viewer-neutral: the booking
          holder (self-paused only, by the route's carve-out), and privileged
          viewers (host/admin) can all reach this state, so it never claims who
          paused it or assumes the viewer's relationship. */}
      {paused && !isOwnListing && (
        <div
          className="mt-6 flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm"
          role="status"
        >
          <TriangleAlert size={18} className="mt-0.5 shrink-0 text-warning-strong" aria-hidden />
          <p className="leading-relaxed text-warning-strong">
            This listing is paused — it isn&apos;t taking new bookings right now. You can still message the
            host, and your past bookings and receipts stay in Trips.
          </p>
        </div>
      )}

      <div className="mt-6 grid gap-10 lg:grid-cols-[1fr_380px]">
        {/* ------- left column ------- */}
        <div className="min-w-0 space-y-10">
          {/* description */}
          <section aria-label="About this experience">
            <h2 className="font-display text-xl font-bold">About this experience</h2>
            <p className="mt-3 whitespace-pre-line leading-relaxed text-[15px] text-foreground/90">{exp.description}</p>
            {exp.highlights.length > 0 && (
              <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
                {exp.highlights.map((h, i) => (
                  <div key={i} className="flex items-center gap-2.5 rounded-xl bg-muted/60 px-3.5 py-2.5 text-sm font-medium">
                    <CheckCircle2 size={15} className="shrink-0 text-primary" /> {h}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* what's included / what to bring — R44 unboxed (Airbnb progressive-
              disclosure pattern): the two bordered cards became two flat lists
              under their own h3s; content, order and aria-label unchanged */}
          {(exp.included.length > 0 || exp.toBring.length > 0) && (
            <section aria-label="What to bring" className="grid gap-8 sm:grid-cols-2">
              {exp.included.length > 0 && (
                <div>
                  <h3 className="font-display font-bold">What's included</h3>
                  <ul className="mt-3 space-y-2.5">
                    {exp.included.map((x, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success-strong" /> {x}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {exp.toBring.length > 0 && (
                <div>
                  <h3 className="font-display font-bold">What to bring</h3>
                  <ul className="mt-3 space-y-2.5">
                    {exp.toBring.map((x, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <Backpack size={16} className="mt-0.5 shrink-0 text-muted-foreground" /> {x}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* meeting point — R44 unboxed: flat row (icon + text), map below; the
              box chrome was the only change, the honest-fallback copy stays */}
          <section aria-label="Meeting point">
            <h2 className="font-display text-xl font-bold">Where we meet</h2>
            <div className="mt-3 flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground">
                <MapPin size={20} />
              </span>
              <div>
                {/* [R36/QA1-2] honest fallback: coordinates + map are public
                    right below — the old "shared after booking" claim was false */}
                <p className="font-semibold">{exp.meetingPoint || "Meeting point & map below"}</p>
                <p className="text-sm text-muted-foreground">{exp.city}, {exp.country} · coordinates {exp.lat.toFixed(3)}, {exp.lng.toFixed(3)}</p>
              </div>
            </div>
            <div className="mt-3 h-44 overflow-hidden rounded-2xl vybe-map-grid relative border border-border" aria-hidden>
              <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 40" preserveAspectRatio="none">
                <path d="M0,25 Q25,18 50,24 T100,20" fill="none" stroke="var(--border)" strokeWidth="0.8" strokeDasharray="2 1.6" />
                <path d="M20,0 Q30,15 22,40" fill="none" stroke="var(--border)" strokeWidth="0.8" strokeDasharray="2 1.6" />
              </svg>
              <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
                <span className="relative grid place-items-center">
                  <span className="absolute h-6 w-6 rounded-full bg-primary opacity-40" />
                  <span className="relative grid h-9 w-9 place-items-center rounded-full bg-flame-gradient text-white">
                    <MapPin size={18} />
                  </span>
                </span>
              </span>
            </div>
          </section>

          {/* host */}
          {exp.host && (
            <section aria-label="Your host">
              <h2 className="font-display text-xl font-bold">Your host</h2>
              <div className="mt-3 rounded-2xl border border-border bg-card p-5">
                {/* stacked on mobile so the stats never crush; row from sm up */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-4">
                    <Avatar name={exp.host.name} color={exp.host.avatarColor} size={56} />
                    <div className="min-w-0">
                      {/* [R14-C] host name opens the host's public profile;
                          inline button keeps the existing layout unchanged */}
                      <button
                        type="button"
                        onClick={() => navigate({ name: "profile", id: exp.hostId })}
                        aria-label={`View profile of ${exp.host.name}`}
                        className="rounded-sm text-start font-display text-lg font-bold outline-none hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {exp.host.name}
                      </button>
                      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                        <span className="inline-flex items-center gap-1 whitespace-nowrap"><RatingStars rating={exp.host.rating} size={16} /> · {exp.host.reviewCount} {exp.host.reviewCount === 1 ? "review" : "reviews"}</span>
                        {/* [R23-A5] "Responds N%" removed: responseRate was a schema
                            default (96) never derived from real behavior — a
                            fabricated stat. The Message CTA is the real signal. */}
                        {exp.host.accountType === "BUSINESS" && (
                          <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-bold text-accent-foreground">Business</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <Button variant="outline" onClick={messageHost} className="w-full shrink-0 rounded-full sm:w-auto">
                    <MessageCircle size={15} className="me-1.5" aria-hidden /> Message
                  </Button>
                </div>
                {exp.host.bio && <p className="mt-3.5 text-sm leading-relaxed text-foreground/85">{exp.host.bio}</p>}
                <div className="mt-4 flex flex-wrap gap-2 border-t border-border/60 pt-4 text-xs text-muted-foreground">
                  {exp.host.languages.length > 0 && <span className="rounded-full bg-muted px-2.5 py-1 font-semibold">Speaks {exp.host.languages.join(", ")}</span>}
                  <span className="rounded-full bg-muted px-2.5 py-1 font-semibold">Hosting since {new Date(exp.host.createdAt).getFullYear()}</span>
                </div>
              </div>
            </section>
          )}

          {/* reviews */}
          <section aria-label="Reviews">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">Reviews</h2>
              <span className="text-xs font-semibold text-muted-foreground">Only completed guests can review</span>
            </div>
            {revError ? (
              // reviews fetch failed: inline retry keeps the page alive (F1-1)
              <EmptyState
                variant="retry"
                title="Couldn't load reviews"
                className="mt-3"
                action={
                  <Button variant="outline" className="rounded-full" onClick={() => void loadReviews()}>
                    Retry
                  </Button>
                }
              />
            ) : reviews === null ? (
              // still fetching: skeleton rows in the review-item shape, never a
              // fake "no reviews" empty state while the request is in flight
              <div className="mt-4 grid gap-4 sm:grid-cols-2" role="status" aria-busy="true" aria-label="Loading reviews">
                {Array.from({ length: 2 }).map((_, i) => (
                  <div key={i} className="border-t border-border/60 pt-4">
                    <div className="flex items-center gap-3">
                      <div className="vybe-skeleton size-10 shrink-0 rounded-full" />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="vybe-skeleton h-3.5 w-24 rounded" />
                        <div className="vybe-skeleton h-3 w-16 rounded" />
                      </div>
                    </div>
                    <div className="mt-3 space-y-1.5">
                      <div className="vybe-skeleton h-3 w-full rounded" />
                      <div className="vybe-skeleton h-3 w-3/4 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : reviews.reviews.length === 0 ? (
              <EmptyState
                icon={Star}
                title="No reviews yet"
                body="Be the first to live it, then tell everyone about it."
                className="mt-3"
              />
            ) : (
              <>
                <div className="mt-4 flex flex-col gap-6 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center">
                  <div className="text-center sm:min-w-[110px]">
                    <p className="font-display text-5xl font-bold">{exp.rating.toFixed(1)}</p>
                    <div className="mt-1 flex justify-center"><RatingStars rating={exp.rating} size={16} /></div>
                    <p className="mt-1 text-xs text-muted-foreground">{exp.reviewCount} {exp.reviewCount === 1 ? "review" : "reviews"}</p>
                  </div>
                  <div className="flex-1 space-y-1.5">
                    {(() => {
                      // [R25] denominator must be the exact breakdown total (SQL
                      // GROUP BY over ALL reviews), never reviews.length — the
                      // list endpoint caps at 50 rows, so >50-review listings
                      // produced bars over 100% and distorted every proportion.
                      const breakdownTotal = reviews.breakdown.reduce((sum, b) => sum + b.count, 0);
                      return reviews.breakdown.map((b) => {
                      const pct = breakdownTotal ? Math.round((b.count / breakdownTotal) * 100) : 0;
                      return (
                        <div key={b.star} className="flex items-center gap-2 text-xs">
                          <span className="inline-flex w-6 items-center font-bold">{b.star}<Star size={11} className="ms-0.5 fill-current" aria-hidden /></span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                            <div className="h-full rounded-full bg-flame-gradient" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="w-8 text-end text-muted-foreground">{b.count}</span>
                        </div>
                      );
                      });
                    })()}
                  </div>
                </div>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  {/* R44 unboxed: individual reviews are flat blocks over a
                      hairline top rule (Airbnb pattern) — avatar/name/rating row
                      and comment unchanged */}
                  {(showAllReviews ? reviews.reviews : reviews.reviews.slice(0, 8)).map((r) => (
                    <div key={r.id} className="border-t border-border/60 pt-4">
                      <div className="flex items-center gap-3">
                        <Avatar name={r.author.name} color={r.author.avatarColor} size={40} />
                        <div>
                          {/* [R14-C] reviewer name opens their public profile
                              (ReviewDTO.author carries the id — serializeHost) */}
                          <button
                            type="button"
                            onClick={() => navigate({ name: "profile", id: r.author.id })}
                            aria-label={`View profile of ${r.author.name}`}
                            className="rounded-sm text-start text-sm font-bold outline-none hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {r.author.name}
                          </button>
                          <p className="text-xs text-muted-foreground">
                            {new Date(r.createdAt).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
                          </p>
                        </div>
                        <RatingStars rating={r.rating} className="ms-auto" />
                      </div>
                      <p className="mt-3 text-sm leading-relaxed text-foreground/85">"{r.comment}"</p>
                    </div>
                  ))}
                </div>
                {reviews.reviews.length > 8 && (
                  <Button
                    variant="outline"
                    className="mt-5 w-full rounded-full"
                    onClick={() => setShowAllReviews((s) => !s)}
                    aria-expanded={showAllReviews}
                  >
                    {/* [R62-A/8] the exact count rides the detail record's
                        reviewCount — the old slice-length label understated
                        every 50-plus-review listing (the GET caps a page) */}
                    {showAllReviews ? "Show fewer reviews" : `Show all ${exp.reviewCount} reviews`}
                  </Button>
                )}
                {/* [R62-A/8] keyset "Load more" (only while the section is
                    expanded — the collapsed view shows 8) and only while the
                    loaded slice is short of the envelope's exact total */}
                {showAllReviews && reviews.reviews.length < reviews.total && (
                  <Button
                    variant="outline"
                    className="mt-3 w-full rounded-full"
                    onClick={() => void loadMoreReviews()}
                    disabled={loadingMoreReviews}
                  >
                    {loadingMoreReviews
                      ? "Loading more reviews…"
                      : `Load more reviews (${reviews.total - reviews.reviews.length} more)`}
                  </Button>
                )}
              </>
            )}
          </section>
        </div>

        {/* ------- booking sidebar ------- */}
        <aside className="lg:sticky lg:top-24 h-fit">
          {/* R44: rounded-2xl joins the one card-radius family (the booking
              panel keeps its larger price type — same grammar, bigger scale) */}
          <div className="rounded-2xl border border-border bg-card p-6">
            <div className="flex items-baseline justify-between">
              <p className="font-display text-3xl font-bold">
                {formatPrice(exp.price)}
                <span className="text-base font-medium text-muted-foreground"> / person</span>
              </p>
              {slots[0] && (
                <span className="text-xs font-semibold text-muted-foreground">
                  Next: {new Date(slots[0].startAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </span>
              )}
            </div>

            {/* [B-19/R42] paused (and not the host's own listing): the booking
                widgets — guests stepper, slot picker, price breakdown, Reserve —
                are replaced by an honest paused note. The host keeps their
                manage shortcut and real dates below (their own paused listing
                renders exactly as before — the availability fetch is
                privileged, [R42-R W1]). */}
            {paused && !isOwnListing ? (
              <div className="mt-5 rounded-xl border border-dashed border-border bg-muted/40 p-4 text-center text-sm text-muted-foreground">
                This listing is paused — no new bookings right now.
                {" "}
                <button
                  type="button"
                  onClick={messageHost}
                  className="font-semibold text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                >
                  Message the host
                </button>{" "}
                to ask when dates return.
              </div>
            ) : (
              <>
            {/* [R61/⑤] the guests stepper + slot-picker chips = the shared
                BookingWidget (the same component checkout's details step
                renders). The listing keeps its own chrome around it: the
                host-line under the stepper (guestsHint), the picker heading,
                the availability error/empty states, the "No dates can fit"
                warning (slotsFooter), the price breakdown, and the Reserve
                CTA below. The [D-5] pick-clamp and the [R25]/[R60-D] capacity
                math live inside the widget. */}
            <BookingWidget
              order="guests-first"
              slots={slots}
              selectedSlotId={selectedSlotId}
              onSelectSlot={(s) => setSelectedSlotId(s.id)}
              guests={guests}
              onGuestsChange={setGuests}
              minGuests={exp.minGuests}
              maxGuests={exp.maxGuests}
              spotsLeft={selectedSlot ? selectedSlot.spotsLeft : null}
              chipDialect="time"
              clampGuestsOnSelect
              slotsLoading={slotsLoading}
              stepperDisabledClassName="disabled:opacity-30"
              guestsBlockClassName="mt-5"
              slotsBlockClassName="mt-4"
              slotsId="slot-picker"
              guestsHint={
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  {guests} {guests === 1 ? "guest" : "guests"} · max {slotGuestCap}
                  {selectedSlot && selectedSlot.spotsLeft < exp.maxGuests ? ` (${selectedSlot.spotsLeft} left on this date)` : ""}
                </p>
              }
              slotsHeading={
                <p className="mb-2 flex items-center gap-1.5 text-sm font-bold">
                  <CalendarDays size={15} /> Pick a date & time
                </p>
              }
              slotsError={
                availError ? (
                  // availability fetch failed: inline retry keeps the page alive (F1-1)
                  <EmptyState
                    variant="retry"
                    title="Couldn't load dates"
                    className="p-6 sm:p-6"
                    action={
                      <Button variant="outline" size="sm" className="rounded-full" onClick={() => void loadAvailability()}>
                        Retry
                      </Button>
                    }
                  />
                ) : undefined
              }
              slotsEmpty={
                <div className="rounded-xl border border-dashed border-border bg-muted/40 p-4 text-center text-sm text-muted-foreground">
                  No upcoming dates right now. Message the host to request one.
                </div>
              }
              slotsFooter={
                guests > Math.max(...slots.map((s) => s.spotsLeft)) ? (
                  <p className="mt-2 rounded-lg bg-warning/10 px-3 py-2 text-xs font-semibold text-warning-strong">
                    No dates can fit {guests} guests. Lower the guest count to see availability.
                  </p>
                ) : null
              }
            />

            {/* price breakdown */}
            {selectedSlot && (
              <div className="mt-4 space-y-1.5 rounded-xl bg-muted/60 p-3.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{formatPrice(exp.price)} × {guests} {guests === 1 ? "guest" : "guests"}</span>
                  <span>{formatMoney(subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Service fee</span>
                  <span>{formatMoney(serviceFee)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-1.5 font-bold">
                  <span>Total</span>
                  <span>{formatMoney(subtotal + serviceFee)}</span>
                </div>
                {/* [R23] display currency is SAR at the official 3.75 peg; the
                    charge itself is always in USD — show the actual figure.
                    [N3/R52] peg rides the SAR_PER_USD constant (bits.tsx) —
                    toFixed(2) keeps the "3.75" copy verbatim */}
                <p className="text-[11px] text-muted-foreground">
                  Charged in USD · {formatUsd(subtotal + serviceFee)} (SAR shown at the official {SAR_PER_USD.toFixed(2)} peg)
                </p>
              </div>
            )}

            {isOwnListing ? (
              // hosts see a management shortcut instead of the booking CTA (C-3)
              <Button
                variant="outline"
                onClick={() => navigate({ name: "host" })}
                className="mt-5 h-11 w-full rounded-full font-bold"
              >
                Your listing: manage in host dashboard
              </Button>
            ) : (
              // [C-F14] always enabled like the mobile bar: reserve() shows the
              // "Pick a date & time first" toast when no slot is selected
              <Button
                onClick={reserve}
                variant="flame"
                className="mt-5 h-12 w-full rounded-xl text-base disabled:opacity-40"
              >
                Reserve · {selectedSlot ? formatMoney(subtotal + serviceFee) : "Select a date"}
              </Button>
            )}
            {/* [R25] the sidebar previously stated only the full-refund tier;
                the 50% / no-refund tiers lived inside checkout, so guests
                comparing listings couldn't factor refund risk. The policy is
                platform-universal (refundFor), so stating all three tiers
                here is honest and complete. */}
            <p className="mt-2.5 text-center text-[11px] leading-relaxed text-muted-foreground">
              {/* [R36/QA1-16] mirrors REFUND_POLICIES.PARTIAL / refundFor(): the
                  50% tier applies to the price with the service fee excluded */}
              Cancellation: full refund up to 24h before start · 50% of the price (service fee excluded) within 24h of start · no refund after
              start. You won't be charged until checkout completes.
            </p>
              </>
            )}
          </div>
        </aside>
      </div>

      {/* similar */}
      {simError ? (
        <section className="mt-16">
          <h2 className="font-display text-2xl font-bold">More {exp.category === "food" ? "delicious" : "vibey"} experiences</h2>
          <EmptyState
            variant="retry"
            title="Couldn't load similar picks"
            className="mt-5"
            action={
              <Button variant="outline" className="rounded-full" onClick={() => void loadSimilar()}>
                Retry
              </Button>
            }
          />
        </section>
      ) : similar.length > 0 && (
        <section className="mt-16">
          <h2 className="font-display text-2xl font-bold">More {exp.category === "food" ? "delicious" : "vibey"} experiences</h2>
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {similar.map((s) => (
              <ExperienceCard
                key={s.id}
                exp={s}
                favorited={favorites.includes(s.id)}
                onOpen={openSimilar}
                onToggleFavorite={toggleSimilarFavorite}
              />
            ))}
          </div>
        </section>
      )}

      {/* [R61/⑥] photo lightbox: YARL core (Esc/arrows/swipe/backdrop close)
          + counter + zoom plugins; slides are VybeImage frames; the chrome is
          re-tokened in globals.css via the .vybe-lightbox scope; role="dialog"
          + aria-label come from LIGHTBOX_LABELS (replaces the hand-rolled
          Radix Dialog lightbox) */}
      <Lightbox
        open={lightbox !== null}
        index={lightbox ?? 0}
        slides={lightboxSlides}
        close={closeLightbox}
        plugins={LIGHTBOX_PLUGINS}
        render={{ slide: renderVybeSlide, controls: () => <SlidePositionAnnouncer /> }}
        labels={LIGHTBOX_LABELS}
        carousel={LIGHTBOX_CAROUSEL}
        animation={LIGHTBOX_ANIMATION}
        zoom={LIGHTBOX_ZOOM}
        // the old Radix Dialog closed on overlay tap (its default); YARL's
        // default is the opposite — opt in explicitly so the backdrop-close
        // funnel matches. Esc/X/swipe still route through the same close prop.
        controller={{ closeOnBackdropClick: true }}
        portal={{ container: { dir: lightboxRtl ? "rtl" : "ltr" } }}
        className="vybe-lightbox"
      />

      {/* report dialog */}
      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent
          className="rounded-3xl sm:max-w-md"
          onCloseAutoFocus={(e) => {
            // [W3-rest/R53] R48-c pattern: controlled dialog without a
            // DialogTrigger — return focus to the toolbar Report button (see
            // reportOpenerRef); an unmounted opener no-ops (accepted)
            e.preventDefault();
            const opener = reportOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">Report this experience</DialogTitle>
            <DialogDescription>
              Our trust & safety team reviews every report within 24 hours.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {[
                { v: "inappropriate", l: "Inappropriate", icon: Ban },
                { v: "scam", l: "Scam", icon: TriangleAlert },
                { v: "misleading", l: "Misleading", icon: Drama },
                { v: "safety", l: "Safety", icon: LifeBuoy },
                { v: "spam", l: "Spam", icon: Megaphone },
                { v: "other", l: "Other", icon: CircleHelp },
              ].map(({ v, l, icon: Icon }) => (
                <button
                  key={v}
                  onClick={() => setReportReason(v)}
                  aria-pressed={reportReason === v}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition",
                    reportReason === v ? "border-primary bg-accent text-accent-foreground" : "border-input hover:border-primary/50"
                  )}
                >
                  <Icon size={14} className="shrink-0" aria-hidden /> {l}
                </button>
              ))}
            </div>
            <Textarea
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Anything else we should know? (optional)"
              rows={3}
              aria-label="Additional details for the report"
              className="rounded-xl"
            />
            <Button onClick={submitReport} disabled={reportBusy} variant="flame" className="w-full rounded-xl">
              {reportBusy ? "Sending…" : "Submit report"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* mobile sticky booking bar: persistent Reserve affordance below lg (F1-2);
          hidden while checkout is open, sits above the fixed MobileTabBar;
          [B-19/R42] hidden on paused listings — no booking affordance */}
      {!bookingOpen && !isOwnListing && !paused && (
        <div
          className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] z-30 border-t border-border bg-background/92 backdrop-blur-lg lg:hidden"
        >
          <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5 sm:px-6">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-muted-foreground">{exp.title}</p>
              <p className="font-display text-lg font-bold leading-tight">
                {formatPrice(exp.price)}
                <span className="text-xs font-medium text-muted-foreground"> / person</span>
              </p>
            </div>
            <Button
              variant="flame"
              onClick={reserve}
              className="h-11 shrink-0 rounded-full px-5 font-bold"
            >
              {selectedSlot ? `Reserve · ${formatMoney(subtotal + serviceFee)}` : "Reserve"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
