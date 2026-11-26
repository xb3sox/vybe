"use client";

import { useEffect, useRef, useState, useCallback, useLayoutEffect } from "react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  Search, Bell, Moon, Sun, Compass, Users, Ticket, MessageCircle, LayoutDashboard,
  Heart, LogOut, ShieldCheck, Store, Settings, Plus, Menu, MapPin, Tag,
  BadgeCheck, CalendarCheck2, CalendarX2, Megaphone, Star, Wallet, AlarmClock,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Logo, Avatar } from "./Brand";
import { SearchBar } from "./SearchBar";
import { VerifyEmailNotice } from "./VerifyEmailNotice";
import { useVybe } from "@/lib/store";
import { get, patch } from "@/lib/api";
import { CATEGORIES, CITIES, NOTIFICATIONS_PAGE_SIZE } from "@/lib/constants";
import type { ExperienceDTO, NotificationDTO } from "@/lib/types";
import { relativeTime, CountBadge, formatPrice, scrollToId, scrollExploreWhenReady } from "./bits";
import { cn } from "@/lib/utils";

// [R51-W3/R54] iso layout-effect alias (house idiom): the poll-reset guard's
// ref mirror below syncs on every commit before paint; the window guard
// keeps SSR clean (useLayoutEffect warns when server-rendered).
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// notification type → lucide icon (replaces the old emoji map)
const NOTIFICATION_ICONS: Record<string, React.ComponentType<{ size?: number }>> = {
  BOOKING_CONFIRMED: CalendarCheck2,
  BOOKING_CANCELED: CalendarX2,
  BOOKING_AMENDED: UsersRound, // [B-9] party-size amendment
  NEW_BOOKING: Megaphone,
  REVIEW_RECEIVED: Star,
  MESSAGE: MessageCircle,
  PAYOUT: Wallet,
  COMPLETION: BadgeCheck,
  REMINDER: AlarmClock, // [B-3/R33] pre-event reminders
  COMMUNITY: Users, // [B-4/R41] new community posts
};

