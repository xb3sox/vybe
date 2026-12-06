import { and, count, desc, eq, inArray, sql } from "@workspace/db";
import { experience, review, user } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode, UserRole } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { publicName } from "../../lib/public-name";
import { isPublic, pick, selectCards, toCard } from "../experiences/queries";
import { isVerifiedHost } from "../experiences/verified-host";
import { authorIsActive } from "../reviews/aggregate";
import { PROFILE_LISTINGS_LIMIT, PROFILE_REVIEWS_PAGE_SIZE } from "./schema";

import type { OwnProfileDto, PublicProfileDto } from "./schema";

const notFound = () =>
  new HttpException(HttpStatusCode.NOT_FOUND, { code: "error.notFound" });

/** Guests are shown by first name only. */
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/**
 * The public profile of an active account. Unknown, suspended and deleted
 * accounts are all the same 404. Only the columns below ever leave the database.
 */
export const getPublicProfile = async (
  id: string,
  locale: string,
  page: number,
): Promise<PublicProfileDto> => {
  const [row] = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
      bio: user.bio,
      role: user.role,
      createdAt: user.createdAt,
      banned: user.banned,
      deletedAt: user.deletedAt,
      isVerified: isVerifiedHost(user.id),
    })
    .from(user)
    .where(eq(user.id, id));

  if (!row || row.banned || row.deletedAt) throw notFound();

  const received = and(
    eq(experience.hostId, id),
    isPublic,
    eq(review.hidden, false),
    authorIsActive,
  );

  const [listings, listingTotals, stats, reviews, reviewTotals] =
    await Promise.all([
      selectCards()
        .where(and(eq(experience.hostId, id), isPublic))
        .orderBy(desc(experience.popularity), desc(experience.id))
        .limit(PROFILE_LISTINGS_LIMIT),
      db
        .select({ value: count() })
        .from(experience)
        .where(and(eq(experience.hostId, id), isPublic)),
      db
        .select({
          average: sql<number>`coalesce(avg(${review.rating}), 0)::real`,
          total: count(),
        })
        .from(review)
        .innerJoin(experience, eq(experience.id, review.experienceId))
        .innerJoin(user, eq(user.id, review.authorId))
        .where(received),
      db
        .select({
          id: review.id,
          rating: review.rating,
          comment: review.comment,
          createdAt: review.createdAt,
          hostReply: review.hostReply,
          slug: experience.slug,
          titleAr: experience.titleAr,
          titleEn: experience.titleEn,
          authorId: review.authorId,
        })
        .from(review)
        .innerJoin(experience, eq(experience.id, review.experienceId))
        .innerJoin(user, eq(user.id, review.authorId))
        .where(received)
        .orderBy(desc(review.createdAt), desc(review.id))
        .limit(PROFILE_REVIEWS_PAGE_SIZE)
        .offset((page - 1) * PROFILE_REVIEWS_PAGE_SIZE),
      db
        .select({ value: count() })
        .from(review)
        .innerJoin(experience, eq(experience.id, review.experienceId))
        .innerJoin(user, eq(user.id, review.authorId))
        .where(received),
    ]);

  const authors = await authorNames(reviews.map((item) => item.authorId));

  return {
    id: row.id,
    name: publicName(row.name, row.email),
    image: row.image,
    bio: row.bio?.trim() || null,
    memberSince: row.createdAt.toISOString(),
    isHost: row.role === UserRole.HOST,
    isVerified: row.isVerified,
    rating: {
      average: Math.round((stats[0]?.average ?? 0) * 10) / 10,
      count: stats[0]?.total ?? 0,
    },
    listings: listings.map((card) => toCard(card, locale)),
    listingCount: listingTotals[0]?.value ?? 0,
    reviews: {
      items: reviews.map((item) => {
        const author = authors.get(item.authorId);

        return {
          id: item.id,
          rating: item.rating,
          comment: item.comment,
          createdAt: item.createdAt.toISOString(),
          author: {
            name: author?.deleted ? "" : firstName(author?.name ?? ""),
            image: author?.deleted ? null : (author?.image ?? null),
          },
          experience: {
            slug: item.slug,
            title: pick(locale, item.titleAr, item.titleEn),
          },
          hostReply: item.hostReply,
        };
      }),
      page,
      pageSize: PROFILE_REVIEWS_PAGE_SIZE,
      total: reviewTotals[0]?.value ?? 0,
    },
  };
};

const authorNames = async (ids: string[]) => {
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    return new Map<
      string,
      { name: string; image: string | null; deleted: boolean }
    >();
  }

  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
      deletedAt: user.deletedAt,
    })
    .from(user)
    .where(inArray(user.id, unique));

  return new Map(
    rows.map((row) => [
      row.id,
      {
        name: publicName(row.name, row.email),
        image: row.image,
        deleted: row.deletedAt !== null,
      },
    ]),
  );
};

export const getOwnProfile = async (userId: string): Promise<OwnProfileDto> => {
  const [row] = await db
    .select({
      id: user.id,
      name: user.name,
      image: user.image,
      bio: user.bio,
    })
    .from(user)
    .where(eq(user.id, userId));

  if (!row) throw notFound();

  return row;
};

/** Display name and bio. Plain text only (validated by the route schema). */
export const updateOwnProfile = async (
  userId: string,
  input: { name?: string; bio?: string },
): Promise<OwnProfileDto> => {
  const [row] = await db
    .update(user)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.bio !== undefined ? { bio: input.bio || null } : {}),
    })
    .where(eq(user.id, userId))
    .returning({
      id: user.id,
      name: user.name,
      image: user.image,
      bio: user.bio,
    });

  if (!row) throw notFound();

  return row;
};
