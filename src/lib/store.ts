"use client";

import { create } from "zustand";
import { toast } from "sonner";
import type { SessionUser } from "./types";
import { get as apiGet, post as apiPost } from "./api";

export type ViewName =
  | "discover"
  | "experience"
  | "trips"
  | "messages"
  | "communities"
  | "host"
  | "host-create"
  | "admin"
  | "profile"
  | "wishlist"
  | "not-found";

export interface View {
  name: ViewName;
  id?: string;
  // [A5-M5/R65] discover-only URL search param (?search=, already decoded by
  // decodeHash): the URL-transport half of the addressable search surface —
  // the live query stays in `search.query`. No other view gets a param.
  search?: string;
}

export interface SearchFilters {
  query: string;
  city: string;
  category: string;
  maxPrice: number;
  date: string; // ISO date or ""
  maxDuration: number | null;
  minRating: number;
  // [R48-a] hero "Who" stepper (Airbnb three-input pattern: Where/When/Who
  // — the What free-text field was removed; `query` stays for the desktop
  // palette + API contract). 0 = any party size.
  guests: number;
  sort: "trending" | "price_asc" | "price_desc" | "rating" | "newest";
}

interface VybeState {
  booted: boolean;
  user: SessionUser | null;
  authOpen: boolean;
  // [W1-5] "forgot" (email capture) and "reset" (new password, driven by a
  // single-use token) extend the same modal — the token itself rides in
  // authResetToken so the URL deep-link and the dev shortcut share one path.
  // [R67] "verify" joins the family the same way: the email-verification
  // token rides in authVerifyToken (/?verify= deep link).
  authMode: "login" | "register" | "forgot" | "reset" | "verify";
  authReason: string | null;
  authResetToken: string | null;
  // [R67] single-use email-verification token (consumed by the verify step)
  authVerifyToken: string | null;
  view: View;
  history: View[];
  bookingExpId: string | null;
  bookingSlotId: string | null;
  bookingGuests: number;
  search: SearchFilters;
  unreadNotifications: number;
  unreadMessages: number;
  favorites: string[];
  // notification deep-link targets (set by Navbar, consumed by TripsView/MessagesView)
  pendingReviewBookingId: string | null;
  pendingReminderBookingId: string | null; // [QA2-3] /trips?reminder=<id> consumer
  pendingConversationId: string | null;
  // deferred post-login action (set by requireAuth, consumed by AuthModal)
  pendingAction: (() => void) | null;

  setUser: (u: SessionUser | null) => void;
  setBooted: (b: boolean) => void;
  openAuth: (mode?: "login" | "register" | "forgot" | "reset", reason?: string | null) => void;
  closeAuth: () => void;
  /** [W1-5] open the auth modal directly on the reset step with a token
   * (from the /?reset= deep link or the dev-only forgot-password shortcut) */
  startPasswordReset: (token: string) => void;
  /** [R67] open the auth modal directly on the verify step with a single-use
   * token (from the /?verify= deep link or the dev-only register/resend
   * shortcut) — mirrors startPasswordReset exactly */
  startEmailVerify: (token: string) => void;
  navigate: (v: View, pushHistory?: boolean) => void;
  goBack: () => void;
  syncFromHash: () => View;
  logout: () => Promise<void>;
  openBooking: (expId: string, slotId?: string | null, guests?: number) => void;
  closeBooking: () => void;
  setSearch: (patch: Partial<SearchFilters>) => void;
  resetSearch: () => void;
  /** [A5-M5/R65] mirror the discover query into the URL hash (replace mode;
   * see the action body for the deliberate no-search-history decision) */
  syncSearchHash: (q: string) => void;
  setUnreadNotifications: (n: number) => void;
  setUnreadMessages: (n: number) => void;
  setFavorites: (ids: string[]) => void;
  refreshFavorites: () => Promise<void>;
  toggleFavorite: (id: string) => Promise<boolean>;
  setPendingReviewBookingId: (id: string | null) => void;
  setPendingReminderBookingId: (id: string | null) => void;
  setPendingConversationId: (id: string | null) => void;
  refreshUser: () => Promise<void>;
  requireAuth: (reason?: string | null, action?: () => void) => boolean;
  /** [R30-6] returns true when a gated action was actually replayed, so
   * callers can skip their own default navigation */
  consumePendingAction: () => boolean;
  clearPendingAction: () => void;
  /** 401 session expired mid-flight: wipe session and re-open the auth gate (J1-3) */
  handleUnauthorized: () => void;
  /** 403 suspended account: wipe session + dedicated toast (J1-3) */
  handleForbidden: () => void;
}

