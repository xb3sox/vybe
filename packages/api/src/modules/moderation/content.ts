import { and, count, desc, eq, sql } from "@workspace/db";
import {
  community,
  communityPost,
  experience,
  report,
  review,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  NotificationType,
  ReportStatus,
  ReportTargetType,
} from "@workspace/shared/constants";

import { conflict, notFound, notifyUser, writeAudit } from "./audit";
import { ContentKind } from "./schemas";

import type { AuditActor, Tx } from "./audit";
import type { contentQuerySchema } from "./schemas";
import type { AnyColumn } from "@workspace/db";
import type * as z from "zod";

type ContentQuery = z.infer<typeof contentQuerySchema>;

const REPORT_TARGET = {
  [ContentKind.POST]: ReportTargetType.POST,
  [ContentKind.REVIEW]: ReportTargetType.REVIEW,
} as const;

const excerpt = (column: typeof communityPost.body | typeof review.comment) =>
  sql<string>`left(${column}, 400)`;

const hiddenFilter = (
  column: typeof communityPost.hidden | typeof review.hidden,
  hidden: ContentQuery["hidden"],
) => (hidden ? eq(column, hidden === "true") : undefined);

const openReportsFor = (kind: ContentKind, id: AnyColumn) =>
  sql<number>`(select count(*)::int from ${report} where ${report.targetType} = ${REPORT_TARGET[kind]} and ${report.targetId} = ${id} and ${report.status} = ${ReportStatus.OPEN})`;

export const getContent = async ({
  page,
  perPage,
  kind,
  hidden,
}: ContentQuery) => {
  const offset = (page - 1) * perPage;

  if (kind === ContentKind.POST) {
    const where = hiddenFilter(communityPost.hidden, hidden);
    const [items, total] = await Promise.all([
      db
        .select({
          id: communityPost.id,
          body: excerpt(communityPost.body),
          hidden: communityPost.hidden,
          createdAt: communityPost.createdAt,
          authorId: user.id,
          authorName: user.name,
          communityNameAr: community.nameAr,
          communityNameEn: community.nameEn,
          openReports: openReportsFor(kind, communityPost.id),
        })
        .from(communityPost)
        .innerJoin(user, eq(user.id, communityPost.authorId))
        .innerJoin(community, eq(community.id, communityPost.communityId))
        .where(where)
        .orderBy(desc(communityPost.createdAt))
        .limit(perPage)
        .offset(offset),
      db.select({ value: count() }).from(communityPost).where(where),
    ]);

    return {
      kind,
      items: items.map((item) => ({
        ...item,
        rating: null,
        titleAr: null,
        titleEn: null,
      })),
      total: total[0]?.value ?? 0,
      page,
      perPage,
    };
  }

  const where = hiddenFilter(review.hidden, hidden);
  const [items, total] = await Promise.all([
    db
      .select({
        id: review.id,
        body: excerpt(review.comment),
        rating: review.rating,
        hidden: review.hidden,
        createdAt: review.createdAt,
        authorId: user.id,
        authorName: user.name,
        titleAr: experience.titleAr,
        titleEn: experience.titleEn,
        openReports: openReportsFor(kind, review.id),
      })
      .from(review)
      .innerJoin(user, eq(user.id, review.authorId))
      .innerJoin(experience, eq(experience.id, review.experienceId))
      .where(where)
      .orderBy(desc(review.createdAt))
      .limit(perPage)
      .offset(offset),
    db.select({ value: count() }).from(review).where(where),
  ]);

  return {
    kind,
    items: items.map((item) => ({
      ...item,
      communityNameAr: null,
      communityNameEn: null,
    })),
    total: total[0]?.value ?? 0,
    page,
    perPage,
  };
};

/** Aggregates on the listing must ignore hidden reviews. */
const refreshRating = async (tx: Tx, experienceId: string) => {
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

export interface HiddenChange {
  readonly ownerId: string;
  readonly changed: boolean;
}

/**
 * Hides or restores one post or review. `changed` is false when it already was in that state
 * (conditional `WHERE hidden = <old>`), so a double click can never act twice.
 */
export const setHidden = async (
  tx: Tx,
  { kind, id, hidden }: { kind: ContentKind; id: string; hidden: boolean },
): Promise<HiddenChange> => {
  if (kind === ContentKind.POST) {
    const [updated] = await tx
      .update(communityPost)
      .set({ hidden })
      .where(and(eq(communityPost.id, id), eq(communityPost.hidden, !hidden)))
      .returning({ ownerId: communityPost.authorId });

    if (updated) {
      return { ownerId: updated.ownerId, changed: true };
    }

    const [existing] = await tx
      .select({ ownerId: communityPost.authorId })
      .from(communityPost)
      .where(eq(communityPost.id, id));

    if (!existing) {
      throw notFound();
    }

    return { ownerId: existing.ownerId, changed: false };
  }

  /* Lock the listing BEFORE the review write and the aggregate, so concurrent moderators
   * of reviews on one listing queue up and each sees the other's committed change. */
  const [target] = await tx
    .select({ experienceId: review.experienceId })
    .from(review)
    .where(eq(review.id, id));

  if (target) {
    await tx
      .select({ id: experience.id })
      .from(experience)
      .where(eq(experience.id, target.experienceId))
      .for("update");
  }

  const [updated] = await tx
    .update(review)
    .set({ hidden })
    .where(and(eq(review.id, id), eq(review.hidden, !hidden)))
    .returning({
      ownerId: review.authorId,
      experienceId: review.experienceId,
    });

  if (updated) {
    await refreshRating(tx, updated.experienceId);
    return { ownerId: updated.ownerId, changed: true };
  }

  const [existing] = await tx
    .select({ ownerId: review.authorId })
    .from(review)
    .where(eq(review.id, id));

  if (!existing) {
    throw notFound();
  }

  return { ownerId: existing.ownerId, changed: false };
};

/** Tells the author their content was hidden or restored (no copy stored). */
export const notifyContentChange = (
  tx: Tx,
  {
    ownerId,
    kind,
    hidden,
    reason,
  }: { ownerId: string; kind: ContentKind; hidden: boolean; reason: string },
) =>
  notifyUser(tx, {
    userId: ownerId,
    type: NotificationType.ADMIN,
    data: {
      event: hidden ? "content.hidden" : "content.restored",
      kind,
      reason,
    },
  });

export const moderateContent = ({
  kind,
  id,
  hidden,
  reason,
  actor,
}: {
  kind: ContentKind;
  id: string;
  hidden: boolean;
  reason: string;
  actor: AuditActor;
}) =>
  db.transaction(async (tx) => {
    const result = await setHidden(tx, { kind, id, hidden });

    if (!result.changed) {
      throw conflict();
    }

    await writeAudit(tx, actor, {
      action: `${kind.toLowerCase()}.${hidden ? "hide" : "restore"}`,
      targetType: kind.toLowerCase(),
      targetId: id,
      metadata: { reason, ownerId: result.ownerId },
    });
    await notifyContentChange(tx, {
      ownerId: result.ownerId,
      kind,
      hidden,
      reason,
    });

    return { id, hidden };
  });
