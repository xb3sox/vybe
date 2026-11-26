"use client";

import { useEffect } from "react";
import { Compass } from "lucide-react";
import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { useVybe, decodeHash } from "@/lib/store";
import { get } from "@/lib/api";
import { Navbar, MobileTopSearch, MobileTabBar } from "./Navbar";
import { Footer } from "./Footer";
import { AuthModal } from "./AuthModal";
import { BookingModal } from "./BookingModal";
import { LegalDialogs } from "./LegalDialogs";
import { HelpDialog } from "./HelpDialog";
import { Logo } from "./Brand";
import { ErrorBoundary } from "./bits";
import { DiscoverView } from "./views/DiscoverView";
import { ExperienceView } from "./views/ExperienceView";
import { TripsView } from "./views/TripsView";
import { WishlistView } from "./views/WishlistView";
import { CommunitiesView } from "./views/CommunitiesView";
import { ProfileView } from "./views/ProfileView";

// dashboards pull recharts (~850KB) that guests never need, so load them on
// demand with a branded skeleton block (TP1-3). ssr:false is fine here: this
// component is client-only and the dashboards depend on the session store.
// [R37/F-2] the skeleton reserves the first screen (header row + one
// viewport-anchored block) so the lazy swap keeps the footer below the fold
// and the page scrollbar state stable — the old h-64 block shifted both.
const DashboardSkeleton = () => (
  <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6" role="status" aria-busy="true" aria-label="Loading dashboard">
    <div className="flex items-end justify-between" aria-hidden="true">
      <div className="vybe-skeleton h-8 w-56 rounded-lg sm:h-9" />
      <div className="vybe-skeleton h-4 w-32 rounded-full" />
    </div>
    <div className="vybe-skeleton mt-4 h-[calc(100dvh-19rem)] rounded-3xl" aria-hidden="true" />
    <p className="mt-4 text-center font-display font-bold text-muted-foreground">Warming up your dashboard…</p>
  </div>
);
const HostDashboard = dynamic(
  () => import("./dashboards/HostDashboard").then((m) => ({ default: m.HostDashboard })),
  { ssr: false, loading: DashboardSkeleton }
);
const AdminDashboard = dynamic(
  () => import("./dashboards/AdminDashboard").then((m) => ({ default: m.AdminDashboard })),
  { ssr: false, loading: DashboardSkeleton }
);

// Round-4 [E-F5]: MessagesView statically imports socket.io-client; lazy-load
// it like the dashboards so guests who never open chats keep a lean main chunk.
// [R37/F-1] the chunk-load placeholder mirrors the loaded view's outer layout
// EXACTLY — same page container, same PageHeader row height (h-8/sm:h-9 = the
// text-2xl/3xl h1), same fixed-height two-pane grid (including the
// below-lg chat-pane visibility of the no-conversation state). The old h-64
// block was ~430px short, so first-time navigation to Messages visibly
// dropped the footer mid-swap and toggled the page scrollbar — a desktop
// layout shift unique to this view (every other view is statically imported
// and swaps at its true height immediately). Internal pane rows borrow the
// loaded view's own skeleton shapes so the swap is seam-free.
const MessagesSkeleton = () => (
  <div
    // [R50 W1] synced with the loaded view's py-8 rhythm + the compensated
    // dvh constants (17.25/13.5rem) — the R37 EXACT-mirror invariant
    className="mx-auto max-w-7xl px-4 py-8 sm:px-6"
    role="status"
    aria-busy="true"
    aria-label="Loading messages"
  >
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between" aria-hidden="true">
      <div className="vybe-skeleton h-8 w-44 rounded-lg sm:h-9" />
      <div className="vybe-skeleton h-4 w-36 rounded-full" />
    </div>
    <div className="mt-4 grid h-[calc(100dvh-17.25rem)] min-h-[min(520px,calc(100dvh-320px))] gap-4 lg:h-[calc(100dvh-13.5rem)] lg:min-h-[min(520px,calc(100dvh-260px))] lg:grid-cols-[340px_1fr]">
      {/* conversation-list pane (visible in every state) */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden p-4" aria-hidden="true">
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="vybe-skeleton h-16 rounded-xl" />
          ))}
        </div>
      </div>
      {/* chat pane: same hidden-below-lg contract as the loaded no-thread state */}
      <div className="hidden min-h-0 flex-col rounded-2xl border border-border bg-card overflow-hidden lg:flex" aria-hidden="true">
        <div className="flex h-16 items-center gap-3 border-b border-border px-4">
          <div className="vybe-skeleton h-10 w-10 rounded-full" />
          <div className="space-y-1.5">
            <div className="vybe-skeleton h-4 w-32 rounded" />
            <div className="vybe-skeleton h-3 w-24 rounded" />
          </div>
        </div>
        <div className="space-y-3 p-4">
          <div className="flex justify-start"><div className="vybe-skeleton h-11 w-2/3 max-w-[78%] rounded-2xl" /></div>
          <div className="flex justify-end"><div className="vybe-skeleton h-11 w-1/2 max-w-[78%] rounded-2xl" /></div>
          <div className="flex justify-start"><div className="vybe-skeleton h-11 w-3/5 max-w-[78%] rounded-2xl" /></div>
        </div>
      </div>
    </div>
  </div>
);
const MessagesView = dynamic(
  () => import("./views/MessagesView").then((m) => ({ default: m.MessagesView })),
  { ssr: false, loading: MessagesSkeleton }
);