const defaultFilters: SearchFilters = {
  query: "",
  city: "",
  category: "",
  maxPrice: 500,
  date: "",
  maxDuration: null,
  minRating: 0,
  guests: 0,
  sort: "trending",
};

// ---------- URL hash <-> view mapping ----------

export function encodeView(v: View): string {
  switch (v.name) {
    case "experience":
      return v.id ? `#/experience/${encodeURIComponent(v.id)}` : "#/discover";
    case "messages":
      return v.id ? `#/messages/${encodeURIComponent(v.id)}` : "#/messages";
    case "profile":
      return v.id ? `#/profile/${encodeURIComponent(v.id)}` : "#/profile";
    case "trips":
      return "#/trips";
    case "communities":
      return v.id ? `#/communities/${encodeURIComponent(v.id)}` : "#/communities";
    case "host":
      return "#/host";
    case "host-create":
      return "#/host/create";
    case "admin":
      return "#/admin";
    case "wishlist":
      return "#/wishlist";
    case "not-found":
      return "#/not-found";
    case "discover":
    default:
      // [A5-M5/R65] discover is the ONE route with a query param: ?search=
      // (encodeURIComponent round-trips with decodeHash). Absent/empty search
      // stays a bare #/discover — the canonical clean URL.
      return v.search ? `#/discover?search=${encodeURIComponent(v.search)}` : "#/discover";
  }
}

export function decodeHash(hash: string): View {
  // [A5-M5/R65] the one query-string route: #/discover?search=<encoded q>. The
  // "?" is split off BEFORE the "/" grammar — every hash encodeView writes
  // escapes its dynamic parts through encodeURIComponent (which also escapes
  // "?"), so no app-written route shape ever contained a raw "?": the strip is
  // byte-compatible with every existing route. Only the discover case below
  // consumes the params; other views deliberately ignore them.
  // Known hand-edited edges (R65-N2, disclosed): "#/?search=x" hits the
  // empty-segments early return below and drops the param; a raw unencoded
  // "?" inside an id segment is now truncated where it previously produced
  // not-found. Neither shape is app-writable — both require hand-editing the
  // URL, and the second always failed navigation anyway.
  const qm = hash.indexOf("?");
  const path = qm === -1 ? hash : hash.slice(0, qm);
  const qs = qm === -1 ? "" : hash.slice(qm + 1);
  const segments = path.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (segments.length === 0) return { name: "discover" };
  const [head, second] = segments;
  switch (head) {
    case "discover": {
      // [A5-M5/R65] URLSearchParams also decodes "+" as space, which keeps
      // hand-edited ?search=foo+bar friendly; absent/empty param = pre-R65
      // behavior (plain discover).
      const q = new URLSearchParams(qs).get("search") ?? "";
      return q ? { name: "discover", search: q } : { name: "discover" };
    }
    case "experience":
      return second
        ? { name: "experience", id: decodeURIComponent(second) }
        : { name: "discover" };
    case "trips":
      return { name: "trips" };
    case "messages":
      return second
        ? { name: "messages", id: decodeURIComponent(second) }
        : { name: "messages" };
    case "communities":
      return second
        ? { name: "communities", id: decodeURIComponent(second) }
        : { name: "communities" };
    case "host":
      return second === "create" ? { name: "host-create" } : { name: "host" };
    case "admin":
      return { name: "admin" };
    case "profile":
      return second
        ? { name: "profile", id: decodeURIComponent(second) }
        : { name: "profile" };
    case "wishlist":
      return { name: "wishlist" };
    default:
      // [R62-E] a truly unknown segment is a bad deep-link, not "discover":
      // render the branded not-found view instead of silently swapping content
      // (the old default masked broken links with no feedback). Typos INSIDE a
      // known view (e.g. #/host/typo → host, #/experience with no id →
      // discover) keep their existing defaulting above.
      return { name: "not-found" };
  }
}

// writes location.hash via the history API (pushState/replaceState do NOT fire
// hashchange, which keeps the VybeApp hashchange listener loop-free)
function writeHash(v: View, mode: "push" | "replace") {
  if (typeof window === "undefined") return;
  const hash = encodeView(v);
  try {
    const url = `${window.location.pathname}${window.location.search}${hash}`;
    if (mode === "push") window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  } catch {
    /* history API unavailable (e.g. sandboxed iframe): ignore */
  }
}

// land keyboard/AT users inside the active view after a view change (G1-8):
// shared by navigate() and goBack() so both keep focus following the content
function focusMain() {
  if (typeof window === "undefined") return;
  requestAnimationFrame(() => document.getElementById("main")?.focus({ preventScroll: true }));
}

