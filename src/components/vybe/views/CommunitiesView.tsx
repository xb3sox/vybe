"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Bell,
  BellOff,
  Camera,
  Check,
  Coffee,
  Compass,
  Flame,
  Flag,
  Flower2,
  Footprints,
  Globe,
  Heart,
  Landmark,
  Leaf,
  Lock,
  MapPin,
  MessageSquare,
  Music,
  Palette,
  PartyPopper,
  PersonStanding,
  Plus,
  RefreshCw,
  Search,
  Star,
  Tag,
  Trash2,
  Users,
  UtensilsCrossed,
  Waves,
  Wine,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useVybe } from "@/lib/store";
import { del, get, patch, post } from "@/lib/api";
import { INTEREST_OPTIONS } from "@/lib/constants";
import type { CommunityDTO, CommunityMemberDTO, CommunityMembersPageDTO, ExperienceCardDTO, ExperienceDTO, HostSummary, PostDTO } from "@/lib/types";
import { Avatar } from "../Brand";
import {
  adjacentRadioIndex,
  categoryColorVar,
  categoryTextColorVar,
  CommunityGlyph,
  EmptyState,
  formatPrice,
  InterestIcon,
  PageHeader,
  relativeTime,
  VybeImage,
} from "../bits";
import { cn } from "@/lib/utils";

// [W3-rest/R53] iso layout-effect alias (BookingModal/HostDashboard pattern):
// it runs before Radix's passive mount-focus steals activeElement, and the
// window guard keeps SSR clean (useLayoutEffect warns when server-rendered).
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// ---------- local helpers & types ----------

type CommunityListItem = CommunityDTO & { postCount?: number };

interface CommunityDetailData {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string;
  tags: string[];
  memberCount: number;
  joined: boolean;
  // [B-4/R41] the caller's post-notification mute (server truth drives the
  // hero-band toggle; false for guests/non-members — nothing to mute)
  muted?: boolean;
  posts: PostDTO[];
  likedIds?: string[]; // post ids the current user has already liked (A4-2)
}

// [A3-M4/R63] a reportable target — POST rows from the feed and the
// COMMUNITY itself (hero CTA) both flow through the one report dialog; the
// label is the title noun ("post" / "community")
type ReportTarget = {
  type: "POST" | "COMMUNITY"; // /api/reports TARGET_LOOKUPS codes
  id: string;
  label: string;
};

// icon keys persisted in the community `icon` string field (legacy rows may
// still carry emoji glyphs: CommunityGlyph resolves both)
const CREATE_ICON_KEYS = [
  "flame", "palette", "food", "trail", "music", "globe", "surf", "coffee",
  "zen", "camera", "dance", "leaf", "party", "landmark", "compass", "wine",
];

const CREATE_ICON_MAP: Record<string, LucideIcon> = {
  flame: Flame,
  palette: Palette,
  food: UtensilsCrossed,
  trail: Footprints,
  music: Music,
  globe: Globe,
  surf: Waves,
  coffee: Coffee,
  zen: Flower2,
  camera: Camera,
  dance: PersonStanding,
  leaf: Leaf,
  party: PartyPopper,
  landmark: Landmark,
  compass: Compass,
  wine: Wine,
};

// [R36/QA1-3] the tile palette was a hardcoded hex set that bypassed the token
// system (frozen in dark mode, sub-AA chip text). It now maps onto the category
// token system (--cat-* with .dark overrides + -strong text variants, the
// bits.tsx R23/R25 pattern): the hash is unchanged and index-for-index the six
// hues render the same in light mode (FF5A30→food, F59E0B→music, B45ADF→arts,
// E84AA0→nightlife, 2FA97D→adventure, 8A6BE0→city).
const TILE_CATS = ["food", "music", "arts", "nightlife", "adventure", "city"] as const;

const MAX_CREATE_TAGS = 4;

// [B-2/R32] "Joined Mar 2026" style label for the member grid
function joinedMonth(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function tileCatFor(item: { tags: string[]; slug: string }): string {
  const key = item.tags[0] || item.slug || "vybe";
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return TILE_CATS[h % TILE_CATS.length];
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "community"
  );
}

function CommunityTile({
  icon,
  tint,
  size = "md",
  className,
}: {
  icon: string;
  tint: string;
  size?: "md" | "lg";
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-2xl",
        size === "lg" ? "h-20 w-20" : "h-16 w-16",
        className
      )}
      style={{
        // [R36/QA1-3] alpha composites via color-mix so the token var drives
        // the tint (the old ${tint}26 hex-alpha appends only worked on raw hex);
        // 15%/5%/22% match the previous 26/0d/38 alphas
        background: `linear-gradient(135deg, color-mix(in srgb, ${tint} 15%, transparent) 0%, color-mix(in srgb, ${tint} 5%, transparent) 100%)`,
        border: `1px solid color-mix(in srgb, ${tint} 22%, transparent)`,
      }}
    >
      <CommunityGlyph icon={icon} size={size === "lg" ? 34 : 26} />
    </span>
  );
}

// ---------- main view ----------

