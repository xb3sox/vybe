import { and, eq, sql } from "drizzle-orm";

import { ExperienceStatus, UserRole } from "@workspace/shared/constants";

import { experience, user } from "../schema";

import type { db } from "../server";

type Executor = Pick<typeof db, "select" | "update">;

/**
 * Can this account's listings be live? Not suspended, not deleted, and still a host
 * (admins pass every host check).
 */
export const isActiveHost = (row: {
  role: string | null;
  banned: boolean | null;
  deletedAt: Date | null;
}) =>
  !row.banned &&
  !row.deletedAt &&
  (row.role === UserRole.HOST || row.role === UserRole.ADMIN);

/** Locks the account row FOR SHARE (before any listing row) and says if its listings may be live. */
export const lockActiveHost = async (tx: Executor, hostId: string) => {
  const [host] = await tx
    .select({
      role: user.role,
      banned: user.banned,
      deletedAt: user.deletedAt,
    })
    .from(user)
    .where(eq(user.id, hostId))
    .for("share");

  return !!host && isActiveHost(host);
};

/**
 * The ONE rule for a host's live listings after a suspension or role change. Call it in the
 * same transaction as that change. It reads the account's CURRENT state (row locked FOR SHARE,
 * so a checkout or a listing approval serialises with it) and then:
 * - inactive host: every live listing is paused and flagged `pausedBySuspension`;
 * - active host: only the flagged listings go live again. Listings the host or an admin
 *   paused, rejected or archived for any other reason are never touched.
 * Deriving from state (not from the event) means ban → demote → unban restores nothing.
 */
export const syncHostListings = async (tx: Executor, hostId: string) => {
  const bump = sql`${experience.version} + 1`;

  if (!(await lockActiveHost(tx, hostId))) {
    const paused = await tx
      .update(experience)
      .set({
        status: ExperienceStatus.PAUSED,
        pausedBySuspension: true,
        version: bump,
      })
      .where(
        and(
          eq(experience.hostId, hostId),
          eq(experience.status, ExperienceStatus.APPROVED),
          eq(experience.suspendedByAdmin, false),
        ),
      )
      .returning({ id: experience.id });

    return { paused: paused.length, restored: 0 };
  }

  const restored = await tx
    .update(experience)
    .set({
      status: ExperienceStatus.APPROVED,
      pausedBySuspension: false,
      version: bump,
    })
    .where(
      and(
        eq(experience.hostId, hostId),
        eq(experience.status, ExperienceStatus.PAUSED),
        eq(experience.pausedBySuspension, true),
        eq(experience.suspendedByAdmin, false),
      ),
    )
    .returning({ id: experience.id });

  return { paused: 0, restored: restored.length };
};
