import { eq } from "@workspace/db";
import { hostVerification, user } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode, UserRole } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { forbidden, notFound, writeAudit } from "./audit";

import type { AuditActor, Tx } from "./audit";

/** The target is not an active host (guest, admin, suspended or deleted): 409. */
const notAHost = () =>
  new HttpException(HttpStatusCode.CONFLICT, {
    code: "moderation:error.notAHost",
  });

/**
 * Sets or clears the admin-only "verified host" mark. Idempotent: the same
 * state again changes nothing and writes no audit row. Setting it needs an
 * active HOST; clearing it always works (a trust mark must never get stuck).
 * Like `changeUserRole`, the caller is locked and rechecked first (they may
 * have been demoted or suspended after the middleware ran), then the target
 * row is locked, so a demotion cannot slip between the role check and the insert.
 */
export const setHostVerification = ({
  userId,
  verified,
  reason,
  actor,
}: {
  userId: string;
  verified: boolean;
  reason: string;
  actor: AuditActor;
}) =>
  db.transaction(async (tx) => {
    const [caller] = await tx
      .select({
        role: user.role,
        banned: user.banned,
        deletedAt: user.deletedAt,
      })
      .from(user)
      .where(eq(user.id, actor.id))
      .for("no key update");

    if (caller?.role !== UserRole.ADMIN || caller.banned || caller.deletedAt) {
      throw forbidden("notAdmin");
    }

    const [target] = await tx
      .select({
        id: user.id,
        role: user.role,
        banned: user.banned,
        deletedAt: user.deletedAt,
      })
      .from(user)
      .where(eq(user.id, userId))
      .for("no key update");

    if (!target) {
      throw notFound();
    }

    const isActiveHost =
      target.role === UserRole.HOST && !target.banned && !target.deletedAt;
    if (verified && !isActiveHost) {
      throw notAHost();
    }

    const changed = verified
      ? await tx
          .insert(hostVerification)
          .values({ userId, verifiedById: actor.id })
          .onConflictDoNothing()
          .returning({ verifiedAt: hostVerification.verifiedAt })
      : await clearHostVerification(tx, userId);

    if (changed.length > 0) {
      await writeAudit(tx, actor, {
        action: verified ? "host.verify" : "host.unverify",
        targetType: "user",
        targetId: userId,
        metadata: { reason },
      });
    }

    const [row] = await tx
      .select({ verifiedAt: hostVerification.verifiedAt })
      .from(hostVerification)
      .where(eq(hostVerification.userId, userId));

    return {
      id: userId,
      hostVerifiedAt: row?.verifiedAt.toISOString() ?? null,
      changed: changed.length > 0,
    };
  });

/** Removes the mark (demotion, deletion, admin clear). Call inside the caller's transaction. */
export const clearHostVerification = (tx: Tx, userId: string) =>
  tx
    .delete(hostVerification)
    .where(eq(hostVerification.userId, userId))
    .returning({ verifiedAt: hostVerification.verifiedAt });

/** When the user was marked a verified host, or null. */
export const getHostVerifiedAt = async (userId: string) => {
  const [row] = await db
    .select({ verifiedAt: hostVerification.verifiedAt })
    .from(hostVerification)
    .where(eq(hostVerification.userId, userId));

  return row?.verifiedAt.toISOString() ?? null;
};