export function Navbar() {
  // per-field selectors keep re-renders scoped to what each part actually uses
  const user = useVybe((s) => s.user);
  const view = useVybe((s) => s.view);
  const navigate = useVybe((s) => s.navigate);
  const requireAuth = useVybe((s) => s.requireAuth);
  const openAuth = useVybe((s) => s.openAuth);
  const logout = useVybe((s) => s.logout);
  const resetSearch = useVybe((s) => s.resetSearch);
  const favorites = useVybe((s) => s.favorites);
  const unreadMessages = useVybe((s) => s.unreadMessages);
  const { theme, setTheme } = useTheme();

  const handleLogout = async () => {
    await logout();
    resetSearch();
    toast.success("Signed out, see you soon");
  };

  // keep the messages badge fresh (real unread counts from the server)
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const load = async () => {
      try {
        const convos = await get<{ unread: number }[]>("/api/conversations");
        if (cancelled) return;
        // Round-4 [E-F3]: skip the store write when unchanged: unselectorized
        // subscribers would re-render on every 25s poll otherwise
        const total = convos.reduce((s, c) => s + (c.unread || 0), 0);
        if (useVybe.getState().unreadMessages !== total) {
          useVybe.getState().setUnreadMessages(total);
        }
      } catch { /* signed out mid-poll */ }
    };
    void load(); // immediate first load
    const t = setInterval(() => {
      if (document.hidden) return; // skip network churn while the tab is hidden (A6-17)
      void load();
    }, 25000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [user]);

  const isActive = (name: string) => view.name === name;

  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-lg supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6">
        {/* [R23] compact logo below sm keeps Sign in + Join VYBE + both 44px
            controls inside 390px once Sign in became always-visible */}
        <span className="sm:hidden">
          <Logo size="sm" onClick={() => navigate({ name: "discover" })} />
        </span>
        <span className="hidden sm:inline-flex">
          <Logo onClick={() => navigate({ name: "discover" })} />
        </span>

        {/* search: desktop instant suggestions (mobile keeps MobileTopSearch).
            R45: hidden on discover — the hero SearchBar owns search there (the
            same rule the mobile MobileSearchJump already follows), so the
            landing's top band carries ONE search, not two. */}
        {view.name !== "discover" && <DesktopSearch />}

        <nav className="ms-auto hidden items-center gap-1 lg:flex" aria-label="Main navigation">
          {/* R29: text-only pills (Linear/Airbnb pattern) — icon+label pairs on
              every nav item was visual noise; icons stay in the mobile sheet
              and tab bar where they carry scanning weight */}
          <NavIcon label="Discover" active={isActive("discover")} onClick={() => navigate({ name: "discover" })} />
          {/* [R23] guest browsing is now read-only public: no login wall on nav */}
          <NavIcon label="Communities" active={isActive("communities")} onClick={() => navigate({ name: "communities" })} />
          <NavIcon label="Trips" active={isActive("trips")} onClick={() => { if (user) navigate({ name: "trips" }); else requireAuth("Sign in to see your bookings", () => navigate({ name: "trips" })); }} />
          <NavIcon label="Messages" active={isActive("messages")} onClick={() => { if (user) navigate({ name: "messages" }); else requireAuth("Sign in to message hosts", () => navigate({ name: "messages" })); }} badge={unreadMessages} />
          {/* [R46] wishlist reachability: the view was reachable only via the
              avatar dropdown and deep in the mobile sheet — give the primary
              row a surface. Text-only like its siblings (R29 grammar; the heart
              icon lives where icons carry weight: sheet + dropdown). Signed-out
              follows the Trips/Messages gate, same reason string as the sheet's
              wishlist row, so requireAuth replays the navigation post-login. */}
          <NavIcon label="Wishlist" active={isActive("wishlist")} onClick={() => { if (user) navigate({ name: "wishlist" }); else requireAuth("Sign in to view your wishlist", () => navigate({ name: "wishlist" })); }} />
        </nav>

        <div className="ms-auto flex items-center gap-1.5 lg:ms-2">
          {/* [R23] mobile search entry: on discover the hero SearchBar owns
              search, so this scrolls to it and focuses the input — previously
              search was unreachable once the visitor scrolled past the hero */}
          <MobileSearchJump />
          <MobileMenu />

          <Button
            variant="ghost" size="icon" aria-label="Toggle theme"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="h-11 w-11 rounded-full hidden lg:inline-flex"
          >
            {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
          </Button>

          {user && <NotificationBell />}

          {/* [R67] quiet unverified-email nudge — the header control row is
              where bell + avatar live on BOTH desktop and mobile (the bell has
              no responsive carve-out and the mobile sheet carries no bell), so
              this one mount after the bell, before the avatar, covers every
              viewport; it renders nothing once the email is verified */}
          {user && <VerifyEmailNotice />}

          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="grid h-11 w-11 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  aria-label="Account menu"
                >
                  <Avatar name={user.name} color={user.avatarColor} size={36} ring={true} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="min-w-0">
                  <div className="min-w-0 truncate text-sm font-bold">{user.name}</div>
                  <div className="min-w-0 truncate text-xs font-normal text-muted-foreground">{user.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate({ name: "profile" })}>
                  <Settings size={15} /> Profile & interests
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate({ name: "wishlist" })}>
                  <Heart size={15} /> Wishlist {favorites.length > 0 && <span className="ms-auto text-xs text-muted-foreground">{favorites.length}</span>}
                </DropdownMenuItem>
                {user.isHost ? (
                  <DropdownMenuItem onClick={() => navigate({ name: "host" })}>
                    <LayoutDashboard size={15} /> {user.accountType === "BUSINESS" ? "Business dashboard" : "Host dashboard"}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onClick={() => navigate({ name: "profile", id: "become-host" })}>
                    <Store size={15} /> Become a host
                  </DropdownMenuItem>
                )}
                {user.role === "ADMIN" && (
                  <DropdownMenuItem onClick={() => navigate({ name: "admin" })}>
                    <ShieldCheck size={15} /> Admin console
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
                  <LogOut size={15} /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <div className="flex items-center gap-1">
              {/* [R23] Sign in no longer hidden <640px — mobile-first markets
                  (the city list is Gulf-heavy) were sign-in-less in the header.
                  Compact paddings keep both buttons inside 390px. */}
              <Button variant="ghost" onClick={() => openAuth("login")} className="rounded-full px-2 text-sm sm:px-4">
                Sign in
              </Button>
              <Button variant="flame" onClick={() => openAuth("register")} className="rounded-full px-2.5 text-sm sm:px-4">
                Join VYBE
              </Button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

// ---------- desktop instant search (shadcn Command + Popover) ----------

// [P1-c] scrollExploreWhenReady (the hunt-for-#explore submit contract) moved
// to the shared bits primitives — the canonical SearchBar needs the exact same
// behavior, so one implementation serves both surfaces.

function DesktopSearch() {
  const view = useVybe((s) => s.view);
  const navigate = useVybe((s) => s.navigate);
  const setSearch = useVybe((s) => s.setSearch);

  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<ExperienceDTO[]>([]);
  const [searching, setSearching] = useState(false);
  const seqRef = useRef(0); // guards against stale suggestion responses overwriting fresh ones
  const anchorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // debounced (250ms) server suggestions: only while the popover is open and a
  // query exists; the seq ref discards responses that lost the race
  useEffect(() => {
    const trimmed = q.trim();
    if (!open || trimmed.length < 1) {
      setSearching(false);
      if (trimmed.length < 1) setResults([]);
      return;
    }
    const seq = ++seqRef.current; // claim this run's slot: older in-flight responses go stale
    let cancelled = false; // closure flag for cleanup (no ref mutation → lint-clean)
    const t = setTimeout(() => {
      setSearching(true);
      get<ExperienceDTO[]>(`/api/experiences?q=${encodeURIComponent(trimmed)}&limit=5`)
        .then((data) => {
          if (cancelled || seq !== seqRef.current) return;
          setResults(data);
          setSearching(false);
        })
        .catch(() => {
          if (cancelled || seq !== seqRef.current) return;
          setResults([]);
          setSearching(false);
        });
    }, 250);
    return () => {
      clearTimeout(t);
      cancelled = true;
    };
  }, [q, open]);

  const closeAndBlur = () => {
    setOpen(false);
    inputRef.current?.blur();
  };

  // full search: identical behavior to the old form submit (default history push)
  const runFullSearch = (value: string) => {
    const v = value.trim();
    if (!v) return;
    setSearch({ query: v });
    if (view.name !== "discover") navigate({ name: "discover" });
    closeAndBlur();
    // [R23] mirror the hero submit: the grid updates far below the fold, so
    // bring the results into view instead of updating silently off-screen.
    scrollExploreWhenReady();
  };

  const selectExperience = (id: string) => {
    closeAndBlur();
    navigate({ name: "experience", id });
  };

  const selectCity = (city: string) => {
    closeAndBlur();
    setSearch({ city });
    if (view.name !== "discover") navigate({ name: "discover" });
    // [R36/QA2-1] R23 search-commit contract: city selection is a search
    // commit too — bring the results into view like runFullSearch does
    scrollExploreWhenReady();
  };

  const selectCategory = (key: string) => {
    closeAndBlur();
    setSearch({ category: key });
    if (view.name !== "discover") navigate({ name: "discover" });
    // [R36/QA2-1] same R23 contract as selectCity
    scrollExploreWhenReady();
  };

  const term = q.trim();
  const matchedCities = CITIES.filter((c) => c.toLowerCase().includes(term.toLowerCase())).slice(0, 4);
  const matchedCategories = CATEGORIES.filter((c) => c.label.toLowerCase().includes(term.toLowerCase())).slice(0, 4);

  // one cmdk root spans the header pill (input) and the portal'd results list:
  // React context flows through the Popover portal, so arrows/Enter on the input
  // drive the suggestions (the full-search row is first → plain Enter searches)
  return (
    <div role="search" aria-label="Search experiences" className="ms-4 hidden flex-1 md:block">
      <Command shouldFilter={false} className="w-full overflow-visible bg-transparent">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverAnchor asChild>
            <div
              ref={anchorRef}
              onClick={() => inputRef.current?.focus()}
              className="flex w-full max-w-xl cursor-text items-center gap-2 rounded-full border border-input bg-card px-4 py-2 transition focus-within:ring-2 focus-within:ring-primary/40 [&_[data-slot=command-input-wrapper]]:h-auto [&_[data-slot=command-input-wrapper]]:flex-1 [&_[data-slot=command-input-wrapper]]:border-0 [&_[data-slot=command-input-wrapper]]:px-0"
            >
              <CommandInput
                ref={inputRef}
                value={q}
                onValueChange={(v) => { setQ(v); setOpen(true); }}
                onFocus={() => setOpen(true)}
                placeholder="Search experiences, cities, vibes…"
                aria-label="Search experiences"
                className="h-7 flex-1 px-0 py-0"
              />
              {/* R44 (Airbnb chrome restraint): the in-pill submit is a neutral
                  icon button, not a second flame CTA — the header stays chrome,
                  color stays on the hero CTA and the heart. Behavior (disabled
                  when blank, runFullSearch) is untouched. [R36/QA3-6] the
                  ::before hit area keeps the 44px target in the ~46px pill. */}
              <Button
                size="icon"
                type="button"
                variant="ghost"
                onClick={() => runFullSearch(q)}
                disabled={!q.trim()} // [R23] blank submit was a silent no-op — say so
                aria-label="Search"
                className="relative size-7 shrink-0 rounded-full text-muted-foreground hover:bg-accent hover:text-foreground before:absolute before:-inset-y-2 before:-inset-x-2 before:rounded-full before:content-['']"
              >
                <Search size={14} aria-hidden />
              </Button>
            </div>
          </PopoverAnchor>
          <PopoverContent
            align="start"
            sideOffset={8}
            onOpenAutoFocus={(e) => e.preventDefault()} // keep focus on the header input
            onCloseAutoFocus={(e) => e.preventDefault()}
            onInteractOutside={(e) => {
              if (anchorRef.current?.contains(e.target as Node)) e.preventDefault();
            }}
            onFocusOutside={(e) => {
              if (anchorRef.current?.contains(e.target as Node)) e.preventDefault();
            }}
            className="w-(--radix-popper-anchor-width) min-w-80 rounded-2xl p-0"
          >
            <CommandList className="max-h-80 vybe-scroll">
              {term.length > 0 && (
                <CommandGroup heading="Search">
                  <CommandItem value="query" onSelect={() => runFullSearch(term)}>
                    <Search size={16} />
                    <span className="truncate">Search for “{term}”</span>
                  </CommandItem>
                </CommandGroup>
              )}
              {searching && (
                <div role="status" className="px-3 py-2 text-sm text-muted-foreground">Searching…</div>
              )}
              {!searching && results.length > 0 && (
                <CommandGroup heading="Experiences">
                  {results.map((exp) => (
                    <CommandItem key={exp.id} value={`exp-${exp.id}`} onSelect={() => selectExperience(exp.id)}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{exp.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{exp.city} · {formatPrice(exp.price)}</span>
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {matchedCities.length > 0 && (
                <CommandGroup heading="Cities">
                  {matchedCities.map((city) => (
                    <CommandItem key={city} value={`city-${city}`} onSelect={() => selectCity(city)}>
                      <MapPin size={16} />
                      <span className="truncate">{city}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {matchedCategories.length > 0 && (
                <CommandGroup heading="Categories">
                  {matchedCategories.map((cat) => (
                    <CommandItem key={cat.key} value={`cat-${cat.key}`} onSelect={() => selectCategory(cat.key)}>
                      <Tag size={16} />
                      <span className="truncate">{cat.label}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </PopoverContent>
        </Popover>
      </Command>
    </div>
  );
}

// ---------- mobile sheet menu (hamburger, lg:hidden) ----------

function MobileMenu() {
  const user = useVybe((s) => s.user);
  const view = useVybe((s) => s.view);
  const navigate = useVybe((s) => s.navigate);
  const requireAuth = useVybe((s) => s.requireAuth);
  const openAuth = useVybe((s) => s.openAuth);
  const logout = useVybe((s) => s.logout);
  const resetSearch = useVybe((s) => s.resetSearch);
  const favorites = useVybe((s) => s.favorites);
  const { resolvedTheme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);

  const isActive = (name: string) => view.name === name;

  // every menu action closes the sheet first (auth modal opens over a closed sheet)
  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  // same gating pattern as MobileTabBar: signed-out → requireAuth with a reason,
  // post-login continuation replays the navigation (store.pendingAction)
  const gated = (reason: string, fn: () => void) => () =>
    run(() => {
      if (user) fn();
      else requireAuth(reason, fn);
    });

  const handleLogout = async () => {
    setOpen(false);
    await logout();
    resetSearch();
    toast.success("Signed out, see you soon");
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Open menu" className="h-11 w-11 rounded-full lg:hidden">
          <Menu size={18} />
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-72">
        <SheetTitle className="sr-only">Menu</SheetTitle>
        {/* a11y: Radix warns when a Sheet has no Description: sr-only satisfies it */}
        <SheetDescription className="sr-only">Site navigation and account menu</SheetDescription>

        <div className="vybe-scroll flex-1 overflow-y-auto px-3 py-4">
          <div className="flex flex-col gap-5">
            {/* [R45-D2] no Explore section here: the fixed bottom tab bar
                owns the four primary destinations on phones (same icons, same
                badges) — the sheet slimmed to its unique cargo: account, host,
                admin, settings */}
            <MenuSection label="Personal">
              <MenuRow icon={Heart} label="Wishlist" active={isActive("wishlist")} onClick={gated("Sign in to view your wishlist", () => navigate({ name: "wishlist" }))}>
                {favorites.length > 0 && <span className="text-xs text-muted-foreground">{favorites.length}</span>}
              </MenuRow>
              <MenuRow
                icon={Settings}
                label="Profile & interests"
                active={view.name === "profile" && view.id !== "become-host"}
                onClick={gated("Sign in to view your profile", () => navigate({ name: "profile" }))}
              />
            </MenuSection>

            <MenuSection label="Host">
              {user?.isHost ? (
                <>
                  <MenuRow
                    icon={LayoutDashboard}
                    label={user.accountType === "BUSINESS" ? "Business dashboard" : "Host dashboard"}
                    active={isActive("host")}
                    onClick={() => run(() => navigate({ name: "host" }))}
                  />
                  <MenuRow
                    icon={Plus}
                    label="Create an experience"
                    active={isActive("host-create")}
                    onClick={() => run(() => navigate({ name: "host-create" }))}
                  />
                </>
              ) : (
                <MenuRow
                  icon={Store}
                  label="Become a host"
                  active={view.name === "profile" && view.id === "become-host"}
                  onClick={gated("Sign in to become a host", () => navigate({ name: "profile", id: "become-host" }))}
                />
              )}
            </MenuSection>

            {user?.role === "ADMIN" && (
              <MenuSection label="Admin">
                <MenuRow icon={ShieldCheck} label="Admin console" active={isActive("admin")} onClick={() => run(() => navigate({ name: "admin" }))} />
              </MenuSection>
            )}

            <MenuSection label="Settings">
              {/* theme toggle lives here on mobile (in-header one is desktop-only);
                  sheet stays open so the user can see the change and toggle back */}
              <MenuRow
                icon={resolvedTheme === "dark" ? Sun : Moon}
                label={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              />
            </MenuSection>
          </div>
        </div>

        <div className="flex flex-col gap-2 border-t border-border p-3">
          {user ? (
            <Button
              variant="ghost"
              onClick={handleLogout}
              className="w-full justify-start gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <LogOut size={17} /> Sign out
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => run(() => openAuth("login"))} className="w-full rounded-xl text-sm font-semibold">
                Sign in
              </Button>
              <Button variant="flame" onClick={() => run(() => openAuth("register"))} className="w-full rounded-xl text-sm font-semibold">
                Join VYBE
              </Button>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function MenuSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="px-3 pb-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

function MenuRow({
  icon: Icon,
  label,
  active,
  onClick,
  children,
  ariaLabel,
}: {
  icon: React.ComponentType<{ size?: number }>;
  label: string;
  active?: boolean;
  onClick: () => void;
  children?: React.ReactNode;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-current={active ? "page" : undefined}
      className={cn(
        // R20: py-3 keeps sheet rows at a 44px touch target on mobile
        "flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
      )}
    >
      <Icon size={17} />
      <span className="min-w-0 flex-1 truncate text-start">{label}</span>
      {children}
    </button>
  );
}

function NavIcon({
  label,
  active,
  onClick,
  badge,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  badge?: number;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "relative flex items-center gap-2 rounded-full px-3.5 py-2.5 text-sm font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
      )}
      aria-current={active ? "page" : undefined}
    >
      {label}
      {/* [R36] absolute badge (MobileTabBar pattern): the inline version
          resized the pill ~26px whenever unread loaded/cleared — entering
          Messages marks read, so the whole desktop nav row visibly shuffled.
          Absolute keeps the pill width constant; badge floats on the corner. */}
      {badge !== undefined && badge > 0 && (
        <CountBadge count={badge} className="absolute -end-1.5 -top-1.5" />
      )}
    </button>
  );
}

function NotificationBell() {
  const unreadNotifications = useVybe((s) => s.unreadNotifications);
  const setUnreadNotifications = useVybe((s) => s.setUnreadNotifications);
  const navigate = useVybe((s) => s.navigate);
  const setPendingReviewBookingId = useVybe((s) => s.setPendingReviewBookingId);
  const setPendingReminderBookingId = useVybe((s) => s.setPendingReminderBookingId);
  const setPendingConversationId = useVybe((s) => s.setPendingConversationId);
  const [open, setOpen] = useState(false);
  // [B-16/R51] server keyset cursor (null = exhausted) + the load-older busy
  // flag; the open-fetch / 25s poll flow stays page-1 as-is (first 30).
  // [R55/R54-W2] items+cursor collapsed into ONE state object: the poll
  // guard now decides keep-vs-reset inside the functional setList updater
  // (freshest length — React applies any racing loadOlder append ahead of it
  // in queue order), and every write pairs items with its cursor in a single
  // update, so no cross-paired items/cursor combination can commit (also
  // folds [R54-N4]: an open-fetch racing loadOlder can no longer leave the
  // registered mid-list gap).
  const [list, setList] = useState<{ items: NotificationDTO[]; nextCursor: string | null }>({
    items: [],
    nextCursor: null,
  });
  const [loadingOlder, setLoadingOlder] = useState(false);
  // stable aliases keep the render body + handlers below unchanged
  const items = list.items;
  const nextCursor = list.nextCursor;

  // [R51-W3/R54] poll-reset guard needs a live `open` read without breaking
  // load's stable identity (an `open` dep would re-arm the 25s interval and
  // re-fire the mount fetch on every bell toggle — the mirror exists for
  // exactly this). [R55/R54-W2] the mirror now carries ONLY `open`: the
  // deep-list length test moved into the setList updater, closing the sub-ms
  // ref-lag window where a guarded poll continuation landing between
  // loadOlder's setState and this mirror's re-sync could read a stale
  // len === NOTIFICATIONS_PAGE_SIZE and fire a page-1 reset (self-healing
  // later). The commit-synced `open` has the same recency a dep-closure
  // read would — both are as-of-last-commit — with zero re-arm side effects.
  const listStateRef = useRef({ open: false });
  useIsoLayoutEffect(() => {
    listStateRef.current = { open };
  });

  const load = useCallback(async (opts?: { keepDeepList?: boolean }) => {
    try {
      const data = await get<{
        notifications: NotificationDTO[];
        unread: number;
        nextCursor?: string | null;
      }>("/api/notifications");
      // [R51-W3/R54] guard skips the page-1 reset while the popover is open
      // with appended older rows — unread still syncs below; list+cursor stay
      // consistent with the appended view; the next closed-state poll resets
      // both (reopen fetch and closed-state polls reset freely)
      //
      // [R55/R54-W2] the keep-vs-reset decision is computed from the
      // FRESHEST state, inside the functional updater: `open` via the
      // commit-synced mirror, the deep-list test on prev.items.length — React
      // applies a racing loadOlder append ahead of this update in queue
      // order, so the sub-ms ref-lag read (stale len === 30 → wrong page-1
      // reset, last-write-wins, self-healing later) can't fire. Returning prev
      // unchanged IS the keep branch (React bails out — same no-op as the old
      // skip); the reset branch writes items+cursor in ONE update
      // ([B-16/R51] carried forward: the page-1 refresh carries the cursor so
      // list and cursor stay internally consistent).
      const wantKeep = !!opts?.keepDeepList && listStateRef.current.open;
      setList((prev) =>
        wantKeep && prev.items.length > NOTIFICATIONS_PAGE_SIZE
          ? prev
          : { items: data.notifications, nextCursor: data.nextCursor ?? null },
      );
      // Round-4 [E-F3]: short-circuit unchanged counts so unselectorized
      // subscribers don't re-render on every 25s poll
      if (useVybe.getState().unreadNotifications !== data.unread) {
        setUnreadNotifications(data.unread);
      }
    } catch { /* signed out */ }
  }, [setUnreadNotifications]);

  // [B-16/R51] keyset append: fetch the next 30 older rows behind the cursor
  // the server handed back. The dedupe is belt-and-braces against a poll
  // racing this click (keyset pages never overlap by construction).
  const loadOlder = async () => {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const data = await get<{
        notifications: NotificationDTO[];
        unread: number;
        nextCursor?: string | null;
      }>(`/api/notifications?cursor=${encodeURIComponent(nextCursor)}`);
      // [R55/R54-N4] fold: append + cursor advance in ONE functional update,
      // and only if the list was not re-based while this fetch was in flight.
      // An open-fetch / unguarded-poll reset landing first rewrites
      // prev.nextCursor, so the fetched page no longer follows the current
      // tail — appending it would skip rows (the registered mid-list gap).
      // Cursor equality is the exact validity predicate: same boundary =>
      // the fetched page is still the correct successor (append, dedupe
      // belt-and-braces as before); different boundary => drop the page and
      // keep prev intact — the footer is still there, the next click re-pages
      // from the fresh boundary.
      setList((prev) => {
        if (prev.nextCursor !== nextCursor) return prev;
        const seen = new Set(prev.items.map((n) => n.id));
        return {
          items: [...prev.items, ...data.notifications.filter((n) => !seen.has(n.id))],
          nextCursor: data.nextCursor ?? null,
        };
      });
    } catch (e) {
      // sonner pattern: the 25s poll would otherwise silently swallow this
      toast.error(e instanceof Error ? e.message : "Couldn't load older notifications");
    } finally {
      setLoadingOlder(false);
    }
  };

  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(() => {
      if (document.hidden) return; // skip network churn while the tab is hidden (A6-17)
      // [R51-W3/R54] guarded: a poll landing mid-scroll must not wipe the
      // appended older rows while the popover is open with them
      void load({ keepDeepList: true });
    }, 25000);
    // [B-4/R41] RETURN loop: the 25s poll skips while hidden, so a tab idle in
    // the background would only refresh up to 25s late — catch up with one
    // refresh the moment the tab comes back (AdminDashboard E-F4 pattern)
    const onVisible = () => {
      // [R51-W3/R54] guarded catch-up, same keepDeepList semantics as the poll
      if (!document.hidden) void load({ keepDeepList: true });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const markAll = async () => {
    try {
      const { unread } = await patch<{ unread: number }>("/api/notifications", {});
      setUnreadNotifications(unread);
      // [R55] read-flag flip on the combined list state (cursor preserved)
      setList((prev) => ({ ...prev, items: prev.items.map((n) => ({ ...n, read: true })) }));
    } catch {
      // [R36/QA3-9] silent failure hid real errors; the count only refreshes
      // on the next 25s poll, so say it out loud
      toast.error("Couldn't mark all read");
    }
  };

  const openNotification = async (n: NotificationDTO) => {
    // mark this one read
    if (!n.read) {
      // [R55] read-flag flip on the combined list state (cursor preserved)
      setList((prev) => ({ ...prev, items: prev.items.map((x) => (x.id === n.id ? { ...x, read: true } : x)) }));
      setUnreadNotifications(Math.max(0, unreadNotifications - 1));
      patch("/api/notifications", { id: n.id }).catch(() => {});
    }
    // navigate to the notification's destination (SPA view mapping)
    const link = n.link ?? "";
    if (!n.link) {
      // [R36/QA2-5] link-less notifications (e.g. ADMIN rows) have no
      // destination: surface the update itself instead of the misleading
      // "no longer available" line
      toast(n.title || "Update");
    } else if (link.startsWith("/trips?review=")) {
      // deep-link into the review composer for this booking
      navigate({ name: "trips" });
      setPendingReviewBookingId(link.split("review=")[1] || null);
    } else if (link.startsWith("/trips?reminder=")) {
      // [QA2-3] deep-link into Trips pinned on the reminder's booking (was
      // falling through to the generic /trips branch and dropping the id)
      navigate({ name: "trips" });
      setPendingReminderBookingId(link.split("reminder=")[1] || null);
    } else if (link.startsWith("/trips")) {
      navigate({ name: "trips" });
    } else if (link.startsWith("/conversations/")) {
      // deep-link into a specific conversation
      navigate({ name: "messages" });
      setPendingConversationId(link.split("/")[2] || null);
    } else if (link.startsWith("/communities/")) {
      // [B-4/R41] deep-link into the community feed (COMMUNITY rows)
      navigate({ name: "communities", id: link.split("/")[2] });
    } else if (link.startsWith("/messages")) {
      navigate({ name: "messages" });
    } else if (link.startsWith("/experience/")) {
      navigate({ name: "experience", id: link.split("/")[2] });
    } else if (link.startsWith("/host")) {
      navigate({ name: "host" });
    } else {
      // unknown or removed destination: the item is already marked read, so
      // tell the user instead of silently doing nothing
      toast("This item is no longer available.");
    }
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) load(); }}>
      <PopoverTrigger asChild>
        <button
          className="relative grid h-11 w-11 place-items-center rounded-full transition hover:bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          aria-label={`Notifications${unreadNotifications ? ` (${unreadNotifications} unread)` : ""}`}
        >
          <Bell size={18} />
          {unreadNotifications > 0 && (
            <CountBadge count={unreadNotifications} className="absolute end-1.5 top-1.5" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 max-w-[92vw] p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h3 className="font-display font-bold">Notifications</h3>
          {unreadNotifications > 0 && (
            <button
              onClick={markAll}
              className="relative rounded text-xs font-semibold text-link hover:underline outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 after:absolute after:-inset-3.5 after:rounded-md after:content-['']"
            >
              Mark all read
            </button>
          )}
        </div>
        <div className="vybe-scroll max-h-96 overflow-y-auto">
          {items.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-muted-foreground">
              <Bell size={28} className="mx-auto mb-2 opacity-30" />
              No notifications yet. Book something fun!
            </div>
          ) : (
            items.map((n) => {
              const NotificationIcon = NOTIFICATION_ICONS[n.type] ?? Bell;
              return (
                <button
                  key={n.id}
                  onClick={() => openNotification(n)}
                  className={cn("flex w-full gap-3 border-b border-border/60 px-4 py-3 text-start transition hover:bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:ring-offset-0", !n.read && "bg-accent/40")}
                >
                  <span className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground" aria-hidden>
                    <NotificationIcon size={15} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold leading-snug">{n.title}</p>
                    {n.body && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.body}</p>}
                    <p className="mt-1 text-[11px] text-muted-foreground">{relativeTime(n.createdAt)}</p>
                  </div>
                  {!n.read && <span className="ms-auto mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden />}
                </button>
              );
            })
          )}
          {/* [B-16/R51] quiet keyset footer — lives INSIDE the scroll container
              so the capped max-h-96 panel keeps its height (the footer scrolls
              with the rows); hidden when the server says the list is
              exhausted (nextCursor null) */}
          {nextCursor && (
            <div className="p-3">
              <Button
                variant="outline"
                className="min-h-11 w-full rounded-full"
                onClick={() => void loadOlder()}
                disabled={loadingOlder}
              >
                {loadingOlder ? "Loading older notifications…" : "Load older notifications"}
              </Button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ---------- mobile search jump (R23) ----------

// [R45-D7] discover-only: on SEARCH_VIEWS the MobileTopSearch bar already
// owns mobile search, and everywhere else this button yanked the user off
// their page to discover (with the #hero-search scroll silently no-oping —
// the anchor does not exist off-discover). On discover it stays: the hero
// SearchBar owns search, and scrolling back to it was unreachable once the
// visitor scrolled past it (the mobile tab bar has no search slot).
function MobileSearchJump() {
  const viewName = useVybe((s) => s.view.name);
  const go = () => {
    scrollToId("hero-search");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(
      // [R48-a] the What text input is gone (Airbnb Where/When/Who pattern) —
      // focus the form's first focusable control (the Where trigger) instead.
      () =>
        document
          .querySelector<HTMLElement>("#hero-search button, #hero-search input")
          ?.focus({ preventScroll: true }),
      reduced ? 0 : 450
    );
  };
  if (viewName !== "discover") return null;
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Search experiences"
      onClick={go}
      className="h-11 w-11 rounded-full md:hidden"
    >
      <Search size={18} />
    </Button>
  );
}

// views where the global mobile search bar is relevant; hidden on dashboards,
// the experience view (it has a sticky booking bar) and messages. Discover is
// excluded too (R20): the hero SearchBar is the only search surface there, so
// the global bar no longer stacks a second search input on the first screen.
const SEARCH_VIEWS = new Set(["trips", "wishlist", "communities", "profile"]);

// [P1-c/R44] the global mobile top search now renders the CANONICAL SearchBar
// (Where / When / Who, draft-commit, store sync, submit → discover results)
// instead of a hand-rolled query-only duplicate — one search pattern wherever
// search matters. The submit contract (commit + land on the results grid)
// moved into SearchBar itself. Still mobile-only (md:hidden) and still gated to
// SEARCH_VIEWS: desktop keeps the header instant search, and dashboards /
// experience / messages stay excluded as before.
export function MobileTopSearch() {
  const viewName = useVybe((s) => s.view.name);
  if (!SEARCH_VIEWS.has(viewName)) return null;
  return (
    <div className="px-4 pb-3 md:hidden">
      <SearchBar />
    </div>
  );
}

export function MobileTabBar() {
  const user = useVybe((s) => s.user);
  const view = useVybe((s) => s.view);
  const navigate = useVybe((s) => s.navigate);
  const requireAuth = useVybe((s) => s.requireAuth);
  const unreadMessages = useVybe((s) => s.unreadMessages);
  const tabs = [
    { name: "discover", icon: Compass, label: "Discover" },
    { name: "communities", icon: Users, label: "Communities" },
    { name: "trips", icon: Ticket, label: "Trips" },
    { name: "messages", icon: MessageCircle, label: "Messages", badge: unreadMessages },
  ] as const;

  // fixed height so overlays (mobile booking bar) can sit precisely above it
  const gatedNav = (name: "communities" | "trips" | "messages") => {
    const reasons: Record<string, string> = {
      communities: "Sign in to join communities",
      trips: "Sign in to see your bookings",
      messages: "Sign in to message hosts",
    };
    requireAuth(reasons[name], () => navigate({ name }));
  };

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 h-14 border-t border-border bg-background/95 backdrop-blur-lg pb-safe lg:hidden"
      aria-label="Mobile navigation"
    >
      <div className="grid h-full grid-cols-5">
        {tabs.map((t) => {
          const active = view.name === t.name;
          return (
            <button
              key={t.name}
              onClick={() => {
                if (!user && t.name !== "discover") {
                  // [R23] communities browse read-only as a guest now; trips and
                  // messages are personal data and keep their sign-in gate
                  if (t.name === "communities") {
                    navigate({ name: t.name });
                    return;
                  }
                  gatedNav(t.name);
                  return;
                }
                navigate({ name: t.name });
              }}
              className={cn(
                "relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                active ? "text-link" : "text-muted-foreground"
              )}
              aria-current={active ? "page" : undefined}
            >
              <t.icon size={20} />
              {t.label}
              {"badge" in t && (t.badge ?? 0) > 0 && (
                <CountBadge count={t.badge ?? 0} className="absolute end-[22%] top-1.5" />
              )}
              {active && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-primary" />}
            </button>
          );
        })}
        <button
          onClick={() => {
            if (!user) { requireAuth("Sign in to view your profile", () => navigate({ name: "profile" })); return; }
            navigate({ name: "profile" });
          }}
          className={cn(
            "relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            view.name === "profile" ? "text-link" : "text-muted-foreground"
          )}
          aria-current={view.name === "profile" ? "page" : undefined}
        >
          {user ? (
            <Avatar name={user.name} color={user.avatarColor} size={20} />
          ) : (
            <Plus size={20} />
          )}
          {user ? "You" : "Join"}
        </button>
      </div>
    </nav>
  );
}
