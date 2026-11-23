"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  Heart,
  HeartHandshake,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  Plus,
  Ticket,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useVybe } from "@/lib/store";
import { api, get, patch, post } from "@/lib/api";
import { CITIES, HOST_SHARE_RATE, INTEREST_OPTIONS } from "@/lib/constants";
import type { BookingDTO, CommunityDTO, ExperienceDTO } from "@/lib/types";
import { Avatar } from "../Brand";
import {
  adjacentRadioIndex,
  EmptyState,
  IdentityBadge,
  InterestIcon,
  PageHeader,
  RatingStars,
  scrollToId,
  SignInPrompt,
  StatusBadge,
  VybeImage,
  formatPrice,
  AVATAR_COLORS,
} from "../bits";
import { ExperienceCard } from "../ExperienceCard";
import { cn } from "@/lib/utils";

// ---------- local constants & types ----------

const LANGUAGE_OPTIONS = [
  "English",
  "Arabic",
  "Spanish",
  "French",
  "Portuguese",
  "Mandarin",
  "Hindi",
  "Japanese",
  "German",
  "Italian",
];

const MAX_INTERESTS = 8;
const MAX_LANGUAGES = 8;
const BIO_MAX = 500;

// [R62-E] password policy mirrors the register/reset-password contract
// (min 8, max 72) so client and server validate identically
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 72;
// the word that arms the account-deletion confirm (typed, not clicked)
const DELETE_CONFIRM_WORD = "DELETE";

// SSR-safe layout effect (AuthModal/BookingModal/AdminDashboard pattern): the
// delete dialog captures its opener while focus is still on the trigger
const useIsoLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

interface ProfileFormState {
  name: string;
  bio: string;
  city: string;
  interests: string[];
  languages: string[];
  avatarColor: string;
}

interface ProfilePatchBody {
  name?: string;
  bio?: string;
  city?: string;
  interests?: string[];
  languages?: string[];
  avatarColor?: string;
  becomeHost?: boolean;
}

// [R14-B] GET /api/users/[id] payload: hosts ride their public listings along
// (ExperienceCard-compatible, same shape as /api/experiences items); non-hosts
// omit the `listings` key
interface OtherUserProfile {
  id: string;
  name: string;
  avatarColor: string;
  role: string;
  isHost: boolean;
  accountType: string;
  bio: string | null;
  city: string | null;
  country: string | null;
  interests: string[];
  languages: string[];
  rating: number;
  reviewCount: number;
  responseRate: number;
  createdAt: string;
}

interface OtherUserPayload {
  user: OtherUserProfile;
  listings?: ExperienceDTO[];
}

const sortKey = (arr: string[]) => [...arr].sort().join(",");

// ---------- main view ----------

