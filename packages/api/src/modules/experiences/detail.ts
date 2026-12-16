import { and, asc, count, desc, eq, ne, sql } from "@workspace/db";
import {
  availabilitySlot,
  experience,
  review,
  slotPrice,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { SlotStatus } from "@workspace/shared/constants";

import { publicName } from "../../lib/public-name";
import { authorIsActive } from "../reviews/aggregate";
import {
  cardColumns,
  inBookingWindow,
  isPublic,
  pick,
  pickList,
  selectCards,
  toCard,
} from "./queries";
import { REVIEWS_PAGE_SIZE } from "./schema";
import { isVerifiedHost } from "./verified-host";

import type {
  ExperienceCardDto,
  ExperienceDetailDto,
  PublicHostDto,
  ReviewDto,
  ReviewPageDto,
  ReviewSummaryDto,
  SlotDto,
} from "./schema";

const MAX_SLOTS = 200;
const SIMILAR_LIMIT = 4;

/** Guests are shown by first name only. */
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

const visibleReviews = (experienceId: string) =>
  and(
    eq(review.experienceId, experienceId),
    eq(review.hidden, false),
    authorIsActive,
  );

/** Bookable-window, non-cancelled slots of a listing (optionally one of them). */
const selectSlots = (experienceId: string, slotId?: string) =>
  db
    .select({
      id: availabilitySlot.id,
      startsAt: availabilitySlot.startsAt,
      endsAt: availabilitySlot.endsAt,
      seatsLeft: availabilitySlot.seatsLeft,
      status: availabilitySlot.status,
      priceHalalas: slotPrice.priceHalalas,
    })
    .from(availabilitySlot)
    .leftJoin(slotPrice, eq(slotPrice.slotId, availabilitySlot.id))
    .where(
      and(
        eq(availabilitySlot.experienceId, experienceId),
        ne(availabilitySlot.status, SlotStatus.CANCELLED),
        inBookingWindow,
        slotId ? eq(availabilitySlot.id, slotId) : undefined,
      ),
    );

/**
 * Upcoming open slots with live seat counts, soonest first.
 * Sold-out slots stay in the list (seatsLeft 0) so the page can say so.
 * An invited slot (#81) is added even when it falls past the cap.
 */
export const getSlots = async (
  experienceId: string,
  includeSlotId?: string,
): Promise<SlotDto[]> => {
  const rows = await selectSlots(experienceId)
    .orderBy(asc(availabilitySlot.startsAt))
    .limit(MAX_SLOTS);

  if (includeSlotId && !rows.some((row) => row.id === includeSlotId)) {
    /* Only a session that can still be booked: open, with seats (#131). */
    const extra = await selectSlots(experienceId, includeSlotId).limit(1);
    rows.push(
      ...extra.filter(
        (row) => row.status === SlotStatus.OPEN && row.seatsLeft > 0,
      ),
    );
  }

  return rows.map((row) => ({
    id: row.id,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    seatsLeft: row.status === SlotStatus.OPEN ? row.seatsLeft : 0,
    priceHalalas: row.priceHalalas,
  }));
};

export const getReviewSummary = async (
  experienceId: string,
): Promise<ReviewSummaryDto> => {
  const rows = await db
    .select({ rating: review.rating, count: count() })
    .from(review)
    .innerJoin(user, eq(user.id, review.authorId))
    .where(visibleReviews(experienceId))
    .groupBy(review.rating);

  const distribution: ReviewSummaryDto["distribution"] = [0, 0, 0, 0, 0];
  let total = 0;
  let sum = 0;

  for (const row of rows) {
    if (row.rating < 1 || row.rating > 5) continue;
    distribution[row.rating - 1] = row.count;
    total += row.count;
    sum += row.rating * row.count;
  }

  return {
    average: total > 0 ? Math.round((sum / total) * 10) / 10 : 0,
    count: total,
    distribution,
  };
};

export const getReviews = async (
  experienceId: string,
  { page = 1, pageSize = REVIEWS_PAGE_SIZE } = {},
): Promise<ReviewPageDto> => {
  const [rows, totals] = await Promise.all([
    db
      .select({
        id: review.id,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
        hostReply: review.hostReply,
        hostRepliedAt: review.hostRepliedAt,
        authorName: user.name,
        authorEmail: user.email,
        authorImage: user.image,
        authorDeletedAt: user.deletedAt,
      })
      .from(review)
      .innerJoin(user, eq(user.id, review.authorId))
      .where(visibleReviews(experienceId))
      .orderBy(desc(review.createdAt), desc(review.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ total: count() })
      .from(review)
      .innerJoin(user, eq(user.id, review.authorId))
      .where(visibleReviews(experienceId)),
  ]);

  const items = rows.map<ReviewDto>((row) => ({
    id: row.id,
    rating: row.rating,
    comment: row.comment,
    createdAt: row.createdAt.toISOString(),
    author: {
      name: row.authorDeletedAt
        ? ""
        : firstName(publicName(row.authorName, row.authorEmail)),
      image: row.authorDeletedAt ? null : row.authorImage,
    },
    hostReply: row.hostReply,
    hostRepliedAt: row.hostRepliedAt?.toISOString() ?? null,
  }));

  return { items, page, pageSize, total: totals[0]?.total ?? 0 };
};

/** What a guest may know about a host. Never email, phone or account state. */
const getPublicHost = async (hostId: string): Promise<PublicHostDto | null> => {
  const [rows, listings] = await Promise.all([
    db
      .select({
        id: user.id,
        name: user.name,
        image: user.image,
        bio: user.bio,
        city: user.city,
        createdAt: user.createdAt,
        isVerified: isVerifiedHost(user.id),
      })
      .from(user)
      .where(eq(user.id, hostId))
      .limit(1),
    db
      .select({ total: count() })
      .from(experience)
      .where(and(isPublic, eq(experience.hostId, hostId))),
  ]);

  const host = rows[0];
  if (!host) return null;

  return {
    id: host.id,
    name: host.name,
    image: host.image,
    bio: host.bio,
    city: host.city,
    memberSince: host.createdAt.toISOString(),
    listingCount: listings[0]?.total ?? 0,
    isVerified: host.isVerified,
  };
};

const detailColumns = {
  ...cardColumns,
  hostId: experience.hostId,
  descriptionAr: experience.descriptionAr,
  descriptionEn: experience.descriptionEn,
  highlightsAr: experience.highlightsAr,
  highlightsEn: experience.highlightsEn,
  includedAr: experience.includedAr,
  includedEn: experience.includedEn,
  toBringAr: experience.toBringAr,
  toBringEn: experience.toBringEn,
  languages: experience.languages,
  district: experience.district,
  minGuests: experience.minGuests,
  cancellationPolicy: experience.cancellationPolicy,
  publishedAt: experience.publishedAt,
  updatedAt: experience.updatedAt,
};

/** A public listing by slug, or `null` (unknown, draft, paused, rejected…). */
export const getExperienceBySlug = async (
  slug: string,
  locale: string,
  /** Invited slot (#81) to include even past the slot cap. */
  includeSlotId?: string,
): Promise<ExperienceDetailDto | null> => {
  const [row] = await db
    .select(detailColumns)
    .from(experience)
    .where(and(isPublic, eq(experience.slug, slug)))
    .limit(1);

  if (!row) return null;

  const [host, slots, summary, reviews] = await Promise.all([
    getPublicHost(row.hostId),
    getSlots(row.id, includeSlotId),
    getReviewSummary(row.id),
    getReviews(row.id),
  ]);

  if (!host) return null;

  return {
    ...toCard(row, locale),
    description: pick(locale, row.descriptionAr, row.descriptionEn),
    highlights: pickList(locale, row.highlightsAr, row.highlightsEn),
    included: pickList(locale, row.includedAr, row.includedEn),
    toBring: pickList(locale, row.toBringAr, row.toBringEn),
    languages: row.languages,
    district: row.district,
    minGuests: row.minGuests,
    cancellationPolicy: row.cancellationPolicy,
    images: row.images,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    host,
    slots,
    reviews: { ...summary, items: reviews.items },
  };
};

/**
 * The exact meeting spot of a listing. NOT public: the anonymous API and the
 * experience page only ever show city + district.
 *
 * TODO(booking): call this from the booking confirmation / trip page, after
 * checking that the caller holds a confirmed booking for this listing (or is
 * its host or an admin). There is deliberately no route for it here.
 */
export const getMeetingPointForBooking = async (
  experienceId: string,
  locale: string,
) => {
  const [row] = await db
    .select({
      meetingPointAr: experience.meetingPointAr,
      meetingPointEn: experience.meetingPointEn,
      latitude: experience.latitude,
      longitude: experience.longitude,
    })
    .from(experience)
    .where(eq(experience.id, experienceId))
    .limit(1);

  if (!row) return null;

  return {
    meetingPoint: pick(locale, row.meetingPointAr, row.meetingPointEn) || null,
    latitude: row.latitude,
    longitude: row.longitude,
  };
};

/** Public id of a listing, for the slot and review sub-routes. */
export const getPublicExperienceId = async (slug: string) => {
  const [row] = await db
    .select({ id: experience.id })
    .from(experience)
    .where(and(isPublic, eq(experience.slug, slug)))
    .limit(1);

  return row?.id ?? null;
};

/** Same category first, then same city. Never the listing itself. */
export const getSimilarExperiences = async (
  slug: string,
  locale: string,
): Promise<ExperienceCardDto[]> => {
  const [source] = await db
    .select({
      id: experience.id,
      category: experience.category,
      city: experience.city,
    })
    .from(experience)
    .where(and(isPublic, eq(experience.slug, slug)))
    .limit(1);

  if (!source) return [];

  const rows = await selectCards()
    .where(
      and(
        isPublic,
        ne(experience.id, source.id),
        sql`(${experience.category} = ${source.category} or ${experience.city} = ${source.city})`,
      ),
    )
    .orderBy(
      desc(
        sql`(${experience.category} = ${source.category})::int + (${experience.city} = ${source.city})::int`,
      ),
      desc(experience.popularity),
      desc(experience.id),
    )
    .limit(SIMILAR_LIMIT);

  return rows.map((row) => toCard(row, locale));
};
