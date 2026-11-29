import { inArray } from "@workspace/db";
import { user } from "@workspace/db/schema";

import { bookingError } from "./errors";

import type { Tx } from "./ledger";

/**
 * Locks the guest and host rows (FOR SHARE, ascending id: one global order, so
 * no deadlock) and refuses a deleted, suspended or missing account. Account
 * deletion takes the same row FOR UPDATE: a checkout either commits before the
 * tombstone (and then blocks it) or sees `deletedAt` here. Call it FIRST in the
 * transaction, before any slot or listing lock.
 */
export const lockActiveAccounts = async (tx: Tx, ids: string[]) => {
  const unique = [...new Set(ids)].sort();
  const rows = await tx
    .select({ id: user.id, banned: user.banned, deletedAt: user.deletedAt })
    .from(user)
    .where(inArray(user.id, unique))
    .orderBy(user.id)
    .for("share");

  if (
    rows.length !== unique.length ||
    rows.some((row) => row.banned || row.deletedAt)
  ) {
    throw bookingError("notFound");
  }
};
