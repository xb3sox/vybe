import { and, count, desc, eq, inArray, sql } from "@workspace/db";
import {
  community,
  communityPost,
  conversation,
  experience,
  message,
  report,
  review,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  ExperienceStatus,
  NotificationType,
  ReportStatus,
  ReportTargetType,
} from "@workspace/shared/constants";

import { conflict, invalid, notFound, notifyUser, writeAudit } from "./audit";
import { notifyContentChange, setHidden } from "./content";
import { ContentKind, ReportAction } from "./schemas";
import { suspendNonAdmin } from "./suspend";

import type { AuditActor, Tx } from "./audit";
import type { reportsQuerySchema } from "./schemas";
import type * as z from "zod";

type ReportsQuery = z.infer<typeof reportsQuerySchema>;

/** What a report points at, resolved for display. `ownerId` is who is answerable for it. */
export interface ReportTarget {
  readonly type: ReportTargetType;
  readonly id: string;
  readonly exists: boolean;
  readonly titleAr: string | null;
  readonly titleEn: string | null;
  readonly excerpt: string | null;
  readonly hidden: boolean | null;
  readonly status: string | null;
  readonly ownerId: string | null;
  readonly ownerName: string | null;
}

const gone = (type: ReportTargetType, id: string): ReportTarget => ({
  type,
  id,
  exists: false,
  titleAr: null,
  titleEn: null,
  excerpt: null,
  hidden: null,
  status: null,
  ownerId: null,
  ownerName: null,
});

const idsOf =
  (rows: { targetType: ReportTargetType; targetId: string }[]) =>
  (type: ReportTargetType) => [
    ...new Set(
      rows.filter((row) => row.targetType === type).map((row) => row.targetId),
    ),
  ];

const key = (type: ReportTargetType, id: string) => `${type}:${id}`;

/** Batch-loads the targets of a page of reports (one query per target type present). */
const loadTargets = async (
  rows: { targetType: ReportTargetType; targetId: string }[],
) => {
  const idsFor = idsOf(rows);
  const found = new Map<string, ReportTarget>();

  const experienceIds = idsFor(ReportTargetType.EXPERIENCE);
  if (experienceIds.length > 0) {
    const list = await db
      .select({
        id: experience.id,
        titleAr: experience.titleAr,
        titleEn: experience.titleEn,
        status: experience.status,
        ownerId: user.id,
        ownerName: user.name,
      })
      .from(experience)
      .innerJoin(user, eq(user.id, experience.hostId))
      .where(inArray(experience.id, experienceIds));

    for (const item of list) {
      found.set(key(ReportTargetType.EXPERIENCE, item.id), {
        ...gone(ReportTargetType.EXPERIENCE, item.id),
        exists: true,
        titleAr: item.titleAr,
        titleEn: item.titleEn,
        status: item.status,
        ownerId: item.ownerId,
        ownerName: item.ownerName,
      });
    }
  }

  const userIds = idsFor(ReportTargetType.USER);
  if (userIds.length > 0) {
    const list = await db
      .select({
        id: user.id,
        name: user.name,
        role: user.role,
        banned: user.banned,
      })
      .from(user)
      .where(inArray(user.id, userIds));

    for (const item of list) {
      found.set(key(ReportTargetType.USER, item.id), {
        ...gone(ReportTargetType.USER, item.id),
        exists: true,
        titleAr: item.name,
        titleEn: item.name,
        status: item.banned ? "SUSPENDED" : item.role,
        ownerId: item.id,
        ownerName: item.name,
      });
    }
  }

  const postIds = idsFor(ReportTargetType.POST);
  if (postIds.length > 0) {
    const list = await db
      .select({
        id: communityPost.id,
        body: sql<string>`left(${communityPost.body}, 400)`,
        hidden: communityPost.hidden,
        ownerId: user.id,
        ownerName: user.name,
        nameAr: community.nameAr,
        nameEn: community.nameEn,
      })
      .from(communityPost)
      .innerJoin(user, eq(user.id, communityPost.authorId))
      .innerJoin(community, eq(community.id, communityPost.communityId))
      .where(inArray(communityPost.id, postIds));

    for (const item of list) {
      found.set(key(ReportTargetType.POST, item.id), {
        ...gone(ReportTargetType.POST, item.id),
        exists: true,
        titleAr: item.nameAr,
        titleEn: item.nameEn,
        excerpt: item.body,
        hidden: item.hidden,
        ownerId: item.ownerId,
        ownerName: item.ownerName,
      });
    }
  }

  const reviewIds = idsFor(ReportTargetType.REVIEW);
  if (reviewIds.length > 0) {
    const list = await db
      .select({
        id: review.id,
        body: sql<string>`left(${review.comment}, 400)`,
        hidden: review.hidden,
        rating: review.rating,
        ownerId: user.id,
        ownerName: user.name,
        titleAr: experience.titleAr,
        titleEn: experience.titleEn,
      })
      .from(review)
      .innerJoin(user, eq(user.id, review.authorId))
      .innerJoin(experience, eq(experience.id, review.experienceId))
      .where(inArray(review.id, reviewIds));

    for (const item of list) {
      found.set(key(ReportTargetType.REVIEW, item.id), {
        ...gone(ReportTargetType.REVIEW, item.id),
        exists: true,
        titleAr: item.titleAr,
        titleEn: item.titleEn,
        excerpt: item.body,
        hidden: item.hidden,
        status: String(item.rating),
        ownerId: item.ownerId,
        ownerName: item.ownerName,
      });
    }
  }

  const communityIds = idsFor(ReportTargetType.COMMUNITY);
  if (communityIds.length > 0) {
    const list = await db
      .select({
        id: community.id,
        nameAr: community.nameAr,
        nameEn: community.nameEn,
        ownerId: community.createdById,
      })
      .from(community)
      .where(inArray(community.id, communityIds));

    for (const item of list) {
      found.set(key(ReportTargetType.COMMUNITY, item.id), {
        ...gone(ReportTargetType.COMMUNITY, item.id),
        exists: true,
        titleAr: item.nameAr,
        titleEn: item.nameEn,
        ownerId: item.ownerId,
      });
    }
  }

  const messageIds = idsFor(ReportTargetType.MESSAGE);
  if (messageIds.length > 0) {
    /* Only the reported message itself is shown to the admin, never the rest of the thread. */
    const list = await db
      .select({
        id: message.id,
        body: sql<string>`left(${message.body}, 400)`,
        ownerId: user.id,
        ownerName: user.name,
        titleAr: experience.titleAr,
        titleEn: experience.titleEn,
      })
      .from(message)
      .innerJoin(user, eq(user.id, message.senderId))
      .innerJoin(conversation, eq(conversation.id, message.conversationId))
      .leftJoin(experience, eq(experience.id, conversation.experienceId))
      .where(inArray(message.id, messageIds));

    for (const item of list) {
      found.set(key(ReportTargetType.MESSAGE, item.id), {
        ...gone(ReportTargetType.MESSAGE, item.id),
        exists: true,
        titleAr: item.titleAr,
        titleEn: item.titleEn,
        excerpt: item.body,
        ownerId: item.ownerId,
        ownerName: item.ownerName,
      });
    }
  }

  return (row: { targetType: ReportTargetType; targetId: string }) =>
    found.get(key(row.targetType, row.targetId)) ??
    gone(row.targetType, row.targetId);
};

