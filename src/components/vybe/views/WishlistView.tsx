"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Heart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useVybe } from "@/lib/store";
import { get } from "@/lib/api";
import { ExperienceCard, ExperienceCardSkeleton } from "../ExperienceCard";
import { SignInPrompt, EmptyState, PageHeader } from "../bits";
import type { ExperienceDTO } from "@/lib/types";

interface FavItem {
  id: string;
  title: string;
  tagline: string;
  category: string;
  city: string;
  country: string;
  price: number;
  rating: number;
  reviewCount: number;
  images: string[];
  durationMins: number;
  maxGuests: number;
  host: { id: string; name: string; avatarColor: string; accountType: string };
  nextSlotAt: string | null;
  spotsLeftNext: number | null;
}

// favorites rows are a trimmed projection, not full ExperienceDTOs: build the
// card-facing shape once per item (pure, no component state needed)
function dtoLike(f: FavItem): ExperienceDTO {
  return {
    id: f.id, hostId: f.host.id, title: f.title, tagline: f.tagline, description: "",
    category: f.category, tags: [], city: f.city, country: f.country, lat: 0, lng: 0,
    meetingPoint: null, price: f.price, durationMins: f.durationMins, maxGuests: f.maxGuests,
    minGuests: 1, images: f.images, highlights: [], included: [], toBring: [],
    status: "APPROVED", featured: false, rating: f.rating, reviewCount: f.reviewCount,
    popularity: 0, viewCount: 0, bookingCount: 0, createdAt: "",
    host: {
      id: f.host.id, name: f.host.name, avatarColor: f.host.avatarColor, bio: null,
      city: null, country: null, rating: 0, reviewCount: 0, isHost: true,
      accountType: f.host.accountType, languages: [], responseRate: 0, createdAt: "",
    },
    nextSlotAt: f.nextSlotAt,
    spotsLeftNext: f.spotsLeftNext,
  };
}

export function WishlistView() {
  // per-field selectors (Navbar convention): badge polls and unrelated writes
  // must not re-render this page; each slice is a stable reference
  const favorites = useVybe((s) => s.favorites);
  const toggleFavorite = useVybe((s) => s.toggleFavorite);
  const navigate = useVybe((s) => s.navigate);
  const user = useVybe((s) => s.user);
  const [items, setItems] = useState<FavItem[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    setLoadError(false);
    setItems(null);
    try {
      const data = await get<FavItem[]>("/api/favorites");
      setItems(data);
    } catch {
      setLoadError(true);
      setItems([]); // render the retry state, not skeletons
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void load();
  }, [user, load]);

  // Round-4 quality gate: stable callbacks for the memoized ExperienceCard.
  const removeFav = useCallback(async (id: string) => {
    // snapshot for rollback if the API call fails
    const snapshot = items;
    const idx = snapshot?.findIndex((f) => f.id === id) ?? -1;
    setItems((prev) => (prev ? prev.filter((f) => f.id !== id) : prev));
    try {
      await toggleFavorite(id); // server-reconciled toggle
      // [R36/QA1-14] unified removal toast (DiscoverView/ExperienceView copy)
      toast.success("Removed from wishlist");
    } catch (e) {
      // revert the optimistic removal — keep the item in the grid
      setItems((prev) => {
        const item = idx >= 0 ? snapshot?.[idx] : undefined;
        if (!prev || !item || prev.some((f) => f.id === id)) return prev;
        const next = [...prev];
        next.splice(Math.min(idx, next.length), 0, item);
        return next;
      });
      toast.error(e instanceof Error ? e.message : "Could not update wishlist");
    }
  }, [toggleFavorite, items]);

  const openExp = useCallback((id: string) => navigate({ name: "experience", id }), [navigate]);

  // [C-F] memoize the DTO mapping: a fresh ~30-field object per card per render
  // used to defeat ExperienceCard's React.memo, so every store write (incl.
  // badge polls) re-committed the whole grid. Keyed on the favorites data only;
  // favorited stays a cheap primitive read at render time.
  const cards = useMemo(
    () => (items ?? []).map((f) => ({ id: f.id, exp: dtoLike(f) })),
    [items]
  );

  if (!user) {
    return (
      <SignInPrompt
        title="Your wishlist awaits"
        message="Sign in to save experiences you love and find them here anytime."
        continueAction={() => navigate({ name: "wishlist" })}
      />
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <PageHeader
        title="Wishlist"
        subtitle={
          items
            ? `${items.length} saved ${items.length === 1 ? "experience" : "experiences"}`
            : undefined // [R23] no “Loading…” flash — the card skeletons below carry the state
        }
      />

      <div
        className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        aria-busy={!items || undefined}
        aria-label="Your wishlist"
      >
        {!items ? (
          // [R45 nit] skeletons render under the grid's own aria-busy — a
          // role="status" wrapper on display:contents can vanish from the AT
          // tree, so the grid carries the label instead
          <>
            {Array.from({ length: 4 }).map((_, i) => <ExperienceCardSkeleton key={i} />)}
          </>
        ) : loadError ? (
          // fetch failure — retry block instead of the empty state (D-8/D-21)
          <EmptyState
            icon={Heart}
            title="Couldn't load your wishlist"
            body="Check your connection and try again."
            action={
              <Button variant="outline" className="rounded-full" onClick={() => void load()}>
                Retry
              </Button>
            }
            className="col-span-full"
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Heart}
            title="Nothing saved yet"
            body="Tap the heart on any experience to keep it here."
            action={
              <Button variant="flame" className="rounded-full" onClick={() => navigate({ name: "discover" })}>
                Discover experiences
              </Button>
            }
            className="col-span-full"
          />
        ) : (
          <>
            {/* [R36/QA3-5] h1→h3 skip fix: the page header renders the h1, this
                sr-only h2 re-levels the saved-experience grid for AT users */}
            <h2 className="sr-only">Saved experiences</h2>
            {cards.map(({ id, exp }) => (
              <ExperienceCard
                key={id}
                exp={exp}
                favorited={favorites.includes(id)}
                onOpen={openExp}
                onToggleFavorite={removeFav}
              />
            ))}
          </>
        )}
      </div>
    </div>
  );
}
