"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import {
  Search, Clock,
  CalendarDays,
  Map as MapIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cardBadge, ExperienceCard, ExperienceCardSkeleton } from "../ExperienceCard";
import { FeaturedExperienceCard } from "../cards";
import { FilterBar } from "../FilterBar";
import { toISODate } from "../DatePickerField";
import { EmptyState, RatingStars, VybeImage, formatDuration, formatPrice, scrollToId } from "../bits";
import { CATEGORY_LABELS } from "@/lib/constants";
import { HeroSection } from "../marketing/HeroSection";
import { HostSection } from "../marketing/HostFees";
import { BrowseAllAction, Rail, RowSection } from "../marketing/RailSection";
import { FaqSection, ReviewsSection, ReviewsSkeleton, type SocialProofReview } from "../marketing/SocialProof";
import { SectionHead } from "../marketing/primitives";
import { useVybe } from "@/lib/store";
import { cn } from "@/lib/utils";
import { apiRaw, get } from "@/lib/api";
import { getRecentlyViewed, type RecentlyViewedEntry } from "@/lib/recently-viewed";
import type { ExperienceDTO } from "@/lib/types";

// R29 landing simplification: the page keeps only sections with a distinct job
// (hero → results grid → recently-viewed rail [B-14/R53] → today/weekend rails
// → city map → reviews → FAQ → host band). Removed in that round: WhyVybeBento,
// HowItWorks, CommunitiesTrio, FeesBand, FinalCta (marketing explainers the
// nav + footer + FAQ already cover) and the "Picked for your mood" rail
// (duplicated the FilterBar's category chips). R45 removed the hero collage,
// stats row and match badges (remove-all-noise mandate — the hero is headline
// + search only). Sections that remain hide themselves honestly when their
// data is empty or the fetch fails.

// R15: the real leaflet map is owned by a later agent; the placeholder reserves
// the exact block height, so lazy-mounting it causes zero layout shift
const CityMapSection = dynamic(() => import("../map/CityMapSection"), {
  ssr: false,
  loading: () => <MapPlaceholder />,
});

interface MetaData {
  experienceCount: number;
  hostCount: number;
  bookingCount: number;
  communityCount: number;
  topCities: { city: string; count: number }[];
}
// page size for the search grid ("Load more" appears while rows remain beyond
// what's rendered — gated on the API's X-Total-Count, see loadResults)
const PAGE_LIMIT = 12;

// [B-14/R53] the recently-viewed rail's visual cap: the store keeps 12 entries
// (see src/lib/recently-viewed.ts); the rail renders the freshest 8 — a full
// memory row without overwhelming the landing
const RECENT_RAIL_CAP = 8;

// [R23-A7] the results h2 must not claim "Popular" under a different sort.
// Category/query take precedence; the sort only titles the unfiltered browse.
const SORT_TITLES: Record<string, string> = {
  trending: "Popular experiences",
  rating: "Top rated experiences",
  price_asc: "Most affordable experiences",
  price_desc: "Highest-priced experiences",
  newest: "Newest experiences",
};