// app background tokens (globals.css :root/.dark --background), mirrored onto
// the theme-color meta below; layout.tsx's static meta matches these (Round-4 C-F9)
const THEME_BG = {
  light: "#faf6f0",
  dark: "#131009",
} as const;

// browser-tab titles per view (experience view overrides once its data loads);
// also announced to AT users on view change via <main aria-label> (G1-8)
export const VIEW_TITLES: Record<string, string> = {
  discover: "Discover experiences",
  experience: "Experience",
  trips: "My trips",
  messages: "Messages",
  communities: "Communities",
  host: "Host dashboard",
  "host-create": "Create a listing",
  admin: "Admin console",
  profile: "Your profile",
  wishlist: "Wishlist",
  "not-found": "Page not found",
};

// [R62-E] branded bad-hash state: an unknown #/segment is a dead deep-link,
// not a silent redirect to discover. Mirrors app/not-found.tsx (F-5) — the
// dashed-border card, volt tile, small-caps label — adapted to the SPA shell
// so the nav/tab bars stay mounted and one button returns to discover.
function NotFoundView() {
  const navigate = useVybe((s) => s.navigate);
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-md rounded-3xl border border-dashed border-border bg-card p-10 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-volt">
          <Compass size={24} className="text-volt-ink" aria-hidden />
        </span>
        <p className="mt-4 font-display text-sm font-bold uppercase tracking-widest text-primary">
          404
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight">
          This page doesn&apos;t exist
        </h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
          The link you followed doesn&apos;t lead anywhere on VYBE. Head back to discover and find a
          better vibe.
        </p>
        <Button
          variant="flame"
          className="mt-6 w-full rounded-full"
          onClick={() => navigate({ name: "discover" })}
        >
          Back to discover
        </Button>
      </div>
    </div>
  );
}

