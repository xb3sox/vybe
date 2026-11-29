import { and, count, desc, eq, sql } from "@workspace/db";
import { experience, favorite } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { isPublic, selectCards, toCard } from "../experiences/queries";
import { WISHLIST_MAX } from "./schema";

import type { ExperienceListDto } from "../experiences/schema";

/** Saved listings the public can still see (a paused or rejected one drops out quietly). */
export const listWishlist = async (
  userId: string,
  locale: string,
  { page, pageSize }: { page: number; pageSize: number },
): Promise<ExperienceListDto> => {
  const where = and(eq(favorite.userId, userId), isPublic);

  const [rows, totals] = await Promise.all([
    selectCards()
      .innerJoin(favorite, eq(favorite.experienceId, experience.id))
      .where(where)
      .orderBy(desc(favorite.createdAt), desc(experience.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ value: count() })
      .from(favorite)
      .innerJoin(experience, eq(experience.id, favorite.experienceId))
      .where(where),
  ]);
  const total = totals[0]?.value ?? 0;

  return {
    items: rows.map((row) => toCard(row, locale)),
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
};

/** Ids the heart buttons need to paint their state. Only the caller's own, capped. */
export const listWishlistIds = async (userId: string) => {
  const rows = await db
    .select({ id: favorite.experienceId })
    .from(favorite)
    .where(eq(favorite.userId, userId))
    .limit(WISHLIST_MAX);

  return rows.map((row) => row.id);
};

const fail = (status: HttpStatusCode, code: string) =>
  new HttpException(status, { code });

/** Idempotent: saving twice is one row (primary key = user + listing). */
export const saveExperience = async (userId: string, experienceId: string) => {
  const [target] = await db
    .select({ id: experience.id })
    .from(experience)
    .where(and(eq(experience.id, experienceId), isPublic));

  if (!target) {
    throw fail(HttpStatusCode.NOT_FOUND, "error.notFound");
  }

  await db.transaction(async (tx) => {
    /* Serialize per user so the cap holds under concurrent taps. */
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`wishlist:${userId}`}))`,
    );
    const [saved] = await tx
      .select({ value: count() })
      .from(favorite)
      .where(eq(favorite.userId, userId));

    if ((saved?.value ?? 0) >= WISHLIST_MAX) {
      const [existing] = await tx
        .select({ id: favorite.experienceId })
        .from(favorite)
        .where(
          and(
            eq(favorite.userId, userId),
            eq(favorite.experienceId, experienceId),
          ),
        );

      if (!existing) {
        throw fail(HttpStatusCode.CONFLICT, "wishlist:error.full");
      }
    }

    return tx
      .insert(favorite)
      .values({ userId, experienceId })
      .onConflictDoNothing()
      .returning({ id: favorite.experienceId });
  });

  return { experienceId, saved: true as boolean };
};

export const removeExperience = async (
  userId: string,
  experienceId: string,
) => {
  await db
    .delete(favorite)
    .where(
      and(eq(favorite.userId, userId), eq(favorite.experienceId, experienceId)),
    );

  return { experienceId, saved: false as boolean };
};