export function CommunitiesView() {
  // per-field selectors (Navbar convention): badge polls and unrelated writes
  // must not re-render this page; each slice is a stable reference
  const user = useVybe((s) => s.user);
  const requireAuth = useVybe((s) => s.requireAuth);
  const navigate = useVybe((s) => s.navigate);
  const userId = user?.id ?? null;

  const [list, setList] = useState<CommunityListItem[] | null>(null);
  const [listLoadError, setListLoadError] = useState(false);
  // deep-linkable community selection: derived from the store view so the hash
  // (#/communities/:id) is the single source of truth (B1). VybeApp remounts
  // this view per view.id, so each open gets a fresh detail fetch.
  const activeId = useVybe((s) => (s.view.name === "communities" ? (s.view.id ?? null) : null));
  const [detail, setDetail] = useState<CommunityDetailData | null>(null);
  // [R25] detail fetch failure no longer toast-bounces the guest back to the
  // list — a transient network blip keeps the page alive with inline retry,
  // the same pattern every other view uses (F1-1). [R36/QA2-4] the server's
  // message is stashed (ProfileView pattern) so a 404 says "unknown community"
  // instead of generic network-retry copy.
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [likedIds, setLikedIds] = useState<ReadonlySet<string>>(new Set());
  const [createOpen, setCreateOpen] = useState(false);
  const [postBody, setPostBody] = useState("");
  const [posting, setPosting] = useState(false);
  // [A3-M4/R63] report-dialog target: a feed post or the community itself —
  // the shape is exactly what the /api/reports body needs
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PostDTO | null>(null);
  const [deleting, setDeleting] = useState(false);
  // [B-2/R32] member-grid state — fetched separately from the detail payload
  // so the feed payload stays lean and pagination stays explicit
  const [members, setMembers] = useState<CommunityMemberDTO[]>([]);
  const [membersTotal, setMembersTotal] = useState(0);
  const [membersHasMore, setMembersHasMore] = useState(false);
  const [membersPage, setMembersPage] = useState(1);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersLoadingMore, setMembersLoadingMore] = useState(false);
  const [membersError, setMembersError] = useState(false);
  const [membersAttempt, setMembersAttempt] = useState(0);
  // [R33] latest-request token for the member grid: only the most recent fetch
  // (page-1 refetch or load-more) may write state — a late response from any
  // earlier request is discarded (same-community supersession, e.g. a join/
  // leave refetch racing a load-more; session review agent-A finding 4).
  // Scope note: a token guards supersession WITHIN the live instance; after
  // unmount the late write is a React no-op (harmless), not a guarded skip —
  // the R31-R alive flag covered both, the token covers the real hazard.
  const membersReqRef = useRef(0);
  // [B-1/R31] attach-an-experience composer state: search public listings,
  // attach one card to the post (server re-validates APPROVED at create)
  const [expPanelOpen, setExpPanelOpen] = useState(false);
  const [expQuery, setExpQuery] = useState("");
  const [expResults, setExpResults] = useState<ExperienceDTO[]>([]);
  const [expSearching, setExpSearching] = useState(false);
  const [attachedExp, setAttachedExp] = useState<ExperienceCardDTO | null>(null);

  const loadList = useCallback(async () => {
    setListLoadError(false);
    try {
      const data = await get<CommunityListItem[]>("/api/communities");
      setList(data);
    } catch {
      setListLoadError(true);
      setList((prev) => prev ?? []); // keep any already-loaded grid visible (A4-5)
    }
  }, []);

  // [R36/QA3-7] leave-community confirm state (delete-post pattern): leaving is
  // destructive, so the leave branch asks first; join stays one-tap
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);

  // [W3-rest-2/R54] R48-c focus-restore (parent dialect — both AlertDialogs are
  // inline in this component): the openers are the hero-band Leave button and
  // the post-row Delete button, both still mounted while the confirms run.
  // The iso layout effect captures activeElement before Radix's passive
  // mount-focus steals it; after a successful leave the hero swaps Leave for
  // Join, and after a delete the post row unmounts — on both action paths the
  // contains guard no-ops the restore (accepted R48 W2 class).
  const leaveOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!leaveConfirmOpen) return;
    leaveOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [leaveConfirmOpen]);
  const deleteOpenerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!deleteTarget) return;
    deleteOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [deleteTarget]);

  // refetch when the session changes so `joined` flags stay accurate
  useEffect(() => {
    loadList();
  }, [loadList, userId]);

  useEffect(() => {
    if (!activeId) return;
    let alive = true;
    get<CommunityDetailData>(`/api/communities/${activeId}`)
      .then((d) => {
        if (!alive) return;
        setDetail(d);
        setDetailError(null);
        // hydrate which posts this user has already liked (A4-2)
        setLikedIds(new Set(d.likedIds ?? []));
      })
      .catch((e) => {
        if (!alive) return;
        // [R25] inline retry instead of toast + bounce: the page stays put
        console.error("[communities] detail load failed", e);
        // [R36/QA2-4] stash the server's message (404 "unknown community…"
        // vs. a transient network error) instead of flattening both
        setDetailError(e instanceof Error ? e.message : "Check your connection and try again — you'll stay right here.");
        setDetail(null);
      });
    return () => {
      alive = false;
    };
    // navigate is a stable zustand action; detailAttempt drives manual retry
  }, [activeId, navigate, detailAttempt]);

  // [B-2/R32] member grid — page 1 on community open; a failed community
  // detail (404) also 404s here into membersError, which the detail error
  // UI supersedes (the whole page renders its own error state)
  // [R33] seq-token guard replaces the old alive flag — see membersReqRef
  useEffect(() => {
    if (!activeId) return;
    const req = ++membersReqRef.current;
    setMembersLoading(true);
    setMembersError(false);
    get<CommunityMembersPageDTO>(`/api/communities/${activeId}/members?page=1&limit=24`)
      .then((d) => {
        if (membersReqRef.current !== req) return; // superseded
        setMembers(d.members);
        setMembersTotal(d.total);
        setMembersHasMore(d.hasMore);
        setMembersPage(1);
      })
      .catch(() => {
        if (membersReqRef.current !== req) return; // superseded
        setMembersError(true);
        setMembers([]);
      })
      .finally(() => {
        if (membersReqRef.current !== req) return; // superseded
        setMembersLoading(false);
      });
  }, [activeId, detailAttempt, membersAttempt]);

  useEffect(() => {
    if (!activeId) return;
    // [B-4/R41] RETURN loop (second half): the open feed can be stale after a
    // background stint — new posts, a member-count change, a joined flag
    // repaired elsewhere. One silent refresh when the tab becomes visible
    // (AdminDashboard E-F4 pattern): stale content stays on screen if the
    // refresh fails, and a success reconcile also repairs optimistic joined/
    // memberCount state. Silent by design — no toast, no spinner clobber.
    const onVisible = () => {
      if (document.hidden) return;
      // [R41-R nit-5] scope note: this late setDetail is safe because VybeApp
      // remounts this view per view.id — the listener (and its writes) die with
      // the instance; the same rationale membersReqRef documents for its token
      get<CommunityDetailData>(`/api/communities/${activeId}`)
        .then((d) => {
          setDetail(d);
          setDetailError(null);
          setLikedIds(new Set(d.likedIds ?? []));
        })
        .catch(() => {
          /* keep what's on screen; the next poll/retry carries the truth */
        });
      setMembersAttempt((a) => a + 1); // page-1 member grid refetch
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [activeId]);

  const loadMoreMembers = () => {
    // block while a page-1 refetch is in flight — its response must win
    if (!activeId || membersLoadingMore || membersLoading) return;
    const req = ++membersReqRef.current;
    const next = membersPage + 1;
    setMembersLoadingMore(true);
    get<CommunityMembersPageDTO>(`/api/communities/${activeId}/members?page=${next}&limit=24`)
      .then((d) => {
        if (membersReqRef.current !== req) return; // superseded
        setMembers((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          return [...prev, ...d.members.filter((m) => !seen.has(m.id))];
        });
        setMembersTotal(d.total);
        setMembersHasMore(d.hasMore);
        setMembersPage(next);
        setMembersError(false);
      })
      .catch(() => {
        if (membersReqRef.current !== req) return; // superseded
        setMembersError(true);
      })
      // unconditional: the Load more button must never wedge disabled
      .finally(() => setMembersLoadingMore(false));
  };

  const retryDetail = () => {
    setDetailError(null);
    setDetail(null);
    setDetailAttempt((a) => a + 1);
  };

  // [B-1/R31] debounced search of publicly listed experiences for the composer
  // picker — the same public endpoint Discover uses (APPROVED rows only), so a
  // host can never surface their own PENDING listing here even in dev
  useEffect(() => {
    if (!expPanelOpen) return;
    const q = expQuery.trim();
    if (q.length < 2) {
      setExpResults([]);
      setExpSearching(false);
      return;
    }
    setExpSearching(true);
    let alive = true; // [R31-R M2] out-of-order responses must not overwrite newer results
    const t = setTimeout(() => {
      get<ExperienceDTO[]>(
        `/api/experiences?q=${encodeURIComponent(q)}&limit=8&sort=trending`
      )
        .then((rows) => {
          if (alive) setExpResults(Array.isArray(rows) ? rows.slice(0, 8) : []);
        })
        .catch(() => {
          if (alive) setExpResults([]);
        })
        .finally(() => {
          if (alive) setExpSearching(false);
        });
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [expQuery, expPanelOpen]);

  const toExperienceCard = (e: ExperienceDTO): ExperienceCardDTO => ({
    id: e.id,
    title: e.title,
    city: e.city,
    country: e.country,
    price: e.price,
    durationMins: e.durationMins,
    image: e.images[0] ?? null,
    rating: e.rating,
    reviewCount: e.reviewCount,
  });

  // browse is public (list + detail GETs are public reads): guests open any
  // community detail read-only. No view-level wall — mutations gate on action
  // instead (join/like/report/create each call requireAuth themselves).
  const openCommunity = (c: CommunityListItem) => {
    navigate({ name: "communities", id: c.id }); // pushes #/communities/:id
    setDetail(null);
    setDetailError(null);
    // [R36-REVIEW-W1] reset the leave-confirm state too: a browser-back while
    // the dialog is open would otherwise re-open it on the next community
    setLeaveConfirmOpen(false);
    // [B-2/R32] don't leak member-grid state across community views either
    setMembers([]);
    setMembersTotal(0);
    setMembersHasMore(false);
    setMembersPage(1);
    setMembersError(false);
    // [R31-R L1] don't leak composer attachment state across community views
    // (an experience picked for community A must not post into community B)
    setAttachedExp(null);
    setExpPanelOpen(false);
    setExpQuery("");
    setExpResults([]);
  };

  const applyJoined = (id: string, joined: boolean, delta: number) => {
    setList((prev) =>
      (prev ?? []).map((c) =>
        c.id === id ? { ...c, joined, memberCount: Math.max(0, c.memberCount + delta) } : c
      )
    );
    setDetail((prev) =>
      prev && prev.id === id
        ? { ...prev, joined, memberCount: Math.max(0, prev.memberCount + delta) }
        : prev
    );
  };

  const toggleMembership = async (target: { id: string; name: string; joined: boolean }) => {
    if (!user) {
      requireAuth("Sign in to join communities", () => { void toggleMembership(target); });
      return;
    }
    const joining = !target.joined;
    const delta = joining ? 1 : -1;
    applyJoined(target.id, joining, delta); // optimistic
    try {
      const res = await post<{ joined: boolean }>(`/api/communities/${target.id}`, {
        action: joining ? "join" : "leave",
      });
      applyJoined(target.id, res.joined, 0); // reconcile with server truth
      // [B-2/R32] own card appears/disappears — refetch member grid page 1
      setMembersAttempt((a) => a + 1);
      toast.success(joining ? `Welcome to ${target.name}` : `You left ${target.name}`);
    } catch (e) {
      applyJoined(target.id, target.joined, -delta); // revert
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    }
  };

  // [B-4/R41] post-notification mute — PATCHes the membership preference
  // (server 404s non-members), optimistic set + revert, server-echo toast.
  const toggleMute = async (target: { id: string; name: string; muted: boolean }) => {
    if (!user) return; // the toggle only renders for signed-in members
    const next = !target.muted;
    setDetail((prev) =>
      prev && prev.id === target.id ? { ...prev, muted: next } : prev
    ); // optimistic
    try {
      const res = await patch<{ muted: boolean }>(`/api/communities/${target.id}`, {
        muted: next,
      });
      setDetail((prev) =>
        prev && prev.id === target.id ? { ...prev, muted: res.muted } : prev
      ); // reconcile with server truth
      toast.success(
        next
          ? `New posts in ${target.name} are muted`
          : `You'll be notified about new posts in ${target.name}`
      );
    } catch (e) {
      setDetail((prev) =>
        prev && prev.id === target.id ? { ...prev, muted: target.muted } : prev
      ); // revert
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    }
  };

  const likePost = async (p: PostDTO) => {
    if (!user) {
      requireAuth("Sign in to like posts", () => { void likePost(p); });
      return;
    }
    const wasLiked = likedIds.has(p.id);
    const delta = wasLiked ? -1 : 1;
    const setLikes = (likes: number) =>
      setDetail((prev) =>
        prev
          ? { ...prev, posts: prev.posts.map((x) => (x.id === p.id ? { ...x, likes } : x)) }
          : prev
      );
    setLikes(Math.max(0, p.likes + delta)); // optimistic
    setLikedIds((prev) => {
      const next = new Set(prev);
      if (wasLiked) next.delete(p.id);
      else next.add(p.id);
      return next;
    });
    try {
      // server is the source of truth: PATCH toggles the like per user
      const res = await patch<{ likes: number; liked: boolean }>(`/api/posts/${p.id}`);
      setLikes(res.likes);
      setLikedIds((prev) => {
        const next = new Set(prev);
        if (res.liked) next.add(p.id);
        else next.delete(p.id);
        return next;
      });
    } catch (e) {
      setLikes(Math.max(0, p.likes)); // revert
      setLikedIds((prev) => {
        const next = new Set(prev);
        if (wasLiked) next.add(p.id);
        else next.delete(p.id);
        return next;
      });
      toast.error(e instanceof Error ? e.message : "Could not update like");
    }
  };

  const submitPost = async () => {
    if (!user || !detail) return;
    const body = postBody.trim();
    if (body.length < 2) {
      toast.error("Posts need at least 2 characters");
      return;
    }
    setPosting(true);
    try {
      const res = await post<{ id: string }>(`/api/communities/${detail.id}/posts`, {
        body,
        // [B-1/R31] attach the picked listing; server re-validates APPROVED
        ...(attachedExp ? { experienceId: attachedExp.id } : {}),
      });
      const author: HostSummary = {
        id: user.id,
        name: user.name,
        avatarColor: user.avatarColor,
        bio: user.bio,
        city: user.city,
        country: user.country,
        rating: user.rating,
        reviewCount: user.reviewCount,
        isHost: user.isHost,
        accountType: user.accountType,
        languages: user.languages,
        responseRate: user.responseRate,
        createdAt: user.createdAt,
      };
      const created: PostDTO = {
        id: res.id,
        body,
        likes: 0,
        createdAt: new Date().toISOString(),
        author,
        communityId: detail.id,
        experience: attachedExp, // card renders immediately (server mirrors it)
      };
      setDetail((prev) => (prev ? { ...prev, posts: [created, ...prev.posts] } : prev));
      setList((prev) =>
        (prev ?? []).map((c) =>
          c.id === detail.id ? { ...c, postCount: (c.postCount ?? 0) + 1 } : c
        )
      );
      setPostBody("");
      setAttachedExp(null);
      setExpPanelOpen(false);
      setExpQuery("");
      toast.success("Posted");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not post");
    } finally {
      setPosting(false);
    }
  };

  const handleCreated = (c: CommunityListItem) => {
    setList((prev) => [c, ...(prev ?? [])]);
    navigate({ name: "communities", id: c.id }); // open the new community
    setDetail(null);
  };

  const reportPost = (p: PostDTO) => {
    if (!user) {
      requireAuth("Sign in to report posts", () => reportPost(p));
      return;
    }
    setReportTarget({ type: "POST", id: p.id, label: "post" });
  };

  // [A3-M4/R63] communities are reportable (admin moderation lane renders
  // the queue side) — the same requireAuth gate and dialog grammar reportPost
  // uses, aimed at the community itself
  const reportCommunity = (id: string) => {
    if (!user) {
      requireAuth("Sign in to report this community", () => reportCommunity(id));
      return;
    }
    setReportTarget({ type: "COMMUNITY", id, label: "community" });
  };

  const deletePost = async (p: PostDTO) => {
    setDeleting(true);
    try {
      await del(`/api/posts/${p.id}`);
      setDetail((prev) =>
        prev ? { ...prev, posts: prev.posts.filter((x) => x.id !== p.id) } : prev
      );
      setList((prev) =>
        (prev ?? []).map((c) =>
          c.id === detail?.id
            ? { ...c, postCount: Math.max(0, (c.postCount ?? 1) - 1) }
            : c
        )
      );
      toast.success("Post deleted");
      setDeleteTarget(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete post");
    } finally {
      setDeleting(false);
    }
  };

  // ---------- detail state ----------

  if (activeId) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <Button
          variant="ghost"
          size="sm"
          className="-ms-2 rounded-full"
          onClick={() => {
            navigate({ name: "communities" }, false); // back to the list, hash synced
            setDetail(null);
          }}
        >
          <ArrowLeft size={16} />
          All communities
        </Button>

        {!detail ? (
          detailError ? (
            // [R25] inline retry keeps the page alive — no toast-and-bounce;
            // [R36/QA2-4] the body carries the server's own message
            <EmptyState
              icon={RefreshCw}
              title="Couldn't open this community"
              body={detailError}
              action={
                <Button variant="flame" className="rounded-full" onClick={retryDetail}>
                  Retry
                </Button>
              }
              className="mt-4"
            />
          ) : (
          <div className="mt-4 space-y-4" aria-busy="true" aria-label="Loading community">
            <div className="rounded-2xl border border-border bg-card p-6">
              <div className="flex items-center gap-4">
                <div className="vybe-skeleton h-20 w-20 rounded-2xl" />
                <div className="flex-1 space-y-2.5">
                  <div className="vybe-skeleton h-6 w-1/2 rounded" />
                  <div className="vybe-skeleton h-4 w-3/4 rounded" />
                  <div className="vybe-skeleton h-4 w-1/3 rounded" />
                </div>
              </div>
            </div>
            <div className="vybe-skeleton h-32 rounded-2xl" />
            <div className="vybe-skeleton h-24 rounded-2xl" />
          </div>
          )
        ) : (
          <>
            {/* hero band */}
            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="mt-3 rounded-2xl border border-border bg-card p-5 sm:p-6"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <CommunityTile icon={detail.icon} tint={categoryColorVar(tileCatFor(detail))} size="lg" />
                <div className="min-w-0 flex-1">
                  <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{detail.name}</h1>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {detail.description}
                  </p>
                  <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <Users size={13} />
                    {detail.memberCount} {detail.memberCount === 1 ? "member" : "members"}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col gap-2 sm:items-end">
                  {detail.joined ? (
                    // [R36/QA3-7] leave is destructive: confirm first (the
                    // delete-post AlertDialog pattern, same file); join stays one-tap
                    <>
                      <Button
                        onClick={() => setLeaveConfirmOpen(true)}
                        className="rounded-full text-muted-foreground"
                        variant="ghost"
                        size="sm"
                      >
                        Leave
                      </Button>
                      <AlertDialog open={leaveConfirmOpen} onOpenChange={setLeaveConfirmOpen}>
                        <AlertDialogContent
                          className="rounded-3xl sm:max-w-md"
                          // [W3-rest-2/R54] R48-c pattern: the trigger-less AlertDialog's
                          // default close-focus is the no-trigger no-op (focus lands on
                          // <body>); Dialog-family parity restores the captured
                          // hero-band Leave opener instead
                          onCloseAutoFocus={(e) => {
                            e.preventDefault();
                            const opener = leaveOpenerRef.current;
                            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
                          }}
                        >
                          <AlertDialogHeader>
                            <AlertDialogTitle className="font-display">Leave {detail.name}?</AlertDialogTitle>
                            <AlertDialogDescription>
                              You'll stop seeing this community in your list. You can rejoin anytime.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() =>
                                toggleMembership({ id: detail.id, name: detail.name, joined: detail.joined })
                              }
                              className={cn(buttonVariants({ variant: "destructive" }), "rounded-xl font-bold")}
                            >
                              Leave
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </>
                  ) : (
                    <Button
                      onClick={() =>
                        toggleMembership({ id: detail.id, name: detail.name, joined: detail.joined })
                      }
                      className="rounded-full"
                      variant="flame"
                    >
                      Join community
                    </Button>
                  )}
                  {/* [B-4/R41] RETURN loop mute — members only: silence the
                      new-post fanout without leaving; server PATCH is the
                      source of truth, detail.muted mirrors it */}
                  {detail.joined && (
                    <Button
                      onClick={() =>
                        toggleMute({ id: detail.id, name: detail.name, muted: !!detail.muted })
                      }
                      className="rounded-full text-muted-foreground"
                      variant="ghost"
                      size="sm"
                      aria-pressed={!!detail.muted}
                      aria-label={detail.muted ? `Unmute new-post alerts for ${detail.name}` : `Mute new-post alerts for ${detail.name}`}
                    >
                      {detail.muted ? <Bell size={14} className="me-1.5" /> : <BellOff size={14} className="me-1.5" />}
                      {/* [R45-C12] compact labels — the aria-label above carries the
                          long form */}
                      {detail.muted ? "Muted" : "Mute"}
                    </Button>
                  )}
                  {/* [A3-M4/R63] report the community itself — the same ghost
                      icon-button grammar as the feed's report-post trigger;
                      guests hit the requireAuth gate (reportPost pattern) */}
                  <button
                    type="button"
                    onClick={() => reportCommunity(detail.id)}
                    aria-label={`Report community ${detail.name}`}
                    className="relative grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring before:absolute before:-inset-1.5 before:rounded-full before:content-['']"
                  >
                    <Flag size={15} aria-hidden />
                  </button>
                </div>
              </div>
              {detail.tags.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-1.5 border-t border-border pt-4">
                  {detail.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold text-muted-foreground"
                    >
                      <InterestIcon tag={t} size={13} className="inline align-[-2px] me-1" aria-hidden />
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </motion.section>

            {/* composer / guest locked hint / join hint */}
            {detail.joined ? (
              <div className="mt-5 rounded-2xl border border-border bg-card p-4">
                <div className="flex gap-3">
                  <Avatar name={user?.name ?? "?"} color={user?.avatarColor ?? "#FF5A30"} size={36} />
                  <div className="min-w-0 flex-1">
                    <Textarea
                      value={postBody}
                      onChange={(e) => setPostBody(e.target.value)}
                      rows={3}
                      maxLength={1000}
                      placeholder={`Share something with ${detail.name}…`}
                      aria-label="Write a post"
                    />
                    {/* [B-1/R31] attach a publicly listed experience to the post */}
                    {attachedExp ? (
                      <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-border bg-muted/50 p-2">
                        {attachedExp.image ? (
                          <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-muted">
                            <VybeImage src={attachedExp.image} alt="" sizes="88px" className="object-cover" />
                          </span>
                        ) : (
                          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                            <MapPin size={16} aria-hidden />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{attachedExp.title}</span>
                          <span className="block text-xs text-muted-foreground">
                            {/* [R36/QA1-7] SAR display convention via the
                                shared formatter (was raw "${price}") */}
                            {attachedExp.city} · from {formatPrice(attachedExp.price)}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setAttachedExp(null)}
                          aria-label="Remove attached experience"
                          className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <X size={15} aria-hidden />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setExpPanelOpen((o) => !o);
                          setExpQuery("");
                          setExpResults([]);
                        }}
                        aria-expanded={expPanelOpen}
                        aria-controls="attach-experience-panel"
                        className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-input px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-primary/50 hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Plus size={13} aria-hidden /> Attach an experience
                      </button>
                    )}
                    {expPanelOpen && !attachedExp && (
                      <div id="attach-experience-panel" className="mt-2 rounded-xl border border-border bg-card p-2">
                        <div className="relative">
                          <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
                          <Input
                            value={expQuery}
                            onChange={(e) => setExpQuery(e.target.value)}
                            placeholder="Search experiences to share…"
                            aria-label="Search experiences to share"
                            className="ps-9"
                            autoFocus
                          />
                        </div>
                        {expQuery.trim().length >= 2 && (
                          <div className="mt-2 max-h-56 space-y-1 overflow-y-auto vybe-scroll">
                            {expSearching && expResults.length === 0 ? (
                              <p className="px-2 py-3 text-center text-xs text-muted-foreground">Searching…</p>
                            ) : expResults.length === 0 ? (
                              <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                                No public experiences match — try another word
                              </p>
                            ) : (
                              expResults.map((e) => (
                                <button
                                  key={e.id}
                                  type="button"
                                  onClick={() => {
                                    setAttachedExp(toExperienceCard(e));
                                    setExpPanelOpen(false);
                                    setExpQuery("");
                                    setExpResults([]);
                                  }}
                                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg p-2 text-start transition hover:bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {e.images[0] ? (
                                    <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md bg-muted">
                                      <VybeImage src={e.images[0]} alt="" sizes="80px" className="object-cover" />
                                    </span>
                                  ) : (
                                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
                                      <MapPin size={14} aria-hidden />
                                    </span>
                                  )}
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-semibold">{e.title}</span>
                                    <span className="block text-xs text-muted-foreground">{e.city} · {e.durationMins} min</span>
                                  </span>
                                  <span className="shrink-0 text-xs font-bold">{formatPrice(e.price)}</span>
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">{postBody.length}/1000</span>
                      <Button
                        variant="flame"
                        className="rounded-full"
                        disabled={posting || postBody.trim().length < 2}
                        onClick={submitPost}
                      >
                        {posting ? "Posting…" : "Post"}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            ) : !user ? (
              // guests browse the feed read-only: one slim locked row in place
              // of the composer (posting needs sign-in + membership, so the
              // button reuses the gated join flow with pendingAction replay)
              <div className="mt-5 flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                  <Lock size={14} aria-hidden />
                </span>
                <p className="min-w-0 flex-1 text-sm text-muted-foreground">
                  Sign in to share with this crew
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0 rounded-full"
                  onClick={() =>
                    toggleMembership({ id: detail.id, name: detail.name, joined: detail.joined })
                  }
                >
                  Join community
                </Button>
              </div>
            ) : (
              <div className="mt-5">
                <EmptyState
                  icon={Lock}
                  title="Join the conversation"
                  body={`Members of ${detail.name} can post updates, share tips and plan meetups.`}
                  action={
                    <Button
                      variant="flame"
                      className="rounded-full"
                      onClick={() =>
                        toggleMembership({ id: detail.id, name: detail.name, joined: detail.joined })
                      }
                    >
                      Join community
                    </Button>
                  }
                />
              </div>
            )}

            {/* posts feed */}
            <h2 className="mt-6 font-display text-lg font-bold">
              Posts{" "}
              <span className="ms-1 text-sm font-semibold text-muted-foreground">
                {detail.posts.length}
              </span>
            </h2>
            {/* [R45-C1/C3] the feed is the page's primary object: posts flow
                flat over hairlines (the R44 detail-reviews pattern) instead of
                box-in-box cards trapped in a 384px inner scroll window; the
                attach card stays the ONE boxed element per post */}
            <div className="mt-3 divide-y divide-border/60">
              {detail.posts.length === 0 ? (
                <EmptyState
                  icon={MessageSquare}
                  title="No posts yet"
                  body={
                    detail.joined
                      ? "Be the first to say hi and kick things off!"
                      : "Join to kick things off!"
                  }
                  className="p-6 sm:p-8"
                />
              ) : (
                detail.posts.map((p) => {
                  const liked = likedIds.has(p.id);
                  const isOwnPost = !!user && p.author.id === user.id;
                  const canDelete =
                    !!user && (isOwnPost || user.role === "ADMIN");
                  return (
                    <article
                      key={p.id}
                      // [R61 polish/R63] selector hook for the admin report→post
                      // focus (focusReportedPost querySelector path —
                      // AdminDashboard lane swaps its hunt to this attribute)
                      data-post-id={p.id}
                      className="-mx-2 rounded-xl px-2 py-4 first:pt-2 transition hover:bg-muted/40"
                    >
                      <div className="flex items-center gap-2.5">
                        {/* [R14-C] author identity opens their public profile
                            (own posts included — viewing your profile is fine) */}
                        <button
                          type="button"
                          onClick={() => navigate({ name: "profile", id: p.author.id })}
                          aria-label={`View profile of ${p.author.name}`}
                          className="group flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Avatar name={p.author.name} color={p.author.avatarColor} size={34} />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold group-hover:text-primary group-hover:underline">
                              {p.author.name}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {relativeTime(p.createdAt)}
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => likePost(p)}
                          aria-pressed={liked}
                          aria-label={liked ? "Unlike post" : `Like post by ${p.author.name}`}
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold transition",
                            liked
                              ? "bg-heart/10 text-heart-strong"
                              : "text-muted-foreground hover:bg-heart/10 hover:text-heart-strong"
                          )}
                        >
                          <Heart
                            size={15}
                            className={liked ? "fill-heart-strong text-heart-strong" : ""}
                          />
                          {p.likes}
                        </button>
                        {!isOwnPost && (
                          <button
                            type="button"
                            onClick={() => reportPost(p)}
                            aria-label={`Report post by ${p.author.name}`}
                            className="relative grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring before:absolute before:-inset-1.5 before:rounded-full before:content-['']"
                          >
                            <Flag size={15} aria-hidden />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            aria-label="Delete post"
                            className="relative grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive outline-none focus-visible:ring-2 focus-visible:ring-ring before:absolute before:-inset-1.5 before:rounded-full before:content-['']"
                          >
                            <Trash2 size={15} aria-hidden />
                          </button>
                        )}
                      </div>
                      <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed">{p.body}</p>
                      {/* [B-1/R31] attached experience card — one open target,
                          routes to the same experience view as Discover */}
                      {p.experience && (
                        <button
                          type="button"
                          onClick={() => navigate({ name: "experience", id: p.experience!.id })}
                          aria-label={`View experience: ${p.experience.title}`}
                          className="mt-3 flex w-full cursor-pointer items-stretch gap-3 overflow-hidden rounded-xl bg-muted/50 p-2 text-start transition hover:bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {p.experience.image ? (
                            <span className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-muted sm:h-[72px] sm:w-[72px]">
                              <VybeImage src={p.experience.image} alt="" sizes="144px" className="object-cover" />
                            </span>
                          ) : (
                            <span className="grid h-16 w-16 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground sm:h-[72px] sm:w-[72px]">
                              <MapPin size={18} aria-hidden />
                            </span>
                          )}
                          <span className="flex min-w-0 flex-1 flex-col justify-center">
                            <span className="truncate text-sm font-semibold">{p.experience.title}</span>
                            <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                              <MapPin size={11} aria-hidden /> {p.experience.city}, {p.experience.country}
                            </span>
                            <span className="mt-1 flex items-center gap-2 text-xs">
                              <span className="inline-flex items-center gap-0.5 font-semibold text-foreground">
                                <Star size={11} className="fill-foreground" aria-hidden /> {p.experience.rating.toFixed(1)}
                              </span>
                              <span className="text-muted-foreground">({p.experience.reviewCount})</span>
                              <span className="font-bold">from {formatPrice(p.experience.price)}</span>
                            </span>
                          </span>
                        </button>
                      )}
                    </article>
                  );
                })
              )}
            </div>

            {/* [B-2/R32] member grid — the CONNECT stage finally shows who's
                here, not just who posted; cards open public profiles like the
                feed's author identity [R14-C lineage] */}
            <h2 className="mt-6 font-display text-lg font-bold">
              Members{" "}
              <span className="ms-1 text-sm font-semibold text-muted-foreground">
                {membersTotal}
              </span>
            </h2>
            <div className="mt-3 rounded-2xl border border-border bg-card p-4">
              {membersError ? (
                <div className="flex flex-col items-center gap-2 py-4">
                  <p className="text-sm text-muted-foreground">Couldn't load members.</p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    onClick={() => {
                      setMembersError(false);
                      setMembersAttempt((a) => a + 1);
                    }}
                  >
                    <RefreshCw size={14} aria-hidden /> Retry
                  </Button>
                </div>
              ) : membersLoading && members.length === 0 ? ( // [R33] skeleton only for an empty grid — a join/leave refetch keeps the loaded grid visible (A4-5 pattern; agent-A finding 3)
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4" aria-busy="true" aria-label="Loading members">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="flex flex-col items-center gap-2 rounded-xl p-2">
                      <div className="vybe-skeleton h-11 w-11 rounded-full" />
                      <div className="vybe-skeleton h-3 w-3/4 rounded" />
                    </div>
                  ))}
                </div>
              ) : members.length === 0 ? (
                <p className="py-3 text-center text-sm text-muted-foreground">
                  Nobody here yet — be the first to join.
                </p>
              ) : (
                <div className="max-h-96 overflow-y-auto vybe-scroll">
                  <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                    {members.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => navigate({ name: "profile", id: m.id })}
                        aria-label={`View profile of ${m.name}`}
                        className="flex cursor-pointer flex-col items-center gap-1 rounded-xl p-2 transition hover:bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Avatar name={m.name} color={m.avatarColor} size={44} />
                        <span className="w-full truncate text-center text-xs font-semibold">{m.name}</span>
                        <span className="text-[10px] text-muted-foreground">Joined {joinedMonth(m.joinedAt)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {/* [R45-C1] Load-more is a sibling of the capped member scroller —
                  it rode inside it before, hiding under the inner scrollbar */}
              {members.length > 0 && membersHasMore && (
                <div className="mt-3 flex justify-center">
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    disabled={membersLoadingMore}
                    onClick={loadMoreMembers}
                  >
                    {membersLoadingMore ? "Loading…" : "Load more members"}
                  </Button>
                </div>
              )}
            </div>

            {/* report dialog + author-delete confirm (B1); [A3-M4/R63] the
                dialog is target-generic — feed posts and the community
                itself both report through it */}
            <ReportDialog
              target={reportTarget}
              onClose={() => setReportTarget(null)}
            />
            <AlertDialog
              open={!!deleteTarget}
              onOpenChange={(o) => {
                if (!o) setDeleteTarget(null);
              }}
            >
              <AlertDialogContent
                className="rounded-3xl sm:max-w-md"
                // [W3-rest-2/R54] R48-c pattern: the trigger-less AlertDialog's
                // default close-focus is the no-trigger no-op (focus lands on
                // <body>); Dialog-family parity restores the captured
                // post-row Delete opener (a successful delete unmounts the row,
                // so the contains guard no-ops there — accepted R48 W2 class)
                onCloseAutoFocus={(e) => {
                  e.preventDefault();
                  const opener = deleteOpenerRef.current;
                  if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
                }}
              >
                <AlertDialogHeader>
                  <AlertDialogTitle className="font-display">Delete this post?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This permanently removes your post from {detail.name} along with its likes.
                    This cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={(e) => {
                      e.preventDefault();
                      if (deleteTarget) void deletePost(deleteTarget);
                    }}
                    disabled={deleting}
                    className={cn(buttonVariants({ variant: "destructive" }), "rounded-xl font-bold")}
                  >
                    {deleting ? "Deleting…" : "Delete post"}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
      </div>
    );
  }

  // ---------- list state ----------

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <PageHeader
        title="Communities"
        subtitle="Find your crew"
        actions={
          <Button
            variant="flame"
            className="rounded-full"
            onClick={() => {
              if (!user) {
                requireAuth("Sign in to create a community", () => setCreateOpen(true));
                return;
              }
              setCreateOpen(true);
            }}
          >
            <Plus size={16} />
            Create community
          </Button>
        }
      />

      {/* [R45-C7] the 3-card "why crews" strip pushed ~270px of decorative
          boxes above the real grid at 390px; signed-in users get nothing (the
          subtitle carries the value prop), guests get one quiet line */}
      {!user && (
        <p className="mt-4 text-xs text-muted-foreground">
          Tips from locals · find your crew · friendships that outlast the trip.
        </p>
      )}

      {/* community grid */}
      {!list ? (
        <div
          className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
          aria-busy="true"
          aria-label="Loading communities"
        >
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center gap-3">
                <div className="vybe-skeleton h-16 w-16 rounded-2xl" />
                <div className="flex-1 space-y-2">
                  <div className="vybe-skeleton h-4 w-3/4 rounded" />
                  <div className="vybe-skeleton h-3 w-1/2 rounded" />
                </div>
              </div>
              <div className="mt-4 space-y-2">
                <div className="vybe-skeleton h-3 w-full rounded" />
                <div className="vybe-skeleton h-3 w-5/6 rounded" />
              </div>
              <div className="mt-4 vybe-skeleton h-9 w-full rounded-full" />
            </div>
          ))}
        </div>
      ) : listLoadError && list.length === 0 ? (
        // fetch failure: retry block instead of the empty state (A4-5)
        <div className="mt-8">
          <EmptyState
            icon={Users}
            title="Couldn't load communities"
            body="Check your connection and try again."
            action={
              <Button variant="outline" className="rounded-full" onClick={() => void loadList()}>
                Retry
              </Button>
            }
          />
        </div>
      ) : list.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            icon={Users}
            title="No communities yet"
            body="Start the first crew."
            action={
              <Button
                variant="flame"
                className="rounded-full"
                onClick={() => {
                  if (!user) {
                    requireAuth("Sign in to create a community", () => setCreateOpen(true));
                    return;
                  }
                  setCreateOpen(true);
                }}
              >
                <Plus size={16} />
                Create community
              </Button>
            }
          />
        </div>
      ) : (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {list.map((c) => (
            <CommunityCard
              key={c.id}
              community={c}
              onOpen={() => openCommunity(c)}
              onToggle={() =>
                toggleMembership({ id: c.id, name: c.name, joined: !!c.joined })
              }
            />
          ))}
        </div>
      )}

      <CreateCommunityDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={handleCreated}
      />
    </div>
  );
}

// ---------- list card ----------

function CommunityCard({
  community,
  onOpen,
  onToggle,
}: {
  community: CommunityListItem;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const tileCat = tileCatFor(community);
  const tint = categoryColorVar(tileCat);
  return (
    <article
      className="relative flex flex-col rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary/40"
    >
      {/* stretched overlay keeps one interactive target: Join button opts back in (D-12) */}
      <button
        type="button"
        className="absolute inset-0 z-0 cursor-pointer rounded-2xl focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring"
        aria-label={`Open community ${community.name}`}
        onClick={onOpen}
      />

      <div className="pointer-events-none relative z-10 flex flex-1 flex-col">
        <div className="flex items-start gap-3">
          <CommunityTile icon={community.icon} tint={tint} />
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-display font-bold">{community.name}</h3>
            <p className="mt-0.5 line-clamp-2 text-sm leading-snug text-muted-foreground">
              {community.description}
            </p>
          </div>
        </div>

        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Users size={12} />
            {community.memberCount} {community.memberCount === 1 ? "member" : "members"}
          </span>
          <span className="inline-flex items-center gap-1">
            <MessageSquare size={12} />
            {community.postCount ?? 0} {community.postCount === 1 ? "post" : "posts"}
          </span>
        </p>

        {community.tags.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {community.tags.slice(0, 3).map((t) => (
              <span
                key={t}
                className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-muted-foreground"
                /* [R36/QA1-3] token-driven chip: base tint background + the
                   -strong text variant restores AA at 11px (and lifts in dark) */
                style={{
                  background: `color-mix(in srgb, ${tint} 8%, transparent)`,
                  color: categoryTextColorVar(tileCat),
                }}
              >
                {t}
              </span>
            ))}
          </div>
        )}

        <div className="mt-4 flex-1" />
        {/* [R45-C6] Join is a compact end-of-card pill, not a full-width volt
            CTA — a 3×4 grid used to show up to 12 competing primary buttons;
            joined demotes to a quiet non-interactive chip (Leave lives in the
            detail hero, guarded by its confirm dialog) */}
        {community.joined ? (
          <span className="pointer-events-none inline-flex items-center gap-1 self-start rounded-full px-3 py-1.5 text-xs font-semibold text-muted-foreground">
            <Check size={13} aria-hidden /> Joined
          </span>
        ) : (
          <Button
            variant="flame"
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            className="pointer-events-auto relative z-20 self-start rounded-full"
          >
            Join
          </Button>
        )}
      </div>
    </article>
  );
}

// ---------- report dialog (mirrors the ExperienceView report flow) ----------
// [A3-M4/R63] generalized from posts to any reportable target: feed rows
// and the community hero CTA share this one dialog — communities are
// reportable (admin moderation lane renders the queue side)

const REPORT_REASONS = [
  { v: "inappropriate", l: "Inappropriate" },
  { v: "scam", l: "Scam" },
  { v: "misleading", l: "Misleading" },
  { v: "safety", l: "Safety" },
  { v: "spam", l: "Spam" },
  { v: "other", l: "Other" },
] as const;

function ReportDialog({
  target: reported,
  onClose,
}: {
  target: ReportTarget | null;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<string>(REPORT_REASONS[0].v);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);

  // [W3-rest/R53] R48-c focus-restore: the opener is the post's Report button
  // (the feed keeps the post row mounted while the dialog runs). The iso
  // layout effect captures activeElement before Radix's passive mount-focus
  // steals it; the guest path re-invokes reportPost after sign-in, so the
  // capture is whatever the auth modal left focused — the contains guard
  // keeps that harmless (accepted R48 W2 class).
  // [A3-M4/R63] the hero band's report-community button is an opener now
  // too — it also stays mounted, so the same capture/guard applies.
  const openerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!reported) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [reported]);

  useEffect(() => {
    if (reported) {
      setReason(REPORT_REASONS[0].v);
      setDetails("");
      setBusy(false);
    }
  }, [reported]);

  const submit = async () => {
    if (!reported) return;
    setBusy(true);
    try {
      // POST/COMMUNITY are valid reports targetTypes (src/app/api/reports/
      // route.ts TARGET_LOOKUPS; [A3-M4/R63] the backend lane registers
      // COMMUNITY); reason comes from the same enum the API validates. A
      // duplicate pending report resolves to 200 {duplicate: true} — the
      // same-envelope success path below, no separate branch needed
      await post("/api/reports", {
        targetType: reported.type,
        targetId: reported.id,
        reason,
        details: details || undefined,
      });
      toast.success("Report submitted: our trust & safety team will review it");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not submit report");
    } finally {
      setBusy(false);
    }
  };

  return (
    // open is driven by the destructured alias `reported` — referencing
    // `post` here would resolve to the imported api helper (always truthy),
    // pinning the dialog open forever (the bug this line once carried);
    // [A3-M4/R63] the prop generalized to `target`, the alias stays
    <Dialog open={!!reported} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="rounded-3xl sm:max-w-md"
        // [W3-rest/R53] R48-c pattern: replace Radix's no-trigger no-op (focus
        // lands on <body>) with the captured post-row Report opener
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const opener = openerRef.current;
          if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          {/* [A3-M4/R63] the target's label drives the noun ("post" /
              "community"); the optional chain keeps the closed dialog's
              render null-safe (the prop can be null between targets) */}
          <DialogTitle className="font-display">Report this {reported?.label}</DialogTitle>
          <DialogDescription>
            Our trust & safety team reviews every report within 24 hours.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {REPORT_REASONS.map(({ v, l }) => (
              <button
                key={v}
                type="button"
                onClick={() => setReason(v)}
                aria-pressed={reason === v}
                className={cn(
                  "flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition",
                  reason === v
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-input hover:border-primary/50"
                )}
              >
                {l}
              </button>
            ))}
          </div>
          <Textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Anything else we should know? (optional)"
            rows={3}
            maxLength={500}
            aria-label="Additional details for the report"
            className="rounded-xl"
          />
          <Button
            onClick={submit}
            disabled={busy}
            variant="flame"
            className="w-full rounded-xl"
          >
            {busy ? "Sending…" : "Submit report"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------- create dialog ----------

function CreateCommunityDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (c: CommunityListItem) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState(CREATE_ICON_KEYS[0]);
  const iconRefs = useRef<(HTMLButtonElement | null)[]>([]); // [C-F13] roving tabindex focus targets
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const SelectedIcon = CREATE_ICON_MAP[icon] ?? Compass;

  // [W3-rest/R53] R48-c focus-restore: the opener is the "Create community"
  // button (header CTA or the empty-state action), still mounted behind the
  // dialog; after a successful create the view switches into the new
  // community and the restore no-ops (accepted R48 W2 class).
  const openerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!open) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  useEffect(() => {
    if (open) {
      setName("");
      setDescription("");
      setIcon(CREATE_ICON_KEYS[0]);
      setTags([]);
      setError(null);
    }
  }, [open]);

  const toggleTag = (tag: string) => {
    setTags((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      if (prev.length >= MAX_CREATE_TAGS) {
        toast.error(`Pick up to ${MAX_CREATE_TAGS} tags`);
        return prev;
      }
      return [...prev, tag];
    });
  };

  const submit = async () => {
    const nameT = name.trim();
    const descT = description.trim();
    if (nameT.length < 4 || nameT.length > 60) {
      setError("Community name must be 4 to 60 characters");
      return;
    }
    if (descT.length < 20 || descT.length > 600) {
      setError("Description must be 20 to 600 characters");
      return;
    }
    if (tags.length === 0) {
      setError("Pick at least one tag so people can find your crew");
      return;
    }
    setBusy(true);
    try {
      const res = await post<{ id: string }>("/api/communities", {
        name: nameT,
        description: descT,
        icon,
        tags,
      });
      toast.success(`${nameT} is live! You're the first member`);
      onCreated({
        id: res.id,
        name: nameT,
        slug: slugify(nameT),
        description: descT,
        icon,
        tags,
        memberCount: 1,
        joined: true,
        postCount: 0,
      });
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create community");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto vybe-scroll rounded-3xl sm:max-w-lg"
        // [W3-rest/R53] R48-c pattern: replace Radix's no-trigger no-op (focus
        // lands on <body>) with the captured Create-community opener
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const opener = openerRef.current;
          if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle className="font-display">Start a community</DialogTitle>
          <DialogDescription>
            Gather people around a vibe: you become the first member automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="community-name">Name</Label>
            <Input
              id="community-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder="e.g. Lisbon Sunset Chasers"
              className="h-11 rounded-xl"
            />
            <p className="text-end text-xs text-muted-foreground">{name.length}/60</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="community-description">Description</Label>
            <Textarea
              id="community-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={600}
              rows={4}
              placeholder="What's the vibe? Who should join and what will you do together?"
              className="rounded-xl"
            />
            <p className="text-end text-xs text-muted-foreground">{description.length}/600</p>
          </div>

          <div className="space-y-1.5">
            <Label>
              <SelectedIcon size={14} className="me-1 text-primary" aria-hidden /> Icon
            </Label>
            <div className="grid grid-cols-8 gap-1.5" role="radiogroup" aria-label="Community icon">
              {CREATE_ICON_KEYS.map((key, i) => {
                const Icon = CREATE_ICON_MAP[key];
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={icon === key}
                    aria-label={`Icon ${key}`}
                    onClick={() => setIcon(key)}
                    onKeyDown={(e) => {
                      // [C-F13] arrows select + focus the adjacent icon
                      const next = adjacentRadioIndex(e.key, CREATE_ICON_KEYS.indexOf(icon), CREATE_ICON_KEYS.length);
                      if (next < 0) return;
                      e.preventDefault();
                      setIcon(CREATE_ICON_KEYS[next]);
                      iconRefs.current[next]?.focus();
                    }}
                    tabIndex={icon === key ? 0 : -1}
                    ref={(el) => { iconRefs.current[i] = el; }}
                    className={cn(
                      "grid h-11 w-11 place-items-center rounded-xl border transition-colors",
                      icon === key
                        ? "border-primary bg-accent"
                        : "border-border bg-card hover:border-primary/50"
                    )}
                  >
                    <Icon size={22} aria-hidden />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5">
              <Tag size={14} className="text-primary" /> Tags
              <span className="ms-auto text-xs font-normal text-muted-foreground">
                {tags.length}/{MAX_CREATE_TAGS}
              </span>
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {INTEREST_OPTIONS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTag(tag)}
                  className={cn(
                    "rounded-full border px-2.5 py-1.5 text-xs font-semibold transition",
                    tags.includes(tag)
                      ? "border-primary bg-accent text-accent-foreground"
                      : "border-input bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground"
                  )}
                  aria-pressed={tags.includes(tag)}
                >
                  <InterestIcon tag={tag} size={13} aria-hidden /> {tag}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-destructive/10 px-3.5 py-2.5 text-sm font-medium text-destructive-strong"
            >
              {error}
            </p>
          )}

          <Button
            variant="flame"
            onClick={submit}
            disabled={busy}
            className="h-12 w-full rounded-xl text-base"
          >
            {busy ? "Creating…" : "Create community"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