export const getReports = async ({
  page,
  perPage,
  status,
  targetType,
}: ReportsQuery) => {
  const where = and(
    eq(report.status, status),
    targetType ? eq(report.targetType, targetType) : undefined,
  );

  const [rows, total, byType] = await Promise.all([
    db
      .select({
        id: report.id,
        targetType: report.targetType,
        targetId: report.targetId,
        reason: report.reason,
        status: report.status,
        createdAt: report.createdAt,
        reporterId: user.id,
        reporterName: user.name,
      })
      .from(report)
      .innerJoin(user, eq(user.id, report.reporterId))
      .where(where)
      .orderBy(desc(report.createdAt))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db.select({ value: count() }).from(report).where(where),
    db
      .select({ targetType: report.targetType, value: count() })
      .from(report)
      .where(eq(report.status, status))
      .groupBy(report.targetType),
  ]);

  const targetOf = await loadTargets(rows);

  return {
    items: rows.map((row) => ({ ...row, target: targetOf(row) })),
    total: total[0]?.value ?? 0,
    page,
    perPage,
    byType: Object.fromEntries(
      byType.map((row) => [row.targetType, row.value]),
    ) as Partial<Record<ReportTargetType, number>>,
  };
};

export const getReport = async (id: string) => {
  const [row] = await db
    .select({
      id: report.id,
      targetType: report.targetType,
      targetId: report.targetId,
      reason: report.reason,
      details: report.details,
      status: report.status,
      createdAt: report.createdAt,
      resolvedByName: report.resolvedByName,
      resolvedAt: report.resolvedAt,
      resolutionNote: report.resolutionNote,
      reporterId: user.id,
      reporterName: user.name,
    })
    .from(report)
    .innerJoin(user, eq(user.id, report.reporterId))
    .where(eq(report.id, id));

  if (!row) {
    throw notFound();
  }

  const targetOf = await loadTargets([row]);
  const [others] = await db
    .select({ value: count() })
    .from(report)
    .where(
      and(
        eq(report.targetType, row.targetType),
        eq(report.targetId, row.targetId),
      ),
    );

  return { ...row, target: targetOf(row), reportsOnTarget: others?.value ?? 0 };
};

const CONTENT_KIND: Partial<Record<ReportTargetType, ContentKind>> = {
  [ReportTargetType.POST]: ContentKind.POST,
  [ReportTargetType.REVIEW]: ContentKind.REVIEW,
};