export const useVybe = create<VybeState>((set, get) => ({
  booted: false,
  user: null,
  authOpen: false,
  authMode: "login",
  authReason: null,
  authResetToken: null,
  authVerifyToken: null,
  view: { name: "discover" },
  history: [],
  bookingExpId: null,
  bookingSlotId: null,
  bookingGuests: 1,
  search: { ...defaultFilters },
  unreadNotifications: 0,
  unreadMessages: 0,
  favorites: [],
  pendingReviewBookingId: null,
  pendingReminderBookingId: null,
  pendingConversationId: null,
  pendingAction: null,

  setUser: (user) => set({ user }),
  setBooted: (booted) => set({ booted }),

  openAuth: (mode = "login", reason = null) =>
    set({ authOpen: true, authMode: mode, authReason: reason }),
  // [R67] closeAuth also drops the verify token — same single-use hygiene as
  // the reset token above it
  closeAuth: () =>
    set({ authOpen: false, authReason: null, authResetToken: null, authVerifyToken: null, pendingAction: null }),

  startPasswordReset: (token) =>
    set({ authOpen: true, authMode: "reset", authReason: null, authResetToken: token }),

  startEmailVerify: (token) =>
    set({ authOpen: true, authMode: "verify", authReason: null, authVerifyToken: token }),

  navigate: (v, pushHistory = true) => {
    const { view, history } = get();
    // [A5-M5/R65] search state survives view switches, so a discover target
    // without an explicit search inherits the live query: a logo/tab click on
    // a searched discover must not silently strip the ?search= param (same-view
    // clicks do NOT remount DiscoverView, so its debounce mirror cannot heal
    // this case — navigate is the authoritative writer here).
    const target: View =
      v.name === "discover" ? { ...v, search: (v.search ?? get().search.query) || undefined } : v;
    // [R62-E] same-view navigation (logo click while on #/discover) used to
    // pushState a duplicate entry: Back then cycled identical hashes with no
    // visible effect (the VybeApp hashchange guard suppressed the state
    // change). encodeView serializes exactly name + id (+ discover ?search=),
    // so serialize-equal views collapse to a replace — history stays clean
    // while the scroll/focus reset below still runs.
    const sameView = view.name === target.name && (view.id ?? "") === (target.id ?? "");
    const push = pushHistory && !sameView;
    set({
      view: target,
      history: push ? [...history, view].slice(-25) : history,
    });
    writeHash(target, push ? "push" : "replace");
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0 });
      // land keyboard/AT users inside the new view (A6-5): preventScroll keeps
      // the scroll reset above authoritative
      focusMain();
    }
  },

  goBack: () => {
    const { history } = get();
    let next: View;
    if (history.length === 0) {
      next = { name: "discover" };
      set({ view: next, history: [] });
    } else {
      const prev = [...history];
      next = prev.pop()!;
      set({ view: next, history: prev });
    }
    writeHash(next, "replace"); // back-navigation syncs the hash too
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0 });
      focusMain(); // focus follows content on back-navigation too (G1-8)
    }
  },

  // adopt the current location.hash as the app view (used once on mount)
  syncFromHash: () => {
    if (typeof window === "undefined") return get().view;
    const parsed = decodeHash(window.location.hash);
    // [A5-M5/R65] deep-link seed: #/discover?search= commits HERE — this runs
    // inside VybeApp's mount effect while the boot splash still holds the
    // screen (setBooted(true) only lands after /api/auth/me resolves), so the
    // query is in the store before DiscoverView's first render: the first
    // grid fetch (loadResults closes over `search`) and every store-driven
    // surface mount with q applied. Only the query is URL-addressable —
    // filters stay default on a deep link.
    set(
      parsed.name === "discover" && parsed.search
        ? { view: parsed, search: { ...get().search, query: parsed.search } }
        : { view: parsed }
    );
    writeHash(parsed, "replace"); // canonicalize (e.g. "" → #/discover; ?search= round-trips)
    return parsed;
  },

  // unified sign-out: best-effort server call, then wipe session state
  logout: async () => {
    try {
      await apiPost("/api/auth/logout");
    } catch {
      /* session may already be gone */
    }
    set({
      user: null,
      favorites: [],
      unreadNotifications: 0,
      unreadMessages: 0,
      pendingReviewBookingId: null,
      pendingReminderBookingId: null,
      pendingConversationId: null,
      view: { name: "discover" },
      history: [],
    });
    writeHash({ name: "discover" }, "replace");
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
    void get().refreshFavorites();
  },

  openBooking: (expId, slotId = null, guests = 1) =>
    set({ bookingExpId: expId, bookingSlotId: slotId, bookingGuests: guests }),
  closeBooking: () => set({ bookingExpId: null, bookingSlotId: null, bookingGuests: 1 }),

  setSearch: (patch) => set({ search: { ...get().search, ...patch } }),
  resetSearch: () => set({ search: { ...defaultFilters } }),

  // [A5-M5/R65] discover-search URL mirroring — REPLACE semantics: a pushState
  // per keystroke would spam history and make Back useless, so back/forward
  // BETWEEN keystroke-level search hashes is deliberately NOT implemented;
  // addressability = shareable URL + deep-link boot + live mirroring. Empty q
  // → bare #/discover (canonical clean URL). Guarded to the discover route —
  // off-discover there is no search param, and writeHash would clobber the
  // active route's hash. Loop-free by design: writeHash uses the history API,
  // which never fires hashchange.
  syncSearchHash: (q) => {
    if (get().view.name !== "discover") return;
    writeHash(q ? { name: "discover", search: q } : { name: "discover" }, "replace");
  },

  setUnreadNotifications: (n) => set({ unreadNotifications: n }),
  setUnreadMessages: (n) => set({ unreadMessages: n }),
  setFavorites: (ids) => set({ favorites: ids }),

  // re-sync favorites with the server (after login, logout, or session change)
  refreshFavorites: async () => {
    try {
      const favs = await apiGet<{ id: string }[]>("/api/favorites");
      set({ favorites: favs.map((f) => f.id) });
    } catch {
      set({ favorites: [] });
    }
  },

  // optimistic toggle reconciled with the server's authoritative state
  toggleFavorite: async (id) => {
    const { favorites } = get();
    const wasFav = favorites.includes(id);
    set({
      favorites: wasFav
        ? favorites.filter((f) => f !== id)
        : [...favorites, id],
    });
    try {
      const res = await apiPost<{ favorited: boolean }>("/api/favorites", {
        experienceId: id,
      });
      set((state) => ({
        favorites: res.favorited
          ? state.favorites.includes(id)
            ? state.favorites
            : [...state.favorites, id]
          : state.favorites.filter((f) => f !== id),
      }));
      return res.favorited;
    } catch (e) {
      // rollback to the pre-toggle state
      set({
        favorites: wasFav
          ? [...new Set([...get().favorites, id])]
          : get().favorites.filter((f) => f !== id),
      });
      throw e;
    }
  },

  setPendingReviewBookingId: (id) => set({ pendingReviewBookingId: id }),
  setPendingReminderBookingId: (id) => set({ pendingReminderBookingId: id }),
  setPendingConversationId: (id) => set({ pendingConversationId: id }),

  refreshUser: async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) set({ user: json.data });
      else set({ user: null });
    } catch {
      /* offline */
    }
  },

  // auth gate: if signed in, the gated call runs; otherwise store the caller's
  // continuation so AuthModal can replay it right after login (J1-2)
  requireAuth: (reason = null, action) => {
    if (get().user) return true;
    set({ pendingAction: action ?? null });
    get().openAuth("login", reason);
    return false;
  },

  // run + clear the deferred post-login action (inside try/catch: a failing
  // thunk must never break the login flow)
  consumePendingAction: () => {
    const { pendingAction } = get();
    if (!pendingAction) return false;
    set({ pendingAction: null });
    try {
      pendingAction();
    } catch (e) {
      console.error("VYBE: pending auth action failed", e);
    }
    return true;
  },

  clearPendingAction: () => set({ pendingAction: null }),

  // 401 → session expired/revoked mid-flight: drop the stale session and re-open
  // the auth gate once (api.ts guards against parallel/looping calls)
  handleUnauthorized: () => {
    if (!get().user) return; // already signed out: nothing to recover
    set({
      user: null,
      favorites: [],
      unreadNotifications: 0,
      unreadMessages: 0,
      pendingReviewBookingId: null,
      pendingReminderBookingId: null,
      pendingConversationId: null,
    });
    get().openAuth("login", "Please sign in to continue");
  },

  // 403 suspended account: drop the session and tell the user why, no auth
  // modal (they cannot sign back in with a suspended account)
  handleForbidden: () => {
    const wasSignedIn = !!get().user;
    set({
      user: null,
      favorites: [],
      unreadNotifications: 0,
      unreadMessages: 0,
      pendingReviewBookingId: null,
      pendingReminderBookingId: null,
      pendingConversationId: null,
    });
    if (wasSignedIn) toast.error("Your account is suspended");
  },
}));