export function ProfileView() {
  // per-field selectors (Navbar convention): badge polls and unrelated writes
  // must not re-render this page; each slice is a stable reference, and the
  // deep-link flag derives to a primitive so the whole view object is not a dep
  const user = useVybe((s) => s.user);
  const navigate = useVybe((s) => s.navigate);
  const refreshUser = useVybe((s) => s.refreshUser);
  const isBecomeHostNav =
    useVybe((s) => s.view.name === "profile" && s.view.id === "become-host");
  // [R14-B] public profile deep-link: /profile/<id> renders that user's public
  // profile when the id is neither the become-host flag nor the viewer's own id
  // (derives to a primitive so the whole view object is not a dep)
  const otherUserId = useVybe((s) =>
    s.view.name === "profile" &&
    s.view.id &&
    s.view.id !== "become-host" &&
    s.view.id !== s.user?.id
      ? s.view.id
      : null
  );
  const userId = user?.id ?? null;
  const isHost = user?.isHost ?? false;

  const [form, setForm] = useState<ProfileFormState>({
    name: "",
    bio: "",
    city: "",
    interests: [],
    languages: [],
    avatarColor: "#FF5A30",
  });
  const [customLang, setCustomLang] = useState("");
  const [busy, setBusy] = useState(false);
  const [becomingHost, setBecomingHost] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  // [R62-E] password rotation state (PATCH /api/profile with current+new)
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [pwBusy, setPwBusy] = useState(false);
  // field-level error pinned under the current-password input (server 422)
  const [pwCurrentError, setPwCurrentError] = useState<string | null>(null);
  // [R62-E] account-deletion confirm state (DELETE /api/profile)
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deleteOpenerRef = useRef<HTMLElement | null>(null);
  const [upcomingTrips, setUpcomingTrips] = useState<number | "error" | null>(null);
  const [joinedCount, setJoinedCount] = useState<number | "error" | null>(null);
  // [F3a] a stats fetch failed → quiet inline retry under the stats grid
  const [statsError, setStatsError] = useState(false);
  const [listings, setListings] = useState<ExperienceDTO[] | null>(null);
  // [F3b] a failed listings fetch is not an empty list → retry EmptyState
  const [listingsError, setListingsError] = useState(false);
  const colorRefs = useRef<(HTMLButtonElement | null)[]>([]); // [C-F13] roving tabindex focus targets

  // keep the form in sync with the session user
  useEffect(() => {
    if (!user) return;
    setForm({
      name: user.name,
      bio: user.bio ?? "",
      city: user.city ?? "",
      interests: user.interests,
      languages: user.languages,
      avatarColor: user.avatarColor,
    });
  }, [user]);

  const initial = useMemo(() => {
    if (!user) return null;
    return {
      name: user.name,
      bio: user.bio ?? "",
      city: user.city ?? "",
      interests: user.interests,
      languages: user.languages,
      avatarColor: user.avatarColor,
    };
  }, [user]);

  const dirty = useMemo(() => {
    if (!initial) return false;
    return (
      form.name.trim() !== initial.name ||
      form.bio.trim() !== initial.bio ||
      form.city !== initial.city ||
      sortKey(form.interests) !== sortKey(initial.interests) ||
      sortKey(form.languages) !== sortKey(initial.languages) ||
      form.avatarColor !== initial.avatarColor
    );
  }, [form, initial]);

  const cityOptions = useMemo(() => {
    const current = user?.city;
    return current && !CITIES.includes(current) ? [current, ...CITIES] : CITIES;
  }, [user?.city]);

  // [C-F14] the 2-char name minimum was enforced only server-side (toast-only error),
  // surface it inline; skipped while the field is untouched
  const nameError =
    form.name.trim().length < 2 && form.name.trim() !== initial?.name
      ? "Name must be at least 2 characters"
      : null;

  // [R62-E] same inline-error convention for the password card: policy + match
  // checks mirror the server, shown only once the field has content
  const pwNextError =
    pw.next.length > 0 && pw.next.length < PASSWORD_MIN
      ? "Password must be at least 8 characters"
      : null;
  const pwConfirmError =
    pw.confirm.length > 0 && pw.confirm !== pw.next ? "Passwords don't match" : null;

  // [R62-E] deletion is armed only when the confirm word is typed exactly
  const deleteReady =
    deleteConfirmText.trim() === DELETE_CONFIRM_WORD && deletePassword.length > 0;

  // [W3-rest-2/R54] R48-c pattern: capture the delete-account opener while
  // focus is still on it, so closing the dialog restores it
  useIsoLayoutEffect(() => {
    if (!deleteOpen) return;
    deleteOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [deleteOpen]);

  // account stats: upcoming trips + communities joined
  // [F3a] extracted so the quiet inline retry below the stats grid can
  // re-trigger the exact same fetches (load pattern from TripsView/WishlistView)
  const loadStats = useCallback(() => {
    if (!userId) return;
    setStatsError(false);
    get<BookingDTO[]>("/api/bookings?filter=upcoming")
      .then((b) => {
        setUpcomingTrips(b.length);
      })
      .catch(() => {
        // [R5-C-8/B1] "error" renders the unavailable glyph, never an
        // authoritative "0"; null keeps the loading skeleton
        setUpcomingTrips("error");
        setStatsError(true);
      });
    get<CommunityDTO[]>("/api/communities")
      .then((cs) => {
        setJoinedCount(cs.filter((c) => c.joined).length);
      })
      .catch(() => {
        // [R5-C-8/B1] "error" renders the unavailable glyph, never an
        // authoritative "0"; null keeps the loading skeleton
        setJoinedCount("error");
        setStatsError(true);
      });
  }, [userId]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  // host listings preview
  // [F3b] extracted so the retry card can re-run the same fetch; a failure now
  // renders a retry EmptyState instead of the misleading "no listings" state
  const loadListings = useCallback(() => {
    if (!userId || !isHost) {
      setListings(null);
      setListingsError(false);
      return;
    }
    setListings(null); // skeleton while (re)fetching
    setListingsError(false);
    get<ExperienceDTO[]>(`/api/experiences?hostId=${userId}`)
      .then((d) => {
        setListings(d);
      })
      .catch(() => {
        // fetch failure is not an empty list: show the retry state (A4-5);
        // the old toast+[] here made hosts think their listings were gone
        setListingsError(true);
      });
  }, [userId, isHost]);

  useEffect(() => {
    loadListings();
  }, [loadListings]);

  // deep-link: /profile with id "become-host" → scroll & highlight
  useEffect(() => {
    if (isBecomeHostNav && user && !user.isHost) {
      const t = window.setTimeout(() => scrollToId("become-host"), 350);
      return () => window.clearTimeout(t);
    }
  }, [isBecomeHostNav, user]);

  // [R14-B] another user's public profile: rendered before the sign-in gate so
  // signed-out visitors can browse hosts — the Message CTA auth-gates itself.
  // Keyed on the id so navigating between profiles remounts with fresh state.
  if (otherUserId) {
    return <OtherProfileView key={otherUserId} otherUserId={otherUserId} />;
  }

  if (!user) {
    // [R45-B12] the shared SignInPrompt (was a bespoke card with a third
    // sign-in grammar): register entry gained, continuation replay preserved
    return (
      <SignInPrompt
        title="Your profile lives here"
        message="Sign in to edit your vibe, track upcoming trips and manage your listings."
        continueAction={() => navigate({ name: "profile" })}
      />
    );
  }

  const scrollToHost = () => scrollToId("become-host");

  const toggleInterest = (tag: string) => {
    setForm((f) => {
      if (f.interests.includes(tag)) {
        return { ...f, interests: f.interests.filter((t) => t !== tag) };
      }
      if (f.interests.length >= MAX_INTERESTS) {
        toast.error(`You can pick up to ${MAX_INTERESTS} interests`);
        return f;
      }
      return { ...f, interests: [...f.interests, tag] };
    });
  };

  const toggleLanguage = (lang: string) => {
    setForm((f) => {
      if (f.languages.includes(lang)) {
        return { ...f, languages: f.languages.filter((l) => l !== lang) };
      }
      if (f.languages.length >= MAX_LANGUAGES) {
        toast.error(`You can list up to ${MAX_LANGUAGES} languages`);
        return f;
      }
      return { ...f, languages: [...f.languages, lang] };
    });
  };

  const addCustomLanguage = () => {
    const lang = customLang.trim();
    if (!lang) return;
    setCustomLang("");
    setForm((f) => {
      if (f.languages.some((l) => l.toLowerCase() === lang.toLowerCase())) {
        return f;
      }
      if (f.languages.length >= MAX_LANGUAGES) {
        toast.error(`You can list up to ${MAX_LANGUAGES} languages`);
        return f;
      }
      return { ...f, languages: [...f.languages, lang] };
    });
  };

  const discard = () => {
    setForm({
      name: user.name,
      bio: user.bio ?? "",
      city: user.city ?? "",
      interests: user.interests,
      languages: user.languages,
      avatarColor: user.avatarColor,
    });
    toast("Changes discarded");
  };

  const save = async () => {
    if (!initial || !dirty || busy) return;
    const body: ProfilePatchBody = {};
    if (form.name.trim() !== initial.name) body.name = form.name.trim();
    if (form.bio.trim() !== initial.bio) body.bio = form.bio.trim();
    if (form.city !== initial.city) body.city = form.city;
    if (sortKey(form.interests) !== sortKey(initial.interests)) {
      body.interests = form.interests;
    }
    if (sortKey(form.languages) !== sortKey(initial.languages)) {
      body.languages = form.languages;
    }
    if (form.avatarColor !== initial.avatarColor) body.avatarColor = form.avatarColor;
    if (Object.keys(body).length === 0) return;
    setBusy(true);
    try {
      await patch<unknown>("/api/profile", body);
      await refreshUser();
      toast.success("Profile updated");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update profile");
    } finally {
      setBusy(false);
    }
  };

  const becomeHost = async () => {
    setBecomingHost(true);
    try {
      await patch<unknown>("/api/profile", { becomeHost: true });
      await refreshUser();
      toast.success("You're officially a host! Let's create your first experience");
      navigate({ name: "host-create" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not activate hosting");
    } finally {
      setBecomingHost(false);
    }
  };

  const signOut = async () => {
    setSigningOut(true);
    // store handles the server call + full session wipe (A4-3)
    await useVybe.getState().logout();
    setSigningOut(false);
    navigate({ name: "discover" });
    toast.success("Signed out, see you soon");
  };

  // [R62-E] in-app password rotation. The server bumps tokenVersion (revoking
  // every other device) and re-issues this device's cookie inside the same
  // response, so no refreshUser or re-login is needed here.
  const changePassword = async () => {
    if (pwBusy || !pw.current || !pw.next || pwNextError || pwConfirmError) return;
    setPwBusy(true);
    setPwCurrentError(null);
    try {
      await patch<unknown>("/api/profile", {
        currentPassword: pw.current,
        newPassword: pw.next,
      });
      setPw({ current: "", next: "", confirm: "" });
      toast.success("Password updated — other devices were signed out");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not update password";
      // a 422 on the current password is a field error (the nameError
      // convention); anything else (rate limit, server error) is a toast
      if (/current password/i.test(msg)) setPwCurrentError(msg);
      else toast.error(msg);
    } finally {
      setPwBusy(false);
    }
  };

  // [R62-E] the confirm dialog starts from a clean slate on every open
  const openDeleteDialog = () => {
    setDeletePassword("");
    setDeleteConfirmText("");
    setDeleteError(null);
    setDeleteOpen(true);
  };

  const deleteAccount = async () => {
    if (!deleteReady || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api("/api/profile", { method: "DELETE", json: { password: deletePassword } });
      setDeleteOpen(false);
      // the server already cleared the cookie and revoked every token — the
      // shared sign-out flow wipes the client session exactly like signOut
      await useVybe.getState().logout();
      navigate({ name: "discover" });
      toast.success("Your account has been deleted");
    } catch (e) {
      // wrong password (422) and the 409 listing guard stay inline in the
      // open dialog so the user can fix and retry
      setDeleteError(e instanceof Error ? e.message : "Could not delete account");
    } finally {
      setDeleting(false);
    }
  };

  const memberSince = new Date(user.createdAt).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  // [R45-B8] rating lives ONE place — the header block (stars + review
  // count); the stat cards no longer repeat it. Icons left with the chips
  // (R44's pure-type rule — no decorative icon tiles on account surfaces)
  const stats: {
    label: string;
    value: string | number | "error" | null;
  }[] = [
    {
      label: "Trips upcoming",
      value: upcomingTrips === null ? null : upcomingTrips,
    },
    {
      label: "Communities joined",
      value: joinedCount === null ? null : joinedCount,
    },
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      {/* become-host deep-link banner */}
      {isBecomeHostNav && !user.isHost && (
        <div className="mb-6 flex flex-col gap-3 rounded-2xl bg-volt p-5 text-volt-ink sm:flex-row sm:items-center">
          <Ticket size={22} aria-hidden className="shrink-0" />
          <div className="flex-1">
            <h2 className="font-display text-lg font-bold">So, you want to host?</h2>
            <p className="mt-0.5 text-sm opacity-80">
              Hosts keep {Math.round(HOST_SHARE_RATE * 100)}% of every booking and set their own
              schedule. Setup takes two minutes.
            </p>
          </div>
          <Button
            onClick={scrollToHost}
            className="shrink-0 rounded-full bg-ink font-bold text-background hover:bg-ink/90"
          >
            Jump to host setup
          </Button>
        </div>
      )}

      {/* header card */}
      <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <Avatar name={user.name} color={user.avatarColor} size={84} ring />
          <div className="min-w-0 flex-1">
            <PageHeader title={user.name} subtitle={user.email} />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {user.isHost && <IdentityBadge role="HOST" />}
              {user.accountType === "BUSINESS" && <IdentityBadge role="BUSINESS" />}
              {user.role === "ADMIN" && <IdentityBadge role="ADMIN" />}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Member since {memberSince}
              {user.city ? ` · ${user.city}` : ""}
              {user.country ? `, ${user.country}` : ""}
            </p>
          </div>
          <div className="shrink-0 sm:text-end">
            <RatingStars rating={user.rating} size={15} />
            {/* [R23-A5] responseRate removed: schema-default fiction (96), never
                derived from real behavior */}
            <p className="mt-1 text-xs text-muted-foreground">
              {user.reviewCount} {user.reviewCount === 1 ? "review" : "reviews"}
            </p>
          </div>
        </div>
      </section>

      {/* [R45-B10] one divided stat container — was four bordered boxes for
          four numbers stacked under another bordered card */}
      <div className="mt-4 grid grid-cols-2 divide-x divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {stats.map((s) => (
          <div key={s.label} className="p-4">
            {s.value === null ? (
              <div className="vybe-skeleton h-7 w-12 rounded" />
            ) : s.value === "error" ? (
              // fetch error or genuinely unavailable: muted glyph + sr-only text
              <p className="font-display text-2xl font-bold leading-none text-muted-foreground">
                {"\u2014"}
                <span className="sr-only">Not available</span>
              </p>
            ) : (
              <p className="font-display text-2xl font-bold leading-none">{s.value}</p>
            )}
            <p className="mt-1.5 text-xs text-muted-foreground">{s.label}</p>
          </div>
        ))}
      </div>

      {/* [F3a] quiet inline retry for the stats area: the "—" glyphs mean the
          numbers could not be fetched — offer a way back without an error page */}
      {statsError && (
        <div className="mt-2">
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={loadStats}
            aria-label="Retry loading account stats"
          >
            Retry
          </Button>
        </div>
      )}

      {/* editable profile form */}
      <section className="mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold">Your profile</h2>
          <div className="flex items-center gap-2">
            {dirty && (
              <>
                <span className="rounded-full bg-volt px-2.5 py-1 text-[11px] font-bold text-volt-ink">
                  Unsaved changes
                </span>
                <Button variant="ghost" size="sm" className="rounded-full" onClick={discard}>
                  Discard
                </Button>
              </>
            )}
            <Button
              variant="flame"
              className="rounded-full"
              onClick={save}
              disabled={!dirty || busy || !!nameError}
            >
              {busy ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>

        <div className="mt-5 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pf-name">Name</Label>
              <Input
                id="pf-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                maxLength={50}
                className="h-11 rounded-xl"
                autoComplete="name"
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? "pf-name-error" : undefined}
              />
              {nameError && (
                <p
                  id="pf-name-error"
                  role="alert"
                  className="rounded-xl bg-destructive/10 px-3.5 py-2.5 text-sm font-medium text-destructive-strong"
                >
                  {nameError}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-city">Home city</Label>
              <Select
                value={form.city ?? ""}
                onValueChange={(v) => setForm((f) => ({ ...f, city: v }))}
              >
                <SelectTrigger id="pf-city" className="h-11 rounded-xl">
                  <SelectValue placeholder="Pick a city" />
                </SelectTrigger>
                <SelectContent className="max-h-64 vybe-scroll">
                  {cityOptions.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pf-bio">Bio</Label>
            <Textarea
              id="pf-bio"
              value={form.bio}
              onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
              maxLength={BIO_MAX}
              rows={4}
              placeholder="Tell the community who you are and what you're into…"
              className="rounded-xl"
            />
            <p className="text-end text-xs text-muted-foreground">
              {form.bio.length}/{BIO_MAX}
            </p>
          </div>

          <div className="space-y-2">
            <Label className="flex items-center gap-1.5">
              <Heart size={14} className="text-primary" aria-hidden /> Interests
              <span className="ms-auto text-xs font-normal text-muted-foreground">
                {form.interests.length}/{MAX_INTERESTS}
              </span>
            </Label>
            <div className="flex flex-wrap gap-2">
              {INTEREST_OPTIONS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleInterest(tag)}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition",
                    form.interests.includes(tag)
                      ? "border-primary bg-accent text-accent-foreground"
                      : "border-input bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground"
                  )}
                  aria-pressed={form.interests.includes(tag)}
                >
                  <InterestIcon tag={tag} size={14} aria-hidden /> {tag}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label>Languages</Label>
            {form.languages.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {form.languages.map((lang) => (
                  <span
                    key={lang}
                    className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground"
                  >
                    {lang}
                    <button
                      type="button"
                      onClick={() => toggleLanguage(lang)}
                      aria-label={`Remove ${lang}`}
                      /* [R36/QA3-6] hit area widened to a 44px target (16px visual
                         + 14px each side) without touching the chip's look */
                      className="relative rounded-full p-0.5 transition hover:bg-foreground/10 before:absolute before:-inset-3.5 before:rounded-full before:content-['']"
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {LANGUAGE_OPTIONS.filter((l) => !form.languages.includes(l)).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => toggleLanguage(lang)}
                  /* [R36/QA3-6] 28px-tall chips can't grow to 44 without visibly
                     inflating the row, so a ::before hit area supplies the
                     vertical 44px target (bits.tsx pattern) instead */
                  className="relative rounded-full border border-input bg-card px-2.5 py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-primary/50 hover:text-foreground before:absolute before:-inset-y-2 before:rounded-full before:content-['']"
                >
                  + {lang}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                value={customLang}
                onChange={(e) => setCustomLang(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomLanguage();
                  }
                }}
                maxLength={24}
                placeholder="Add another language…"
                aria-label="Add a custom language"
                className="h-10 rounded-xl"
              />
              <Button
                type="button"
                variant="outline"
                className="rounded-xl"
                onClick={addCustomLanguage}
                disabled={!customLang.trim()}
              >
                Add
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label>Avatar color</Label>
            <div className="flex items-center gap-4">
              <Avatar name={form.name || user.name} color={form.avatarColor} size={40} />
              <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Avatar color">
                {AVATAR_COLORS.map((c, i) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={form.avatarColor === c}
                    aria-label={`Set avatar color ${c}`}
                    onClick={() => setForm((f) => ({ ...f, avatarColor: c }))}
                    onKeyDown={(e) => {
                      // [C-F13] arrows select + focus the adjacent color
                      // (cast: AVATAR_COLORS is `as const`, but form.avatarColor is a plain string)
                      const next = adjacentRadioIndex(
                        e.key,
                        (AVATAR_COLORS as readonly string[]).indexOf(form.avatarColor),
                        AVATAR_COLORS.length
                      );
                      if (next < 0) return;
                      e.preventDefault();
                      setForm((f) => ({ ...f, avatarColor: AVATAR_COLORS[next] }));
                      colorRefs.current[next]?.focus();
                    }}
                    tabIndex={form.avatarColor === c ? 0 : -1}
                    ref={(el) => { colorRefs.current[i] = el; }}
                    className={cn(
                      // [N2/R52] hover feedback is a border-color shift, not the
                      // old opacity dim (dimming a swatch fights evaluating the
                      // actual color); [W4/R52] motion-reduce guard per the R49
                      // card-family pattern. Focus-visible stays the browser
                      // default outline — keyboard affordance untouched.
                      "relative h-9 w-9 rounded-full border border-transparent transition-colors duration-200 hover:border-foreground/40 motion-reduce:transition-none before:absolute before:-inset-2 before:rounded-full before:content-['']",
                      form.avatarColor === c &&
                        "ring-2 ring-foreground ring-offset-2 ring-offset-background"
                    )}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* [R62-E] password rotation card — same section grammar as "Your profile" */}
      <section className="mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold">Password</h2>
          <Button
            variant="flame"
            className="rounded-full"
            onClick={changePassword}
            disabled={
              pwBusy ||
              !pw.current ||
              !pw.next ||
              !pw.confirm ||
              !!pwNextError ||
              !!pwConfirmError
            }
          >
            {pwBusy ? "Updating…" : "Update password"}
          </Button>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          At least 8 characters. Changing it signs out your other devices — this one stays signed
          in.
        </p>

        <div className="mt-5 space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="pw-current">Current password</Label>
            <Input
              id="pw-current"
              type="password"
              value={pw.current}
              onChange={(e) => setPw((p) => ({ ...p, current: e.target.value }))}
              maxLength={PASSWORD_MAX}
              className="h-11 rounded-xl"
              autoComplete="current-password"
              aria-invalid={pwCurrentError ? true : undefined}
              aria-describedby={pwCurrentError ? "pw-current-error" : undefined}
            />
            {pwCurrentError && (
              <p
                id="pw-current-error"
                role="alert"
                className="rounded-xl bg-destructive/10 px-3.5 py-2.5 text-sm font-medium text-destructive-strong"
              >
                {pwCurrentError}
              </p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pw-new">New password</Label>
              <Input
                id="pw-new"
                type="password"
                value={pw.next}
                onChange={(e) => setPw((p) => ({ ...p, next: e.target.value }))}
                maxLength={PASSWORD_MAX}
                className="h-11 rounded-xl"
                autoComplete="new-password"
                placeholder="At least 8 characters"
                aria-invalid={pwNextError ? true : undefined}
                aria-describedby={pwNextError ? "pw-new-error" : undefined}
              />
              {pwNextError && (
                <p
                  id="pw-new-error"
                  role="alert"
                  className="rounded-xl bg-destructive/10 px-3.5 py-2.5 text-sm font-medium text-destructive-strong"
                >
                  {pwNextError}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pw-confirm">Confirm new password</Label>
              <Input
                id="pw-confirm"
                type="password"
                value={pw.confirm}
                onChange={(e) => setPw((p) => ({ ...p, confirm: e.target.value }))}
                maxLength={PASSWORD_MAX}
                className="h-11 rounded-xl"
                autoComplete="new-password"
                aria-invalid={pwConfirmError ? true : undefined}
                aria-describedby={pwConfirmError ? "pw-confirm-error" : undefined}
              />
              {pwConfirmError && (
                <p
                  id="pw-confirm-error"
                  role="alert"
                  className="rounded-xl bg-destructive/10 px-3.5 py-2.5 text-sm font-medium text-destructive-strong"
                >
                  {pwConfirmError}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* host section */}
      {user.isHost ? (
        <section className="mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-lg font-bold">Host tools</h2>
              <p className="text-xs text-muted-foreground">You&apos;re hosting on VYBE.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => navigate({ name: "host" })}
              >
                <LayoutDashboard size={15} aria-hidden />
                Open host dashboard
              </Button>
              <Button
                variant="volt"
                className="rounded-full"
                onClick={() => navigate({ name: "host-create" })}
              >
                <Plus size={15} aria-hidden />
                Create an experience
              </Button>
            </div>
          </div>

          <div className="mt-5 border-t border-border pt-5">
            <h3 className="font-display text-sm font-bold">Your listings</h3>
            {listingsError ? (
              // [F3b] fetch failure: retry card instead of the empty state
              // (same pattern as TripsView/WishlistView A4-5)
              <div className="mt-3">
                <EmptyState
                  icon={Ticket}
                  title="Couldn't load your listings"
                  body="Check your connection and try again."
                  action={
                    <Button
                      variant="outline"
                      className="rounded-full"
                      onClick={loadListings}
                      aria-label="Retry loading your listings"
                    >
                      Retry
                    </Button>
                  }
                />
              </div>
            ) : !listings ? (
              <div className="mt-3 space-y-2.5" aria-busy="true" aria-label="Loading listings">
                {Array.from({ length: 2 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 rounded-2xl border border-border p-3">
                    <div className="vybe-skeleton h-16 w-16 rounded-xl" />
                    <div className="flex-1 space-y-2">
                      <div className="vybe-skeleton h-4 w-2/3 rounded" />
                      <div className="vybe-skeleton h-3 w-1/3 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : listings.length === 0 ? (
              <div className="mt-3">
                <EmptyState
                  icon={Ticket}
                  title="No public listings yet"
                  body="Create your first experience and it will appear here."
                />
              </div>
            ) : (
              <div className="mt-3 space-y-2.5">
                {listings.slice(0, 3).map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => navigate({ name: "experience", id: e.id })}
                    className="flex w-full items-center gap-3 rounded-2xl border border-border bg-background p-3 text-start transition hover:border-primary/50"
                    aria-label={`Open listing ${e.title}`}
                  >
                    <span className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-muted">
                      <VybeImage
                        src={e.images[0] || "/img/hero-fallback.jpg"}
                        alt={e.title}
                        sizes="64px"
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-sm font-bold">
                        {e.title}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {e.city} · {formatPrice(e.price)} / person
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1.5">
                      <RatingStars rating={e.rating} />
                      <StatusBadge status={e.status} />
                    </span>
                  </button>
                ))}
              </div>
            )}
            <Button
              variant="ghost"
              className="mt-2 -ms-2 rounded-full text-link hover:text-link"
              onClick={() => navigate({ name: "host" })}
            >
              Manage all in dashboard
            </Button>
          </div>
        </section>
      ) : (
        <section
          id="become-host"
          className={cn(
            "mt-6 scroll-mt-24 rounded-2xl border bg-card p-5 sm:p-6",
            isBecomeHostNav && "border-primary ring-2 ring-primary/30"
          )}
        >
          <div>
            <h2 className="font-display text-lg font-bold">Become a host</h2>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Turn what you love into what you do: host experiences for travelers and locals in{" "}
            {user.city || "your city"}.
          </p>
          <ul className="mt-4 space-y-2.5">
            {[
              {
                icon: Wallet,
                text: `Earn ${Math.round(HOST_SHARE_RATE * 100)}% per booking, an industry-leading payout`,
              },
              {
                icon: CalendarClock,
                text: "Set your own schedule, prices and group size",
              },
              {
                icon: HeartHandshake,
                text: "Meet new people who share your vibe",
              },
            ].map((b) => (
              <li key={b.text} className="flex items-center gap-2.5 text-sm">
                <b.icon size={15} className="shrink-0 text-primary" aria-hidden />
                {b.text}
              </li>
            ))}
          </ul>
          <Button
            variant="flame"
            className="mt-5 rounded-full"
            onClick={becomeHost}
            disabled={becomingHost}
          >
            {becomingHost ? "Setting you up…" : "Become a host"}
          </Button>
        </section>
      )}

      {/* danger zone */}
      <section className="mt-6 rounded-2xl border border-destructive/30 bg-card p-5">
        <h2 className="font-display text-lg font-bold text-destructive">Danger zone</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Sign out of VYBE on this device. Your trips, communities and listings stay safe.
        </p>
        <Button
          variant="ghost"
          className="mt-3 text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={signOut}
          disabled={signingOut}
        >
          <LogOut size={15} aria-hidden />
          {signingOut ? "Signing out…" : "Sign out"}
        </Button>

        {/* [R62-E] account deletion — the Privacy Policy's promised flow */}
        <div className="mt-5 border-t border-border pt-5">
          <h3 className="font-display text-sm font-bold">Delete account</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Permanently removes your personal data from VYBE within 30 days. Trips and reviews
            other travelers keep stay on record, anonymized.
          </p>
          <Button
            variant="ghost"
            className="mt-3 text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={openDeleteDialog}
          >
            <Trash2 size={15} aria-hidden />
            Delete account
          </Button>
        </div>
      </section>

      {/* [R62-E] delete-account confirm: password + typed DELETE (the
          CommunitiesView/AdminDashboard destructive AlertDialog grammar) */}
      <AlertDialog
        open={deleteOpen}
        onOpenChange={(o) => {
          if (!o) setDeleteOpen(false);
        }}
      >
        <AlertDialogContent
          className="rounded-3xl sm:max-w-md"
          // [W3-rest-2/R54] R48-c pattern: the trigger-less AlertDialog's
          // default close-focus is the no-trigger no-op (focus lands on
          // <body>); restore the captured delete-account opener instead
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = deleteOpenerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes your personal data from VYBE within 30 days. Bookings,
              reviews and messages other people keep stay on record, shown as a deleted user. This
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="del-password">Password</Label>
              <Input
                id="del-password"
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                maxLength={PASSWORD_MAX}
                className="h-11 rounded-xl"
                autoComplete="current-password"
                disabled={deleting}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="del-confirm">Type DELETE to confirm</Label>
              <Input
                id="del-confirm"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                maxLength={12}
                className="h-11 rounded-xl"
                autoComplete="off"
                placeholder={DELETE_CONFIRM_WORD}
                disabled={deleting}
                aria-describedby="del-confirm-hint"
              />
              <p id="del-confirm-hint" className="text-xs text-muted-foreground">
                Enter the word DELETE to enable deletion.
              </p>
            </div>
            {deleteError && (
              <p
                role="alert"
                className="rounded-xl bg-destructive/10 px-3.5 py-2.5 text-sm font-medium text-destructive-strong"
              >
                {deleteError}
              </p>
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel
              className="rounded-xl"
              onClick={() => {
                setDeletePassword("");
                setDeleteConfirmText("");
                setDeleteError(null);
              }}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void deleteAccount();
              }}
              disabled={!deleteReady || deleting}
              className={cn(buttonVariants({ variant: "destructive" }), "rounded-xl font-bold")}
            >
              {deleting ? "Deleting…" : "Delete my account"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ---------- other-user public profile (R14-B) ----------

function OtherProfileView({ otherUserId }: { otherUserId: string }) {
  // per-field selectors (Navbar convention): stable actions only, so badge
  // polls and unrelated store writes don't re-render this page
  const navigate = useVybe((s) => s.navigate);
  const requireAuth = useVybe((s) => s.requireAuth);

  const [profile, setProfile] = useState<OtherUserPayload | null>(null);
  // [F3b] a failed fetch (network OR 404 unknown/suspended) is not an empty
  // profile → retry EmptyState; the server's error message says which
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // extracted so the retry card can re-run the exact same fetch
  const loadProfile = useCallback(() => {
    setProfile(null); // skeleton while (re)fetching
    setError(null);
    get<OtherUserPayload>(`/api/users/${otherUserId}`)
      .then((d) => setProfile(d))
      .catch((e) => {
        setError(e instanceof Error ? e.message : "Could not load this profile");
      });
  }, [otherUserId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  // hoisted above the early returns so the memoized ExperienceCard gets a
  // stable callback (same convention as WishlistView/ExperienceView)
  const openExp = useCallback((id: string) => navigate({ name: "experience", id }), [navigate]);

  if (!profile) {
    if (error) {
      return (
        <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
          <EmptyState
            icon={Ticket}
            title="Couldn't load this profile"
            body={error}
            action={
              <Button
                variant="outline"
                className="rounded-full"
                onClick={loadProfile}
                aria-label="Retry loading this profile"
              >
                Retry
              </Button>
            }
          />
        </div>
      );
    }
    // neutral loading skeleton: the same vybe-skeleton classes as the self-mode
    // listings skeleton, shaped like the header card it will replace
    return (
      <div
        className="mx-auto max-w-4xl px-4 py-8 sm:px-6"
        role="status"
        aria-busy="true"
        aria-label="Loading profile"
      >
        <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="vybe-skeleton h-[84px] w-[84px] shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="vybe-skeleton h-6 w-48 rounded" />
              <div className="vybe-skeleton h-3.5 w-36 rounded" />
              <div className="vybe-skeleton h-3.5 w-44 rounded" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const u = profile.user;
  const firstName = u.name.trim().split(/\s+/)[0] || u.name;
  const location = [u.city, u.country].filter(Boolean).join(", ");
  const listings = profile.listings ?? [];

  // host stats: [R45-B10] one divided container — was 2 cards in a 3-col
  // grid (third column empty at ≥640px); rating/reviews kept once each
  const hostStats: { label: string; value: string | null }[] = [
    {
      label: "Avg rating",
      // rating 0 means "no ratings yet": the muted glyph, never a fabricated 0
      // (same rule as the self-mode stats)
      value: u.rating > 0 ? u.rating.toFixed(1) : null,
    },
    { label: "Reviews received", value: String(u.reviewCount) },
    // [R23-A5] "Response rate" stat removed — the value was a schema default
    // (96%) never computed from actual replies; showing it fabricated trust.
  ];

  const sendMessage = async () => {
    // same gate + replay-continuation pattern as ExperienceView.messageHost
    if (!requireAuth(`Sign in to message ${u.name}`, () => { void sendMessage(); })) return;
    setSending(true);
    try {
      const { conversationId } = await post<{ conversationId: string }>("/api/conversations", {
        partnerId: otherUserId,
      });
      navigate({ name: "messages", id: conversationId });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not start chat");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      {/* header card: mirrors the self-mode header (avatar size 84 with ring) */}
      <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <Avatar name={u.name} color={u.avatarColor} size={84} ring />
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{u.name}</h1>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {u.isHost && <IdentityBadge role="HOST" />}
              {u.accountType === "BUSINESS" && <IdentityBadge role="BUSINESS" />}
              {u.role === "ADMIN" && <IdentityBadge role="ADMIN" />}
              {!u.isHost && u.role !== "ADMIN" && (
                // plain-member chip: IdentityBadge's muted fallback look, with
                // the friendlier "Member" label for GUEST
                <span className="inline-flex items-center whitespace-nowrap rounded-full bg-muted px-2.5 py-1 text-[11px] font-bold text-muted-foreground">
                  Member
                </span>
              )}
            </div>
            {/* member-since matches self-mode's month/year format (consistency) */}
            <p className="mt-2 text-xs text-muted-foreground">
              Member since{" "}
              {new Date(u.createdAt).toLocaleDateString("en-US", {
                month: "long",
                year: "numeric",
              })}
            </p>
            {location && <p className="mt-1 text-xs text-muted-foreground">{location}</p>}
          </div>
          <div className="shrink-0 sm:text-end">
            <Button
              variant="flame"
              className="rounded-full"
              onClick={sendMessage}
              disabled={sending}
              aria-label={`Message ${u.name}`}
            >
              <MessageCircle size={15} aria-hidden />
              {sending ? "Starting…" : `Message ${firstName}`}
            </Button>
          </div>
        </div>

        {/* about: bio + read-only mirrors of the self-mode form chips */}
        {(u.bio || u.interests.length > 0 || u.languages.length > 0) && (
          <div className="mt-5 space-y-5 border-t border-border pt-5">
            {u.bio && <p className="text-sm leading-relaxed text-muted-foreground">{u.bio}</p>}
            {u.interests.length > 0 && (
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">
                  <Heart size={14} className="text-primary" aria-hidden /> Interests
                </Label>
                <div className="flex flex-wrap gap-2">
                  {u.interests.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-primary bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground"
                    >
                      <InterestIcon tag={tag} size={14} aria-hidden /> {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {u.languages.length > 0 && (
              <div className="space-y-2">
                <Label>Languages</Label>
                <div className="flex flex-wrap gap-1.5">
                  {u.languages.map((lang) => (
                    <span
                      key={lang}
                      className="inline-flex items-center rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground"
                    >
                      {lang}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* host stats row */}
      {u.isHost && (
        <div className="mt-4 grid grid-cols-2 divide-x divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {hostStats.map((s) => (
            <div key={s.label} className="p-4">
              {s.value === null ? (
                <p className="font-display text-2xl font-bold leading-none text-muted-foreground">
                  {"\u2014"}
                  <span className="sr-only">Not available</span>
                </p>
              ) : (
                <p className="font-display text-2xl font-bold leading-none">{s.value}</p>
              )}
              <p className="mt-1.5 text-xs text-muted-foreground">{s.label}</p>
            </div>
          ))}
        </div>
      )}

      {/* host listings */}
      {u.isHost && (
        <section className="mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
          <h2 className="font-display text-lg font-bold">Listings by {firstName}</h2>
          {listings.length === 0 ? (
            // zero listings: one muted line, no EmptyState needed
            <p className="mt-3 text-sm text-muted-foreground">
              {firstName} hasn&apos;t published any experiences yet.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {listings.map((e) => (
                <ExperienceCard key={e.id} exp={e} onOpen={openExp} />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
