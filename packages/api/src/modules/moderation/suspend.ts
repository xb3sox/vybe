import { and, eq, ne, syncHostListings } from "@workspace/db";
import { session, user } from "@workspace/db/schema";
import { UserRole } from "@workspace/shared/constants";

import {
  lockReviewedAndHostedListings,
  refreshAuthorRatings,
} from "../reviews/aggregate";
import { forbidden, notFound } from "./audit";

import type { Tx } from "./audit";

/**
 * The ONE way to suspend an account (ban route and report path). Admins are refused in the
 * UPDATE predicate itself, so two admins suspending each other at once can never both succeed
 * and leave the platform without one. No row changed means abort: the caller's transaction
 * (and its audit row) rolls back. Their live listings are paused in the same transaction;
 * the returned count goes into the caller's audit metadata.
 */
export const suspendNonAdmin = async (
  tx: Tx,
  {
    userId,
    reason,
    banExpires = null,
  }: { userId: string; reason: string | null; banExpires?: Date | null },
) => {
  const [updated] = await tx
    .update(user)
    .set({ banned: true, banReason: reason, banExpires })
    .where(and(eq(user.id, userId), ne(user.role, UserRole.ADMIN)))
    .returning({ id: user.id });

  if (!updated) {
    const [existing] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, userId));

    throw existing ? forbidden("cannotSuspendAdmin") : notFound();
  }

  await lockReviewedAndHostedListings(tx, userId);
  await tx.delete(session).where(eq(session.userId, userId));
  /* Their reviews stop counting toward public ratings. */
  await refreshAuthorRatings(tx, userId);

  const { paused } = await syncHostListings(tx, userId);
  return { listingsPaused: paused };
};
