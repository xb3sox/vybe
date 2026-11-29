import { and, count, eq, sql } from "@workspace/db";
import { experience, review } from "@workspace/db/schema";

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

/** Rating aggregate over VISIBLE reviews only. Call with the listing row locked. */
export const refreshRating = async (tx: Tx, experienceId: string) => {
  const [stats] = await tx
    .select({
      average: sql<number>`coalesce(avg(${review.rating}), 0)::real`,
      total: count(),
    })
    .from(review)
    .where(
      and(eq(review.experienceId, experienceId), eq(review.hidden, false)),
    );

  await tx
    .update(experience)
    .set({
      ratingAverage: stats?.average ?? 0,
      reviewCount: stats?.total ?? 0,
    })
    .where(eq(experience.id, experienceId));
};
