import "server-only";
import { Prisma } from "@prisma/client";
import { parseJsonArray, centsToDollars } from "./api-helpers";

// ---------- entity serializers (shared across API routes) ----------

/**
 * Explicit user column whitelist used for every host/guest/author fetch.
 * NEVER select `*` on User — it would over-fetch passwordHash and other
 * sensitive columns. Reuse this in every `include: { host: true }`-style spot.
 */
export const HOST_SELECT = {
  id: true,
  name: true,
  avatarColor: true,
  bio: true,
  city: true,
  country: true,
  rating: true,
  reviewCount: true,
  isHost: true,
  accountType: true,
  languages: true,
  responseRate: true,
  createdAt: true,
} as const;

export type HostRecord = Prisma.UserGetPayload<{ select: typeof HOST_SELECT }>;

export function serializeHost(u: {
  id: string;
  name: string;
  avatarColor: string;
  bio: string | null;
  city: string | null;
  country: string | null;
  rating: number;
  reviewCount: number;
  isHost: boolean;
  accountType: string;
  languages: string;
  responseRate: number;
  createdAt: Date;
}) {
  return {
    id: u.id,
    name: u.name,
    avatarColor: u.avatarColor,
    bio: u.bio,
    city: u.city,
    country: u.country,
    rating: u.rating,
    reviewCount: u.reviewCount,
    isHost: u.isHost,
    accountType: u.accountType,
    languages: parseJsonArray(u.languages),
    responseRate: u.responseRate,
    createdAt: u.createdAt.toISOString(),
  };
}

export function serializeExperience(e: {
  id: string;
  hostId: string;
  title: string;
  tagline: string;
  // [B14][TP1-4] the following fields are OPTIONAL in the input: the trimmed
  // list/recommendations selects omit them to slim the card payload. The
  // serializer tolerates their absence — undefined values are dropped from the
  // JSON body by JSON.stringify, so list items simply lack the keys while the
  // detail route (full record) still returns them. The ExperienceDTO type in
  // lib/types.ts stays UNCHANGED — components rely on the current shape.
  description?: string;
  category: string;
  tags: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  meetingPoint?: string | null;
  // [T2] DB stores integer cents — the serializer is the wire boundary
  priceCents: number;
  durationMins: number;
  maxGuests: number;
  minGuests: number;
  images: string;
  highlights?: string;
  included?: string;
  toBring?: string;
  status: string;
  featured: boolean;
  rating: number;
  reviewCount: number;
  popularity?: number;
  viewCount?: number;
  bookingCount: number;
  createdAt: Date;
  host?: Parameters<typeof serializeHost>[0];
  availability?: { startAt: Date; spotsLeft: number; status: string }[];
}) {
  const now = new Date();
  const upcoming = (e.availability || [])
    .filter((s) => s.status === "OPEN" && s.spotsLeft > 0 && s.startAt > now)
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());

  return {
    id: e.id,
    hostId: e.hostId,
    title: e.title,
    tagline: e.tagline,
    description: e.description, // [B14] omitted from trimmed list payloads
    category: e.category,
    tags: parseJsonArray(e.tags),
    city: e.city,
    country: e.country,
    lat: e.lat,
    lng: e.lng,
    meetingPoint: e.meetingPoint ?? null, // [B14] null when the select omits it
    price: centsToDollars(e.priceCents),
    durationMins: e.durationMins,
    maxGuests: e.maxGuests,
    minGuests: e.minGuests,
    images: parseJsonArray(e.images),
    highlights: parseJsonArray(e.highlights), // [B14] defaults to [] when omitted
    included: parseJsonArray(e.included),
    toBring: parseJsonArray(e.toBring),
    status: e.status,
    featured: e.featured,
    rating: e.rating,
    reviewCount: e.reviewCount,
    popularity: e.popularity ?? 0, // [B14] numeric defaults keep the DTO shape
    viewCount: e.viewCount ?? 0,
    bookingCount: e.bookingCount,
    createdAt: e.createdAt.toISOString(),
    host: e.host ? serializeHost(e.host) : undefined,
    nextSlotAt: upcoming[0]?.startAt.toISOString() ?? null,
    spotsLeftNext: upcoming[0]?.spotsLeft ?? null,
  };
}

// ---------- [B-1/R31] slim experience card for community-post attachments ----------
// Only the fields the inline card renders — NOT the full serializeExperience
// (status/lat/availability are irrelevant inside a feed and widen the payload).
// Only APPROVED experiences get attached (guarded at post-create), so the card
// never leaks a PENDING/REJECTED listing.
export function serializeExperienceCard(e: {
  id: string;
  title: string;
  city: string;
  country: string;
  priceCents: number;
  durationMins: number;
  images: string;
  rating: number;
  reviewCount: number;
}) {
  const [firstImage] = parseJsonArray(e.images);
  return {
    id: e.id,
    title: e.title,
    city: e.city,
    country: e.country,
    price: centsToDollars(e.priceCents),
    durationMins: e.durationMins,
    image: firstImage ?? null,
    rating: e.rating,
    reviewCount: e.reviewCount,
  };
}

export type BookingWithRelations = Prisma.BookingGetPayload<{
  include: {
    experience: true;
    slot: true;
    host: { select: typeof HOST_SELECT };
    review: true;
    payment: true;
  };
}>;

export function serializeBooking(b: BookingWithRelations) {
  // [T2] DB stores integer cents — every money field converts to wire dollars here
  return {
    id: b.id,
    code: b.code,
    status: b.status,
    guests: b.guests,
    unitPrice: centsToDollars(b.unitPriceCents),
    subtotal: centsToDollars(b.subtotalCents),
    serviceFee: centsToDollars(b.serviceFeeCents),
    totalAmount: centsToDollars(b.totalCents),
    refundAmount: centsToDollars(b.refundCents),
    createdAt: b.createdAt.toISOString(),
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
    cancelReason: b.cancelReason,
    experience: {
      id: b.experience.id,
      title: b.experience.title,
      images: parseJsonArray(b.experience.images),
      city: b.experience.city,
      country: b.experience.country,
      category: b.experience.category,
      durationMins: b.experience.durationMins,
      lat: b.experience.lat,
      lng: b.experience.lng,
    },
    slot: {
      id: b.slot.id,
      startAt: b.slot.startAt.toISOString(),
      status: b.slot.status,
      // [B-9] shared remaining seats: lets the trips amend-dialog cap the
      // party stepper at what the slot can actually seat (the booking's own
      // seats are already decremented from this counter)
      spotsLeft: b.slot.spotsLeft,
    },
    host: serializeHost(b.host),
    review: b.review
      ? { id: b.review.id, rating: b.review.rating, comment: b.review.comment }
      : null,
    payment: b.payment
      ? {
          cardBrand: b.payment.cardBrand,
          cardLast4: b.payment.cardLast4,
          transactionId: b.payment.transactionId,
          status: b.payment.status,
          refundAmount: centsToDollars(b.payment.refundCents),
        }
      : null,
  };
}
