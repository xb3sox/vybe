/**
 * Safety net for the host-listings rule (`syncHostListings`): every ban and role change
 * already applies it in its own transaction, but Better Auth lifts a lapsed timed ban
 * outside it, and that hook only logs a failure. This finds hosts whose listings disagree
 * with their account (active host with suspension-paused listings, or inactive host with
 * live ones) and re-applies the rule. Bounded, idempotent, safe from two workers at once
 * (each host is re-derived under its own row lock). Run by the `sweep` job.
 */
import { and, eq, or, sql, syncHostListings } from "@workspace/db";
import { adminAuditLog, experience, user } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { ExperienceStatus, UserRole } from "@workspace/shared/constants";

const HOSTS_PER_RUN = 50;

const inactive = or(
  sql`${user.banned} IS TRUE`,
  sql`${user.deletedAt} IS NOT NULL`,
  sql`${user.role} NOT IN (${UserRole.HOST}, ${UserRole.ADMIN})`,
);

export const reconcileHostListings = async ({
  limit = HOSTS_PER_RUN,
}: { limit?: number } = {}) => {
  const hosts = await db
    .selectDistinct({ id: experience.hostId })
    .from(experience)
    .innerJoin(user, eq(user.id, experience.hostId))
    .where(
      and(
        eq(experience.suspendedByAdmin, false),
        or(
          and(eq(experience.status, ExperienceStatus.APPROVED), inactive),
          and(
            eq(experience.status, ExperienceStatus.PAUSED),
            eq(experience.pausedBySuspension, true),
            sql`NOT (${inactive})`,
          ),
        ),
      ),
    )
    .orderBy(experience.hostId)
    .limit(limit);

  let paused = 0;
  let restored = 0;
  for (const { id } of hosts) {
    await db.transaction(async (tx) => {
      const result = await syncHostListings(tx, id);
      if (result.paused + result.restored === 0) return;
      paused += result.paused;
      restored += result.restored;
      await tx.insert(adminAuditLog).values({
        actorId: "system",
        actorName: "system",
        action: "user.listings.sync",
        targetType: "user",
        targetId: id,
        metadata: {
          listingsPaused: result.paused,
          listingsRestored: result.restored,
          via: "job",
        },
      });
    });
  }

  return { hosts: hosts.length, paused, restored };
};
