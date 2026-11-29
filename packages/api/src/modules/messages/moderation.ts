import { and, count, desc, eq, gte, sql } from "@workspace/db";
import {
  blockedUser,
  conversation,
  message,
  report,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { ReportStatus, ReportTargetType } from "@workspace/shared/constants";

import { loadPeople, lockPair } from "./access";
import { messageError } from "./errors";
import { REPORTS_PER_DAY } from "./schema";

import type { ReportMessageInput } from "./schema";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Block someone: no new threads, no new messages either way. Idempotent. */
export const blockUser = async (me: string, otherId: string) => {
  if (otherId === me) throw messageError("cannotBlockSelf");

  const [target] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, otherId));
  if (!target) throw messageError("notFound");

  await db.transaction(async (tx) => {
    await lockPair(tx, me, otherId);
    await tx
      .insert(blockedUser)
      .values({ blockerId: me, blockedId: otherId })
      .onConflictDoNothing();
  });

  return { blocked: true as const };
};

/** Lift my block. Idempotent. A block the other person placed on me is untouched. */
export const unblockUser = async (me: string, otherId: string) => {
  await db.transaction(async (tx) => {
    await lockPair(tx, me, otherId);
    await tx
      .delete(blockedUser)
      .where(
        and(eq(blockedUser.blockerId, me), eq(blockedUser.blockedId, otherId)),
      );
  });

  return { blocked: false as const };
};

export const listBlocks = async (me: string) => {
  const rows = await db
    .select({ id: blockedUser.blockedId, createdAt: blockedUser.createdAt })
    .from(blockedUser)
    .where(eq(blockedUser.blockerId, me))
    .orderBy(desc(blockedUser.createdAt));
  const people = await loadPeople(rows.map((row) => row.id));

  return {
    items: rows.map((row) => ({
      user: people.get(row.id) ?? { id: row.id, name: "", image: null },
      createdAt: row.createdAt.toISOString(),
    })),
  };
};

/**
 * Reports a message from a thread I take part in, into the admin reports queue.
 *  - only the other person's messages (reporting your own is refused);
 *  - one OPEN report per reporter + message (409 until an admin decides);
 *  - at most `REPORTS_PER_DAY` per reporter per rolling 24h (429), under a per-reporter lock.
 */
export const reportMessage = (
  me: string,
  messageId: string,
  input: ReportMessageInput,
) =>
  db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`report:${me}`}))`,
    );

    const [row] = await tx
      .select({ senderId: message.senderId })
      .from(message)
      .innerJoin(conversation, eq(conversation.id, message.conversationId))
      .where(
        and(
          eq(message.id, messageId),
          sql`(${conversation.userAId} = ${me} or ${conversation.userBId} = ${me})`,
        ),
      );
    if (!row) throw messageError("notFound");
    if (row.senderId === me) throw messageError("ownMessage");

    const [open] = await tx
      .select({ id: report.id })
      .from(report)
      .where(
        and(
          eq(report.reporterId, me),
          eq(report.targetType, ReportTargetType.MESSAGE),
          eq(report.targetId, messageId),
          eq(report.status, ReportStatus.OPEN),
        ),
      );
    if (open) throw messageError("reportDuplicate");

    const [recent] = await tx
      .select({ value: count() })
      .from(report)
      .where(
        and(
          eq(report.reporterId, me),
          gte(report.createdAt, new Date(Date.now() - DAY_MS)),
        ),
      );
    if ((recent?.value ?? 0) >= REPORTS_PER_DAY) {
      throw messageError("reportLimit");
    }

    const [created] = await tx
      .insert(report)
      .values({
        reporterId: me,
        targetType: ReportTargetType.MESSAGE,
        targetId: messageId,
        reason: input.reason,
        details: input.note ?? null,
      })
      .returning({ id: report.id });

    return { id: created?.id ?? "" };
  });
