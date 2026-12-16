/**
 * Admin holds on a listing (split from `listings.ts`): which listings can be held, and the
 * report action "remove". Lock order everywhere: host user row, then the listing.
 */
import { and, eq, lockActiveHost, sql } from "@workspace/db";
import { experience } from "@workspace/db/schema";
import {
  ExperienceStatus,
  NotificationType,
} from "@workspace/shared/constants";

import { invalid, notifyUser, writeAudit } from "./audit";

import type { AuditActor, Tx } from "./audit";

export const HOST_LISTINGS_PATH = "/host/listings";

export interface HoldableListing {
  status: ExperienceStatus;
  suspendedByAdmin: boolean;
  pausedBySuspension: boolean;
}

/**
 * An admin hold (suspend) applies to a live listing, and also to one an account suspension
 * paused: the hold then outlives the suspension (unban does not restore it).
 */
export const isHoldable = (current: HoldableListing) =>
  current.status === ExperienceStatus.APPROVED ||
  (current.status === ExperienceStatus.PAUSED &&
    current.pausedBySuspension &&
    !current.suspendedByAdmin);

/**
 * Report action "remove" on a listing: the same admin hold as a suspend decision (also on a
 * listing an account suspension paused), audited as `experience.suspend` via the report.
 */
export const holdListingFromReport = async (
  tx: Tx,
  target: { id: string; titleAr: string | null; titleEn: string | null },
  reason: string,
  actor: AuditActor,
) => {
  const [current] = await tx
    .select({
      hostId: experience.hostId,
      status: experience.status,
      suspendedByAdmin: experience.suspendedByAdmin,
      pausedBySuspension: experience.pausedBySuspension,
    })
    .from(experience)
    .where(eq(experience.id, target.id));
  if (!current || !isHoldable(current)) {
    throw invalid("notRemovable");
  }

  /* User → listing lock order, as in `decide`. */
  await lockActiveHost(tx, current.hostId);
  const [paused] = await tx
    .update(experience)
    .set({
      status: ExperienceStatus.PAUSED,
      suspendedByAdmin: true,
      pausedBySuspension: false,
      rejectionNote: reason,
      featured: false,
      version: sql`${experience.version} + 1`,
    })
    .where(
      and(
        eq(experience.id, target.id),
        eq(experience.status, current.status),
        eq(experience.pausedBySuspension, current.pausedBySuspension),
        eq(experience.suspendedByAdmin, false),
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
      from: current.status,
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
    link: HOST_LISTINGS_PATH,
  });
};
