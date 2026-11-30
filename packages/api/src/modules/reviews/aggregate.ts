import { and, asc, count, eq, inArray, or, sql } from "@workspace/db";
import { experience, review, user } from "@workspace/db/schema";

import type { Tx } from "../notifications/notify";

/**
 * Lock order (shared with moderation): the LISTING row first, then review rows.
 * Concurrent writers on one listing queue up and each recomputes from committed data.
 */
export const lockExperience = async (tx: Tx, experienceId: string) => {
  await tx
    .select({ id: experience.id })
    .from(experience)
    .where(eq(experience.id, experienceId))
    .for("update");
};

/** Reviews by a suspended account are not public: rows, counts and ratings all skip them. */
export const authorIsActive = sql`${user.banned} IS NOT TRUE`;

/** Rating aggregate over VISIBLE reviews only. Call with the listing row locked. */
export const refreshRating = async (tx: Tx, experienceId: string) => {
  const [stats] = await tx
    .select({
      average: sql<number>`coalesce(avg(${review.rating}), 0)::real`,
      total: count(),
    })
    .from(review)
    .innerJoin(user, eq(user.id, review.authorId))
    .where(
      and(
        eq(review.experienceId, experienceId),
        eq(review.hidden, false),
        authorIsActive,
      ),
    );

  await tx
    .update(experience)
    .set({
      ratingAverage: stats?.average ?? 0,
      reviewCount: stats?.total ?? 0,
    })
    .where(eq(experience.id, experienceId));
};

/**
 * An author was suspended or restored: refresh every listing they reviewed. Listings are
 * locked one at a time in id order (the listing-first lock order, deadlock-free).
 */
export const refreshAuthorRatings = async (tx: Tx, authorId: string) => {
  const rows = await tx
    .selectDistinct({ id: review.experienceId })
    .from(review)
    .where(eq(review.authorId, authorId))
    .orderBy(asc(review.experienceId));

  for (const { id } of rows) {
    await lockExperience(tx, id);
    await refreshRating(tx, id);
  }
};

/**
 * Suspend / unsuspend touch two sets of listings: the ones the account reviewed (rating
 * refresh) and the ones it hosts (pause / restore). Lock their union up front, in id
 * order, so two of these running at once (hosts who reviewed each other) cannot deadlock.
 * Call after the account row is locked (user → listing order).
 */
export const lockReviewedAndHostedListings = async (tx: Tx, userId: string) => {
  await tx
    .select({ id: experience.id })
    .from(experience)
    .where(
      or(
        eq(experience.hostId, userId),
        inArray(
          experience.id,
          tx
            .select({ id: review.experienceId })
            .from(review)
            .where(eq(review.authorId, userId)),
        ),
      ),
    )
    .orderBy(asc(experience.id))
    .for("update");
};