/** Removes the reported content. Only listings, posts and reviews can be removed. */
const removeContent = async (
  tx: Tx,
  target: ReportTarget,
  reason: string,
  actor: AuditActor,
) => {
  const kind = CONTENT_KIND[target.type];

  if (kind) {
    const result = await setHidden(tx, { kind, id: target.id, hidden: true });
    if (result.changed) {
      /* Same entry the content queue writes, so a search by the content finds the removal. */
      await writeAudit(tx, actor, {
        action: `${kind.toLowerCase()}.hide`,
        targetType: kind.toLowerCase(),
        targetId: target.id,
        metadata: { reason, ownerId: result.ownerId, via: "report" },
      });
      await notifyContentChange(tx, {
        ownerId: result.ownerId,
        kind,
        hidden: true,
        reason,
      });
    }
    return;
  }

  if (target.type !== ReportTargetType.EXPERIENCE) {
    throw invalid("notRemovable");
  }

  const [paused] = await tx
    .update(experience)
    .set({
      status: ExperienceStatus.PAUSED,
      suspendedByAdmin: true,
      rejectionNote: reason,
      version: sql`${experience.version} + 1`,
    })
    .where(
      and(
        eq(experience.id, target.id),
        eq(experience.status, ExperienceStatus.APPROVED),
      ),
    )
    .returning({ hostId: experience.hostId, version: experience.version });

  if (!paused) {
    throw invalid("notRemovable");
  }

  await writeAudit(tx, actor, {
    action: "experience.suspend",
    targetType: "experience",
    targetId: target.id,
    metadata: {
      reason,
      from: ExperienceStatus.APPROVED,
      to: ExperienceStatus.PAUSED,
      version: paused.version,
      via: "report",
    },
  });

  await notifyUser(tx, {
    userId: paused.hostId,
    type: NotificationType.ADMIN,
    data: {
      event: "listing.suspend",
      experienceId: target.id,
      titleAr: target.titleAr,
      titleEn: target.titleEn,
      reason,
    },
    link: "/host/listings",
  });
};

const suspendOwner = async (
  tx: Tx,
  ownerId: string,
  actor: AuditActor,
  reason: string,
) => {
  if (ownerId === actor.id) {
    throw invalid("cannotSuspendSelf");
  }

  const suspended = await suspendNonAdmin(tx, { userId: ownerId, reason });
  await writeAudit(tx, actor, {
    action: "user.suspend",
    targetType: "user",
    targetId: ownerId,
    metadata: { reason, expiresAt: null, via: "report", ...suspended },
  });
};

export const resolveReport = ({
  id,
  action,
  reason,
  actor,
}: {
  id: string;
  action: ReportAction;
  reason: string;
  actor: AuditActor;
}) =>
  db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        targetType: report.targetType,
        targetId: report.targetId,
        reporterId: report.reporterId,
      })
      .from(report)
      .where(eq(report.id, id));

    if (!row) {
      throw notFound();
    }

    const targetOf = await loadTargets([row]);
    const target = targetOf(row);
    const dismissed = action === ReportAction.DISMISS;

    /* Claim the report first: only one admin can move it out of OPEN. */
    const [claimed] = await tx
      .update(report)
      .set({
        status: dismissed ? ReportStatus.DISMISSED : ReportStatus.RESOLVED,
        resolvedById: actor.id,
        resolvedByName: actor.name,
        resolvedAt: new Date(),
        resolutionNote: reason,
      })
      .where(and(eq(report.id, id), eq(report.status, ReportStatus.OPEN)))
      .returning({ id: report.id });

    if (!claimed) {
      throw conflict();
    }

    if (action === ReportAction.REMOVE_CONTENT) {
      await removeContent(tx, target, reason, actor);
    }

    if (action === ReportAction.WARN) {
      if (!target.ownerId) {
        throw invalid("noOwner");
      }

      await notifyUser(tx, {
        userId: target.ownerId,
        type: NotificationType.ADMIN,
        data: {
          event: "report.warn",
          targetType: target.type,
          reason,
        },
      });
    }

    if (action === ReportAction.SUSPEND_USER) {
      if (!target.ownerId) {
        throw invalid("noOwner");
      }

      await suspendOwner(tx, target.ownerId, actor, reason);
    }

    /* Tell the reporter it was reviewed (no copy stored: the client renders the event). */
    await notifyUser(tx, {
      userId: row.reporterId,
      type: NotificationType.ADMIN,
      data: {
        event: dismissed ? "report.dismissed" : "report.resolved",
        targetType: target.type,
      },
    });

    await writeAudit(tx, actor, {
      action: dismissed ? "report.dismiss" : "report.resolve",
      targetType: "report",
      targetId: id,
      metadata: {
        action,
        reason,
        subjectType: target.type,
        subjectId: target.id,
      },
    });

    return {
      id,
      status: dismissed ? ReportStatus.DISMISSED : ReportStatus.RESOLVED,
    };
  });
