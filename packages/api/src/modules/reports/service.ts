import { and, count, eq, gte, or, sql } from "@workspace/db";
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
  HttpStatusCode,
  ReportStatus,
  ReportTargetType,
} from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { REPORTS_PER_DAY } from "./schema";

import type { Tx } from "../notifications/notify";
import type { CreateReportInput } from "./schema";

const DAY_MS = 24 * 60 * 60 * 1000;

const fail = (status: HttpStatusCode, code: string) =>
  new HttpException(status, { code });

const notFound = () => fail(HttpStatusCode.NOT_FOUND, "error.notFound");

/** Who owns the target (so nobody reports themselves), or `undefined` when it is gone. */
const findOwner = async (
  tx: Tx,
  targetType: ReportTargetType,
  targetId: string,
  reporterId: string,
): Promise<{ ownerId: string | null } | undefined> => {
  /* A message can only be reported by someone in its thread, so ids cannot be probed. */
  if (targetType === ReportTargetType.MESSAGE) {
    const [row] = await tx
      .select({ ownerId: message.senderId })
      .from(message)
      .innerJoin(conversation, eq(conversation.id, message.conversationId))
      .where(
        and(
          eq(message.id, targetId),
          or(
            eq(conversation.userAId, reporterId),
            eq(conversation.userBId, reporterId),
          ),
        ),
      );
    return row;
  }

  if (targetType === ReportTargetType.EXPERIENCE) {
    const [row] = await tx
      .select({ ownerId: experience.hostId })
      .from(experience)
      .where(
        and(
          eq(experience.id, targetId),
          eq(experience.status, ExperienceStatus.APPROVED),
          eq(experience.suspendedByAdmin, false),
        ),
      );
    return row;
  }

  if (targetType === ReportTargetType.USER) {
    const [row] = await tx
      .select({ id: user.id, deletedAt: user.deletedAt })
      .from(user)
      .where(eq(user.id, targetId));
    return row && !row.deletedAt ? { ownerId: row.id } : undefined;
  }

  if (targetType === ReportTargetType.REVIEW) {
    const [row] = await tx
      .select({ ownerId: review.authorId })
      .from(review)
      .innerJoin(experience, eq(experience.id, review.experienceId))
      .where(
        and(
          eq(review.id, targetId),
          eq(review.hidden, false),
          eq(experience.status, ExperienceStatus.APPROVED),
          eq(experience.suspendedByAdmin, false),
        ),
      );
    return row;
  }

  if (targetType === ReportTargetType.POST) {
    const [row] = await tx
      .select({ ownerId: communityPost.authorId })
      .from(communityPost)
      .where(
        and(eq(communityPost.id, targetId), eq(communityPost.hidden, false)),
      );
    return row;
  }

  const [row] = await tx
    .select({ ownerId: community.createdById })
    .from(community)
    .where(eq(community.id, targetId));
  return row;
};

/**
 * Files a report into the admin queue.
 *  - target must exist and be visible; reporting your own content is refused;
 *  - one OPEN report per reporter + target (409 until an admin decides);
 *  - at most `REPORTS_PER_DAY` per reporter per rolling 24h (429), counted in the database.
 * Both limits are checked under a per-reporter advisory lock, so parallel requests
 * cannot slip past them.
 */
export const createReport = ({
  reporterId,
  input,
  now = new Date(),
}: {
  reporterId: string;
  input: CreateReportInput;
  now?: Date;
}) =>
  db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`report:${reporterId}`}))`,
    );

    const target = await findOwner(
      tx,
      input.targetType,
      input.targetId,
      reporterId,
    );
    if (!target) throw notFound();
    if (target.ownerId === reporterId) {
      throw fail(
        HttpStatusCode.UNPROCESSABLE_ENTITY,
        "profile:report.error.own",
      );
    }

    const [open] = await tx
      .select({ id: report.id })
      .from(report)
      .where(
        and(
          eq(report.reporterId, reporterId),
          eq(report.targetType, input.targetType),
          eq(report.targetId, input.targetId),
          eq(report.status, ReportStatus.OPEN),
        ),
      );
    if (open) {
      throw fail(HttpStatusCode.CONFLICT, "profile:report.error.duplicate");
    }

    const [recent] = await tx
      .select({ value: count() })
      .from(report)
      .where(
        and(
          eq(report.reporterId, reporterId),
          gte(report.createdAt, new Date(now.getTime() - DAY_MS)),
        ),
      );
    if ((recent?.value ?? 0) >= REPORTS_PER_DAY) {
      throw fail(
        HttpStatusCode.TOO_MANY_REQUESTS,
        "profile:report.error.limit",
      );
    }

    const [created] = await tx
      .insert(report)
      .values({
        reporterId,
        targetType: input.targetType,
        targetId: input.targetId,
        reason: input.reason,
        details: input.note ?? null,
        createdAt: now,
      })
      .returning({ id: report.id });

    return { id: created?.id ?? "" };
  });