export function VybeApp() {
  const view = useVybe((s) => s.view);
  const booted = useVybe((s) => s.booted);
  const setBooted = useVybe((s) => s.setBooted);
  const setUser = useVybe((s) => s.setUser);
  const refreshFavorites = useVybe((s) => s.refreshFavorites);
  const navigate = useVybe((s) => s.navigate);
  const userId = useVybe((s) => s.user?.id);
  const { resolvedTheme } = useTheme();

  // "Your profile" only for the signed-in user's own page; other-user
  // deep-links (profile/<id>) read "Profile"
  const viewTitle =
    view.name === "profile" && view.id && view.id !== "become-host" && view.id !== userId
      ? "Profile"
      : VIEW_TITLES[view.name] ?? "VYBE";

  // boot: adopt deep-link hash, then load session + favorites
  useEffect(() => {
    // [W1-5] password-reset deep link: /?reset=<token> opens the auth modal
    // straight into the reset step. The token is single-use, so the param is
    // stripped immediately — a refresh or shared URL can't replay it.
    const resetToken = new URLSearchParams(window.location.search).get("reset");
    if (resetToken) {
      useVybe.getState().startPasswordReset(resetToken);
      window.history.replaceState(null, "", window.location.pathname);
    }
    // [R67] email-verification deep link: /?verify=<token> opens the auth
    // modal straight into the verify step — same single-use strip as reset,
    // so a refresh or shared URL can't replay the token.
    const verifyToken = new URLSearchParams(window.location.search).get("verify");
    if (verifyToken) {
      useVybe.getState().startEmailVerify(verifyToken);
      window.history.replaceState(null, "", window.location.pathname);
    }
    useVybe.getState().syncFromHash();
    (async () => {
      try {
        const me = await get<{
          id: string; interests: string[]; isHost: boolean; role: string;
          name: string; avatarColor: string; email: string; bio: string | null;
          city: string | null; country: string | null; languages: string[];
          accountType: string; status: string; rating: number; reviewCount: number;
          responseRate: number; createdAt: string;
          // [R67] verification/welcome milestones — null = not yet; both ride
          // into setUser whole (SessionUser requires them, the login branch
          // and the navbar nudge read them)
          emailVerifiedAt: string | null; welcomeSeenAt: string | null;
        } | null>("/api/auth/me");
        if (me) {
          setUser(me);
          await refreshFavorites();
        }
      } catch {
        /* not signed in */
      } finally {
        setBooted(true);
      }
    })();
  }, [setUser, refreshFavorites, setBooted]);

  // browser back/forward between hash URLs → adopt the view (no history push)
  useEffect(() => {
    const onHashChange = () => {
      const parsed = decodeHash(window.location.hash);
      const current = useVybe.getState().view;
      // [A5-M5/R65] discover search adoption — runs BEFORE navigate() so the
      // discover target's URL inheritance writes the param the hash already
      // carries. The decoded param (absent param = "") is authoritative on
      // every external discover hashchange: same-view param edits (hand-edited
      // URL / shared link opened over the running app) AND Back/Forward into
      // search-bearing entries (a search committed from another view pushes
      // one). An absent param deliberately clears the live query: the URL is
      // the addressable truth now, so a bare #/discover renders unfiltered
      // instead of hiding a store query the URL cannot express. No loop: the
      // app's own mirror writes via history.replaceState, which never fires
      // hashchange; keystroke-level search entries are never created (replace
      // mirroring — no search-history spam).
      if (parsed.name === "discover" && (parsed.search ?? "") !== useVybe.getState().search.query) {
        useVybe.getState().setSearch({ query: parsed.search ?? "" });
      }
      if (current.name !== parsed.name || (current.id ?? "") !== (parsed.id ?? "")) {
        navigate(parsed, false);
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [navigate]);

  // per-view document title; re-applied on boot completion — Next can re-commit
  // the SSR title after hydration on cold deep-link loads, which would
  // otherwise win the race against this effect
  useEffect(() => {
    document.title = `${viewTitle} · VYBE`;
  }, [viewTitle, booted]);

  // Round-4 [C-F9]: the theme is toggled in-app (enableSystem={false}), so keep
  // <meta name="theme-color"> on the active background; layout.tsx's
  // media-scoped static metas are only the SSR default and would otherwise pin
  // the browser chrome to the OS preference
  useEffect(() => {
    if (!resolvedTheme) return;
    const color = resolvedTheme === "dark" ? THEME_BG.dark : THEME_BG.light;
    const metas = Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));
    // drop the OS-preference duplicates: the in-app toggle is authoritative now
    metas.slice(1).forEach((m) => m.remove());
    const meta = metas[0];
    if (meta) {
      meta.removeAttribute("media");
      meta.content = color;
    } else {
      const created = document.createElement("meta");
      created.name = "theme-color";
      created.content = color;
      document.head.appendChild(created);
    }
  }, [resolvedTheme]);

  const renderView = () => {
    switch (view.name) {
      case "discover":
        return <DiscoverView />;
      case "experience":
        return <ExperienceView id={view.id!} />;
      case "trips":
        return <TripsView />;
      case "messages":
        return <MessagesView conversationId={view.id} />;
      case "wishlist":
        return <WishlistView />;
      case "host":
        return <HostDashboard />;
      case "host-create":
        return <HostDashboard initialCreate />;
      case "admin":
        return <AdminDashboard />;
      case "communities":
        return <CommunitiesView />;
      case "profile":
        return <ProfileView />;
      case "not-found":
        return <NotFoundView />;
      default:
        return <DiscoverView />;
    }
  };

  if (!booted) {
    // branded boot splash: bg-background mirrors the app shell so dark mode
    // never flashes white. It renders outside <MotionConfig>, so the entrance
    // is a one-shot CSS pop (vybe-pop) instead of framer-motion.
    return (
      <div
        className="grid min-h-screen place-items-center bg-background"
        role="status"
        aria-label="Loading VYBE"
      >
        <div className="vybe-pop text-center">
          <Logo size="lg" />
          <div className="mx-auto mt-6 h-1 w-40 overflow-hidden rounded-full bg-muted">
            <div className="vybe-skeleton h-full w-full" />
          </div>
          <p className="mt-4 font-display text-sm font-bold text-muted-foreground">Finding your vibe…</p>
        </div>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col">
        {/* skip link: preventDefault keeps #main out of the hash router (R-3 N-2) */}
        <a
          href="#main"
          onClick={(e) => {
            e.preventDefault();
            const main = document.getElementById("main");
            main?.focus();
            main?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
          className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-foreground focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-background"
        >
          Skip to content
        </a>
        <Navbar />
        {/* search lives only in the header: global mobile top search (self-hides md+) */}
        <MobileTopSearch />
        <main id="main" tabIndex={-1} aria-label={viewTitle} className="flex-1">
          <AnimatePresence mode="wait">
            <motion.div
              // [R5-C-1] the messages view manages conversation sub-selection
              // internally (socket connect-once, joined rooms per activeId):
              // keying it on view.id remounted the whole component on every
              // conversation switch, tearing down the socket and refetching the
              // list. Every other view keeps the id-keyed remount (fresh fetch
              // + scroll reset per experience).
              key={view.name === "messages" ? "messages" : `${view.name}:${view.id ?? ""}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
            >
              <ErrorBoundary>{renderView()}</ErrorBoundary>
            </motion.div>
          </AnimatePresence>
        </main>
        <Footer />
        <MobileTabBar />
        <AuthModal />
        <BookingModal />
        <LegalDialogs />
        {/* [B-13/R42] app-root singleton mount (the LegalDialogs pattern) */}
        <HelpDialog />
      </div>
    </MotionConfig>
  );
}