export function DiscoverView() {
  // per-field selectors (Navbar convention): badge polls and unrelated writes
  // must not re-render this whole page; every slice here is a stable reference
  const search = useVybe((s) => s.search);
  const setSearch = useVybe((s) => s.setSearch);
  // [A5-M5/R65] URL mirroring action (replace-mode, discover-guarded; the
  // store body comment documents the no-search-history decision)
  const syncSearchHash = useVybe((s) => s.syncSearchHash);
  const navigate = useVybe((s) => s.navigate);
  const favorites = useVybe((s) => s.favorites);
  const toggleFavorite = useVybe((s) => s.toggleFavorite);
  const requireAuth = useVybe((s) => s.requireAuth);
  const [meta, setMetaData] = useState<MetaData | null>(null);
  const [results, setResults] = useState<ExperienceDTO[] | null>(null);
  const [resultsError, setResultsError] = useState(false); // main-grid fetch failure (D-8)
  const [loadingResults, setLoadingResults] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [lastPageSize, setLastPageSize] = useState(0); // size of the last fetched page (A4-7)
  // [R62-A/4] the honest match total from the API's X-Total-Count header
  // (same `where` as the slice — api/experiences/route.ts [R23-A7]): null when
  // the header is unexpectedly absent, in which case the old A4-7 heuristic
  // still gates the button
  const [totalResults, setTotalResults] = useState<number | null>(null);
  // below sm the default browse state shows 6 cards behind "Show more"; any
  // search/filter shows every result
  const [showAllMobile, setShowAllMobile] = useState(false);
  const seqRef = useRef(0); // guards against stale search responses overwriting fresh ones

  // R15 rails, each independent of the store filters (no shared seq / race):
  // null = loading (skeletons), [] = loaded-but-empty or failed (section hides)
  const [today, setToday] = useState<ExperienceDTO[] | null>(null);
  const [weekend, setWeekend] = useState<ExperienceDTO[] | null>(null);
  const [reviews, setReviews] = useState<SocialProofReview[] | null>(null);
  const [mapNear, setMapNear] = useState(false);
  const mapRef = useRef<HTMLElement | null>(null);

  // [B-14/R53] recently-viewed rail state: `recent` starts empty and is read
  // from localStorage in the mount effect below — the section renders nothing
  // on the SSR/hydration pass and hides honestly when the list is empty.
  // VybeApp keys views by route, so returning from a detail page remounts
  // DiscoverView and this effect re-reads (no event bus needed).
  const [recent, setRecent] = useState<RecentlyViewedEntry[]>([]);
  useEffect(() => {
    setRecent(getRecentlyViewed());
  }, []);

  // R45: the recommendations fetch + personalized collage + match badges were
  // removed with the hero (remove-all-noise mandate) — the landing no longer
  // renders anything from that payload, so the request is dead weight. /api/
  // recommendations itself is untouched for future consumers. What the hero
  // still needs is meta (topCities for the SearchBar); a failure stays quiet —
  // the bar degrades to no quick city picks, the grid below always works.
  useEffect(() => {
    let cancelled = false;
    get<MetaData>("/api/meta")
      .then((metaData) => {
        if (!cancelled) setMetaData(metaData);
      })
      .catch(() => {
        if (!cancelled) setMetaData(null); // quiet degrade (no top-cities)
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadResults = useCallback(async (nextPage = 1, append = false) => {
    const seq = ++seqRef.current;
    if (append) setLoadingMore(true);
    else {
      setLoadingResults(true);
      setResultsError(false);
    }
    try {
      const p = new URLSearchParams();
      if (search.query) p.set("q", search.query);
      if (search.city) p.set("city", search.city);
      if (search.category) p.set("category", search.category);
      if (search.maxPrice < 500) p.set("maxPrice", String(search.maxPrice));
      if (search.date) {
        // send the local day as an absolute [start, end) instant window; the server
        // would otherwise read a bare YYYY-MM-DD as a UTC day (A4-14)
        const [y, m, d] = search.date.split("-").map(Number);
        if (y && m && d) {
          p.set("dateFrom", new Date(y, m - 1, d).toISOString());
          p.set("dateTo", new Date(y, m - 1, d, 23, 59, 59, 999).toISOString());
        }
      }
      if (search.maxDuration) p.set("maxDuration", String(search.maxDuration));
      if (search.minRating > 0) p.set("minRating", String(search.minRating));
      // [R48-a] hero "Who" stepper → minimum party size (server: maxGuests gte)
      if (search.guests > 0) p.set("guests", String(search.guests));
      p.set("sort", search.sort);
      p.set("limit", String(PAGE_LIMIT));
      p.set("page", String(nextPage));
      // R45: the header count line is gone (Airbnb renders no totals above
      // the grid), so "Load more" is the one honest continuation affordance.
      // [R62-A/4] the fetch switched to apiRaw so X-Total-Count (set by
      // api/experiences/route.ts:153,195-197) can gate the button on
      // results.length < total — the old lastPageSize heuristic rendered a
      // ghost "Load more" whenever the total was an exact multiple of
      // PAGE_LIMIT (the last full page was also the final one)
      const { data, res } = await apiRaw<ExperienceDTO[]>(`/api/experiences?${p.toString()}`);
      if (seq !== seqRef.current) return; // a newer request already resolved
      const totalHeader = res.headers.get("X-Total-Count");
      setTotalResults(
        totalHeader !== null && Number(totalHeader) >= 0 ? Number(totalHeader) : null
      );
      setResults((prev) => {
        if (!append || !prev) return data;
        const seen = new Set(prev.map((e) => e.id));
        return [...prev, ...data.filter((e) => !seen.has(e.id))]; // dedupe by id
      });
      setPage(nextPage);
      setLastPageSize(data.length); // fallback gate when the header is absent
    } catch (e) {
      if (seq !== seqRef.current) return;
      if (append) {
        toast.error(e instanceof Error ? e.message : "Could not load more experiences");
      } else {
        setResultsError(true); // retry block replaces the empty state (D-8)
      }
    } finally {
      if (seq !== seqRef.current) return;
      if (append) setLoadingMore(false);
      else setLoadingResults(false);
    }
  }, [search]);

  // any filter change (incl. debounced query) restarts from page 1
  useEffect(() => {
    const t = setTimeout(() => {
      // [A5-M5/R65] ride the ONE existing debounce (no second timer): mirror
      // the committed query into the hash exactly when the grid commits to the
      // new filters — replace mode, loop-free (history-API writes fire no
      // hashchange). The mount-time run also self-heals the URL after goBack to
      // a param-less discover view (view-key remount re-runs this effect).
      syncSearchHash(search.query);
      loadResults(1);
    }, 220);
    return () => clearTimeout(t);
  }, [loadResults, search.query, syncSearchHash]);

  // ---- "What's happening today?": slots between now and the end of the LOCAL
  // day. Independent of store filters; a failure just hides the section (the
  // explore grid below always covers content). get() takes no AbortSignal, so
  // cancellation uses a mounted-guard flag (same semantics: no setState after
  // unmount; the 15s api timeout bounds the fetch itself).
  useEffect(() => {
    let cancelled = false;
    const now = new Date();
    const endOfDay = new Date();
    endOfDay.setHours(23, 59, 59, 999);
    const p = new URLSearchParams({
      dateFrom: now.toISOString(),
      dateTo: endOfDay.toISOString(),
      sort: "trending",
      limit: "10",
    });
    get<ExperienceDTO[]>(`/api/experiences?${p.toString()}`)
      .then((data) => {
        if (!cancelled) setToday(data);
      })
      .catch(() => {
        if (!cancelled) setToday([]); // hide on failure
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- "This weekend": Fri 00:00 → Sun 23:59:59.999 LOCAL. [R23-A1] Inside a
  // weekend (Fri/Sat/Sun) the window is the current one, clamped to now so past
  // hours are never searched; Mon–Thu the window is the UPCOMING weekend (what
  // a planner actually wants — matches the "This Saturday" picker). The old
  // code clamped `from` up to now while `to` stayed in the past, sending an
  // inverted range that the API correctly rejected with 422 every Mon–Thu.
  useEffect(() => {
    let cancelled = false;
    const now = new Date();
    const dow = now.getDay(); // 0 Sun … 5 Fri, 6 Sat
    const inWeekend = dow === 5 || dow === 6 || dow === 0;
    const daysFromFriday = inWeekend ? -((dow - 5 + 7) % 7) : (5 - dow + 7) % 7;
    const friday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysFromFriday);
    const sunday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysFromFriday + 2, 23, 59, 59, 999);
    const from = inWeekend && friday.getTime() < now.getTime() ? now : friday;
    const p = new URLSearchParams({
      dateFrom: from.toISOString(),
      dateTo: sunday.toISOString(),
      sort: "trending",
      limit: "8",
    });
    get<ExperienceDTO[]>(`/api/experiences?${p.toString()}`)
      .then((data) => {
        if (!cancelled) setWeekend(data);
      })
      .catch(() => {
        if (!cancelled) setWeekend([]); // hide on failure
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- social proof ("Loved out there"): hidden entirely on error/empty.
  // [R23] minRating lowered to 3: a curated 4+-only wall reads as manufactured
  // social proof; one honest mixed-in review is more trustworthy.
  useEffect(() => {
    let cancelled = false;
    get<{ reviews: SocialProofReview[] }>("/api/reviews/recent?limit=6&minRating=3")
      .then((data) => {
        if (!cancelled) setReviews((data.reviews ?? []).slice(0, 3));
      })
      .catch(() => {
        if (!cancelled) setReviews([]); // hide on failure
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- lazy-mount the map: IntersectionObserver fires once when the section
  // is within ~200px of the viewport; the identical-height placeholder covers
  // both the pre-near state and the chunk-load window (CLS-safe)
  useEffect(() => {
    const el = mapRef.current;
    if (!el || mapNear) return;
    if (typeof IntersectionObserver === "undefined") {
      setMapNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setMapNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "200px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [mapNear]);

  // R45 (user mandate: remove all noise): the vibe-match badges and the
  // matchFor heuristic were removed from the landing cards — personalization
  // signals live on the detail page, and the recommendations API is untouched
  // for future consumers.

  // Round-4 quality gate: stable callbacks so the memoized ExperienceCard can
  // actually bail out of re-renders (inline closures defeat React.memo).
  const toggleFav = useCallback(async (id: string) => {
    // [R30-3] pass the replay callback so an anonymous heart-tap replays the
    // save after sign-in (ExperienceView.tsx pattern) instead of dropping it
    if (!requireAuth("Sign in to save experiences to your wishlist", () => void toggleFav(id))) return;
    try {
      const favorited = await toggleFavorite(id); // server-reconciled
      toast.success(favorited ? "Saved to wishlist" : "Removed from wishlist");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update wishlist");
    }
  }, [requireAuth, toggleFavorite]);

  const openExp = useCallback((id: string) => navigate({ name: "experience", id }), [navigate]);

  const filtered = Boolean(
    search.query || search.city || search.category || search.date || search.maxDuration ||
    search.maxPrice < 500 || search.minRating > 0 || search.guests > 0
  );
  const collapseMobile = !filtered && !showAllMobile;

  const browseToday = useCallback(() => {
    setSearch({ date: toISODate(new Date()) });
    scrollToId("explore");
  }, [setSearch]);
  // mirrors DatePickerField's "weekend" semantics: today when Sat/Sun, else the
  // upcoming Saturday
  const browseWeekend = useCallback(() => {
    const now = new Date();
    const dow = now.getDay();
    const sat = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (dow === 6 || dow === 0 ? 0 : 6 - dow));
    setSearch({ date: toISODate(sat) });
    scrollToId("explore");
  }, [setSearch]);

  return (
    <div>
      {/* ============ HERO (marketing/HeroSection: Airbnb home-hero — headline,
          one line of copy, search; no collage/stats/link row since R45) ============ */}
      <HeroSection meta={meta} />

      {/* ============ SEARCH RESULTS (results-first for conversion) ============ */}
      {/* [R24] one always-visible chip row (FilterBar) carries category pills +
          facet chips + the sort select ([P1-c] moved in from this header — the
          FilterBar is the ONE filter/sort surface); the hidden toggle panel and
          the duplicate category tile section above the grid were removed — every
          filter and sort is one tap away and always glanceable, Airbnb /
          GetYourGuide style. R45: big-white-space
          rhythm — the section opens with air above and below, the grid runs
          24px gutters, and no count line sits over the results (Airbnb renders
          a bare heading over its grids; "Load more" carries continuation). */}
      <section id="explore" className="mx-auto max-w-7xl px-4 pb-24 pt-10 sm:px-6">
        {/* R44: one H2 scale on the landing (text-2xl, no responsive bump) —
            matches the SectionHead baseline. The sort Select that used to sit
            at this heading's side now closes the FilterBar row below it. */}
        <h2 className="font-display text-2xl font-bold tracking-tight">
          {search.query
            ? `Results for “${search.query}”`
            : search.category
              ? CATEGORY_LABELS[search.category] ?? "All experiences"
              : SORT_TITLES[search.sort] ?? "All experiences"}
        </h2>

        {/* [R24/P1-c] filter chip row: category pills + facet chips + sort,
            always visible — the ONE filter/sort surface */}
        <FilterBar />

        {/* grid (R45: 24px gutters — Airbnb's desktop grid rhythm) */}
        <div
          className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          aria-busy={loadingResults || undefined}
          aria-label={loadingResults ? "Loading experiences" : undefined}
        >
          {loadingResults
            ? Array.from({ length: 8 }).map((_, i) => <ExperienceCardSkeleton key={i} />)
            : resultsError
              ? (
                // fetch failure (retry block replaces the “no vibes match” empty state, D-8)
                // [R36/QA1-6] shared EmptyState retry variant (was a bespoke card)
                <EmptyState
                  variant="retry"
                  title="Couldn't load experiences"
                  className="col-span-full w-full max-w-md justify-self-center"
                  action={
                    <Button variant="outline" className="rounded-full" onClick={() => void loadResults(1)}>
                      Retry
                    </Button>
                  }
                />
              )
              : results && results.length > 0
                ? results.map((exp, i, all) => (
                    <div key={exp.id} className={collapseMobile && i >= 6 ? "hidden sm:block" : undefined}>
                      <ExperienceCard
                        exp={exp}
                        hideBadge={all.every((e) => cardBadge(e))}
                        favorited={favorites.includes(exp.id)}
                        onOpen={openExp}
                        onToggleFavorite={toggleFav}
                      />
                    </div>
                  ))
                : (
                  <EmptyState
                    icon={Search}
                    title="No vibes match that"
                    body="Try a different city, widen your price range, or clear filters. The fun is out there."
                    action={
                      <Button
                        variant="flame"
                        className="rounded-full"
                        onClick={() => { setSearch({ city: "", category: "", date: "", maxPrice: 500, minRating: 0, maxDuration: null, query: "", guests: 0 }); }}
                      >
                        Reset search
                      </Button>
                    }
                    className="col-span-full"
                  />
                )}
        </div>

        {/* pagination: [R62-A/4] gated on the honest X-Total-Count — more rows
            exist beyond what's rendered (results.length < total). The old
            last-page-size heuristic (A4-7) only remains as the fallback when
            the header is unexpectedly absent; an exact-multiple total no
            longer renders a ghost button. */}
        {results && !loadingResults && !loadingMore && !resultsError && (
          totalResults !== null ? results.length < totalResults : lastPageSize >= PAGE_LIMIT
        ) && (
          <div className={cn("mt-8 flex justify-center", collapseMobile && results.length > 6 && "hidden sm:flex")}>
            <Button
              variant="outline"
              className="rounded-full px-6"
              onClick={() => void loadResults(page + 1, true)}
            >
              Load more experiences
            </Button>
          </div>
        )}
        {collapseMobile && results && results.length > 6 && !loadingResults && !resultsError && (
          <div className="mt-8 flex justify-center sm:hidden">
            <Button variant="outline" className="rounded-full px-6" onClick={() => setShowAllMobile(true)}>
              Show more experiences
            </Button>
          </div>
        )}
        {loadingMore && (
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => <ExperienceCardSkeleton key={i} />)}
          </div>
        )}
      </section>

      {/* ============ RECENTLY VIEWED (B-14: localStorage, client-only) ============ */}
      {/* [B-14/R53] renders nothing until the mount effect has read localStorage
          (recent starts empty — no SSR/hydration content) and hides honestly
          when the list is empty. Quiet per R45: a native horizontal scroller in
          the rail slide rhythm (260px cards) with no carousel affordances; the
          one hover is the card family's 200ms image dim (see RecentlyViewedCard). */}
      {recent.length > 0 && (
        <section className="pt-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <SectionHead title="Recently viewed" sub="Pick up where you left off" />
            {/* [B1/R53-reviewer] no touch-pan-y — a native scroller must keep its
                horizontal pan (the class is only for JS-drag surfaces; FilterBar
                /CityMapSection/snap-strip precedents); role=group for rail a11y
                parity (W2 — RailSection precedent). */}
            <div
              role="group"
              aria-label="Recently viewed experiences"
              className="no-scrollbar mt-5 flex gap-4 overflow-x-auto"
            >
              {recent.slice(0, RECENT_RAIL_CAP).map((e) => (
                <RecentlyViewedCard key={e.id} entry={e} onOpen={openExp} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ============ WHAT'S HAPPENING TODAY ============ */}
      {/* skeleton while loading; loaded-but-empty AND failures hide the section
          (the explore grid always covers content) */}
      {(today === null || today.length > 0) && (
        <RowSection
          title="What's happening today?"
          subtitle="Slots starting later today"
          icon={Clock}
          action={<BrowseAllAction onClick={browseToday} />}
        >
          {today === null
            ? Array.from({ length: 6 }).map((_, i) => <ExperienceCardSkeleton key={i} />)
            : today.map((exp) => (
                <ExperienceCard
                  key={exp.id}
                  exp={exp}
                  favorited={favorites.includes(exp.id)}
                  onOpen={openExp}
                  onToggleFavorite={toggleFav}
                  compact
                  nextSlotChip
                />
              ))}
        </RowSection>
      )}

      {/* ============ THIS WEEKEND (editorial) ============ */}
      {weekend !== null && weekend.length >= 2 && (
        <section className="pt-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            {/* [R23] Browse-all applies the weekend intent (Saturday date filter) */}
            <SectionHead
              icon={CalendarDays}
              title="This weekend"
              sub="What's on between Friday and Sunday"
              action={<BrowseAllAction onClick={browseWeekend} />}
            />
            {/* below sm: the same rail as "What's happening today" */}
            <div className="mt-5 sm:hidden">
              <Rail label="This weekend carousel">
                {weekend.map((exp) => (
                  <ExperienceCard
                    key={exp.id}
                    exp={exp}
                    favorited={favorites.includes(exp.id)}
                    onOpen={openExp}
                    onToggleFavorite={toggleFav}
                    compact
                  />
                ))}
              </Rail>
            </div>
            <div className="mt-6 hidden gap-6 sm:grid lg:grid-cols-3">
              {/* the ONE featured editorial card: 2x2 span, borderless */}
              <div className="lg:col-span-2 lg:row-span-2">
                <FeaturedExperienceCard
                  exp={weekend[0]}
                  favorited={favorites.includes(weekend[0].id)}
                  onOpen={openExp}
                  onToggleFavorite={toggleFav}
                />
              </div>
              {weekend.slice(1).map((exp) => (
                <ExperienceCard
                  key={exp.id}
                  exp={exp}
                  favorited={favorites.includes(exp.id)}
                  onOpen={openExp}
                  onToggleFavorite={toggleFav}
                />
              ))}
            </div>
          </div>
        </section>
      )}
      {weekend === null && (
        <section className="pt-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <SectionHead icon={CalendarDays} title="This weekend" sub="What's on between Friday and Sunday" />
            <div className="mt-6 grid gap-6 lg:grid-cols-3">
              {/* featured 2x2 skeleton in the new borderless anatomy: rounded
                  photo block + text lines, same heights as the loaded card */}
              <div className="lg:col-span-2 lg:row-span-2 flex flex-col">
                <div className="vybe-skeleton aspect-[16/9] rounded-2xl" />
                <div className="space-y-2.5 pt-4">
                  <div className="vybe-skeleton h-5 w-2/3 rounded" />
                  <div className="vybe-skeleton h-4 w-1/2 rounded" />
                  <div className="vybe-skeleton h-4 w-28 rounded" />
                </div>
              </div>
              {Array.from({ length: 2 }).map((_, i) => <ExperienceCardSkeleton key={i} />)}
            </div>
          </div>
        </section>
      )}

      {/* ============ EXPLORE YOUR CITY (lazy leaflet map) ============ */}
      <section id="city-map" ref={mapRef} className="mx-auto max-w-7xl px-4 pb-24 pt-16 sm:px-6">
        {/* [R23] proximity claim removed: the radius centers on the results'
            mean coordinates, never on the visitor — "near you" was false. */}
        <SectionHead icon={MapIcon} title="Explore your city" sub="Every pin is a real, bookable experience." />
        <div className="mt-6">
          {mapNear ? <CityMapSection /> : <MapPlaceholder />}
        </div>
      </section>

      {/* ============ SOCIAL PROOF (marketing/SocialProof: featured quote + supporting cards) ============ */}
      {/* [R36] ReviewsSkeleton while the fetch is in flight (null), so the
          section's footprint is reserved instead of inserting wholesale on
          arrival; the hide-on-empty/error contract is unchanged ([]) */}
      {reviews === null ? (
        <ReviewsSkeleton />
      ) : (
        reviews.length > 0 && <ReviewsSection reviews={reviews} onOpenExperience={openExp} />
      )}

      {/* ============ FAQ (marketing/SocialProof: two-column, honesty-locked copy) ============ */}
      <FaqSection />

      {/* ============ HOST CTA (marketing/HostFees: split + fee diagram) ============ */}
      <HostSection
        onBecomeHost={() => {
          if (!requireAuth("Sign in to become a host", () => navigate({ name: "profile", id: "become-host" }))) return;
          navigate({ name: "profile", id: "become-host" });
        }}
      />
    </div>
  );
}

// rails (R15 embla contract) and row sections moved to marketing/RailSection in
// R22: one owner for the carousel behavior, edge fades and progress bar, and a
// SectionHead-based header (mobile-visible Browse-all, consistent hierarchy).

// [B-14/R53] the recently-viewed rail card. The entry mirrors ExperienceCardDTO
// (types.ts — no category/images[]/featured/createdAt), so reusing
// ExperienceCard would mean fabricating a full ExperienceDTO of neutral filler —
// a silent-lie hazard the day the card family renders another field. The
// codebase precedent for this exact shape is CommunitiesView's
// attached-experience card ([B-1/R31]): a slim one-target card. Anatomy mirrors
// the card family's rail card (260px slide, borderless rounded-2xl 4/3 photo,
// title/place/price/rating lines) and its ONE sanctioned hover — the 200ms image
// opacity dim, motion-reduce guarded. Rating only when reviews exist (R44:
// never fake it).
function RecentlyViewedCard({ entry, onOpen }: { entry: RecentlyViewedEntry; onOpen: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(entry.id)}
      aria-label={`${entry.title} · ${formatDuration(entry.durationMins)} in ${entry.city}, ${formatPrice(entry.price)} per person`}
      className="group w-[260px] max-w-[80vw] shrink-0 cursor-pointer text-start focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring"
    >
      <span className="relative block aspect-[4/3] overflow-hidden rounded-2xl bg-muted">
        <VybeImage
          // alt="" — decorative inside the button; the full card description
          // rides the button's aria-label (CommunitiesView precedent)
          src={entry.image || "/img/hero-fallback.jpg"}
          alt=""
          sizes="(max-width: 640px) 80vw, 260px"
          className="transition-opacity duration-200 group-hover:opacity-90 motion-reduce:transition-none"
        />
      </span>
      <span className="block space-y-1 pt-3">
        <span className="block font-display text-[15px] font-semibold leading-snug line-clamp-1">{entry.title}</span>
        <span className="block text-[13px] text-muted-foreground">{entry.city}, {entry.country}</span>
        <span className="flex items-baseline gap-1">
          <span className="text-sm font-bold">{formatPrice(entry.price)}</span>
          <span className="text-xs text-muted-foreground">/ person</span>
        </span>
        {entry.reviewCount > 0 && (
          <span className="flex items-center gap-1">
            <RatingStars rating={entry.rating} size={13} />
            {/* [W2/R53-reviewer] the family's aria-label idiom (ExperienceCard) */}
            <span className="text-xs text-muted-foreground" aria-label={`${entry.reviewCount} reviews`}>
              ({entry.reviewCount})
            </span>
          </span>
        )}
      </span>
    </button>
  );
}

function MapPlaceholder() {
  // identical to the CityMapSection placeholder's own CLS-safe block, so the
  // pre-near state → chunk-load → real map hand-off never shifts layout
  // (R44: rounded-2xl joins the card-radius family)
  return (
    <div className="h-[420px] sm:h-[520px] rounded-2xl border border-border bg-muted vybe-skeleton">
      <p className="sr-only">Loading map</p>
    </div>
  );
}
