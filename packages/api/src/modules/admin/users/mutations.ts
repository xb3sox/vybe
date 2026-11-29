import { and, eq } from "@workspace/db";
import { account, adminAuditLog, session, user } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import type { BanUserInput } from "../../../schema";

/** The admin performing the mutation (snapshot: the trail outlives the account). */
export interface AuditActor {
  readonly id: string;
  readonly name: string;
  readonly ipAddress?: string | null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const audit = (
  tx: Tx,
  actor: AuditActor,
  entry: {
    action: string;
    targetId: string;
    metadata?: Record<string, unknown>;
  },
) =>
  tx.insert(adminAuditLog).values({
    actorId: actor.id,
    actorName: actor.name,
    action: entry.action,
    targetType: "user",
    targetId: entry.targetId,
    metadata: entry.metadata ?? {},
    ipAddress: actor.ipAddress ?? null,
  });

const notFound = () =>
  new HttpException(HttpStatusCode.NOT_FOUND, { code: "error.notFound" });

/** Unlinks one sign-in method from a user. Audited in the same transaction. */
export const deleteAccount = async ({
  id,
  userId,
  actor,
}: {
  id: string;
  userId: string;
  actor: AuditActor;
}) =>
  db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(account)
      .where(and(eq(account.id, id), eq(account.userId, userId)))
      .returning({ id: account.id, providerId: account.providerId });

    if (!deleted) {
      throw notFound();
    }

    await audit(tx, actor, {
      action: "user.account.delete",
      targetId: userId,
      metadata: { accountId: deleted.id, providerId: deleted.providerId },
    });

    return { success: true };
  });

/**
 * Suspends a user and revokes every session (same effect as Better Auth's
 * `banUser`, whose direct endpoint is disabled). Audited in the same transaction.
 */
export const banUser = async ({
  userId,
  input,
  actor,
}: {
  userId: string;
  input: BanUserInput;
  actor: AuditActor;
}) => {
  if (userId === actor.id) {
    throw new HttpException(HttpStatusCode.BAD_REQUEST, {
      code: "error.forbidden",
    });
  }

  const reason = input.banReason || null;
  const banExpires = input.banExpiresIn
    ? new Date(Date.now() + input.banExpiresIn * 1000)
    : null;

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(user)
      .set({ banned: true, banReason: reason, banExpires })
      .where(eq(user.id, userId))
      .returning({ id: user.id });

    if (!updated) {
      throw notFound();
    }

    await tx.delete(session).where(eq(session.userId, userId));
    await audit(tx, actor, {
      action: "user.suspend",
      targetId: userId,
      metadata: { reason, expiresAt: banExpires?.toISOString() ?? null },
    });

    return { success: true };
  });
};

/** Lifts a suspension. Audited in the same transaction. */
export const unbanUser = async ({
  userId,
  actor,
}: {
  userId: string;
  actor: AuditActor;
}) =>
  db.transaction(async (tx) => {
    const [updated] = await tx
      .update(user)
      .set({ banned: false, banReason: null, banExpires: null })
      .where(eq(user.id, userId))
      .returning({ id: user.id });

    if (!updated) {
      throw notFound();
    }

    await audit(tx, actor, { action: "user.unsuspend", targetId: userId });

    return { success: true };
  });
