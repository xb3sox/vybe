import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  lockActiveHost,
  or,
  sql,
} from "@workspace/db";
import { experience, user } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  ExperienceStatus,
  NotificationType,
} from "@workspace/shared/constants";

import { enqueueEmail } from "../jobs/enqueue";
import {
  conflict,
  escapeLike,
  hostInactive,
  invalid,
  notFound,
  notifyUser,
  writeAudit,
} from "./audit";
import { HOST_LISTINGS_PATH, isHoldable } from "./listing-hold";

import type { AuditActor, Tx } from "./audit";
import type { HoldableListing } from "./listing-hold";
import type { listingsQuerySchema } from "./schemas";
import type * as z from "zod";

type ListingsQuery = z.infer<typeof listingsQuerySchema>;

export const getListings = async ({
  page,
  perPage,
  status,
  q,
}: ListingsQuery) => {
  const search = q ? `%${escapeLike(q)}%` : null;
  const where = and(
    status ? eq(experience.status, status) : undefined,
    search
      ? or(
          ilike(experience.titleAr, search),
          ilike(experience.titleEn, search),
          ilike(experience.city, search),
          ilike(user.name, search),
        )
      : undefined,
  );

  const [items, total, byStatus] = await Promise.all([
    db
      .select({
        id: experience.id,
        titleAr: experience.titleAr,
        titleEn: experience.titleEn,
        city: experience.city,
        category: experience.category,
        priceHalalas: experience.priceHalalas,
        currency: experience.currency,
        status: experience.status,
        suspendedByAdmin: experience.suspendedByAdmin,
        featured: experience.featured,
        version: experience.version,
        createdAt: experience.createdAt,
        updatedAt: experience.updatedAt,
        hostId: user.id,
        hostName: user.name,
      })
      .from(experience)
      .innerJoin(user, eq(user.id, experience.hostId))
      .where(where)
      .orderBy(
        status === ExperienceStatus.PENDING
          ? asc(experience.createdAt)
          : desc(experience.updatedAt),
      )
      .limit(perPage)
      .offset((page - 1) * perPage),
    db
      .select({ value: count() })
      .from(experience)
      .innerJoin(user, eq(user.id, experience.hostId))
      .where(where),
    db
      .select({ status: experience.status, value: count() })
      .from(experience)
      .groupBy(experience.status),
  ]);

  return {
    items,
    total: total[0]?.value ?? 0,
    page,
    perPage,
    byStatus: Object.fromEntries(
      byStatus.map((row) => [row.status, row.value]),
    ) as Partial<Record<ExperienceStatus, number>>,
  };
};

/** Every listing field (both languages) plus the host. */
export const getListing = async (id: string) => {
  const [row] = await db
    .select({
      listing: experience,
      hostId: user.id,
      hostName: user.name,
      hostEmail: user.email,
    })
    .from(experience)
    .innerJoin(user, eq(user.id, experience.hostId))
    .where(eq(experience.id, id));

  if (!row) {
    throw notFound();
  }

  return {
    ...row.listing,
    host: { id: row.hostId, name: row.hostName, email: row.hostEmail },
  };
};

export const ListingDecision = {
  APPROVE: "approve",
  REJECT: "reject",
  SUSPEND: "suspend",
  RESTORE: "restore",
} as const;
export type ListingDecision =
  (typeof ListingDecision)[keyof typeof ListingDecision];

export interface DecisionInput {
  readonly id: string;
  readonly decision: ListingDecision;
  readonly version: number;
  readonly reason?: string;
  readonly actor: AuditActor;
}

interface Plan {
  readonly to: ExperienceStatus;
  readonly suspendedByAdmin: boolean;
  readonly rejectionNote: string | null;
}

const open = (to: ExperienceStatus): Plan => ({
  to,
  suspendedByAdmin: false,
  rejectionNote: null,
});

/** The new status and flags for a decision, or null when it does not apply to the current status. */
const plan = (
  decision: ListingDecision,
  current: HoldableListing,
  reason: string | undefined,
): Plan | null => {
  const locked = (to: ExperienceStatus): Plan => ({
    to,
    suspendedByAdmin: true,
    rejectionNote: reason ?? null,
  });

  switch (decision) {
    case ListingDecision.APPROVE:
      return current.status === ExperienceStatus.PENDING
        ? open(ExperienceStatus.APPROVED)
        : null;
    case ListingDecision.REJECT:
      return current.status === ExperienceStatus.PENDING
        ? locked(ExperienceStatus.REJECTED)
        : null;
    case ListingDecision.SUSPEND:
      return isHoldable(current) ? locked(ExperienceStatus.PAUSED) : null;
    case ListingDecision.RESTORE:
      if (
        current.status === ExperienceStatus.PAUSED &&
        current.suspendedByAdmin
      ) {
        return open(ExperienceStatus.APPROVED);
      }
      return current.status === ExperienceStatus.REJECTED
        ? open(ExperienceStatus.PENDING)
        : null;
  }
};

const decide = async (
  tx: Tx,
  { id, decision, version, reason, actor }: DecisionInput,
) => {
  const [current] = await tx
    .select({
      hostId: experience.hostId,
      status: experience.status,
      suspendedByAdmin: experience.suspendedByAdmin,
      pausedBySuspension: experience.pausedBySuspension,
    })
    .from(experience)
    .where(eq(experience.id, id));

  if (!current) {
    throw notFound();
  }

  const next = plan(decision, current, reason);
  if (!next) {
    throw conflict();
  }

  /* Lock order user → listing on EVERY decision (as suspension and role change do), so they
     serialise instead of deadlocking. Never live for a suspended, deleted or demoted host. */
  const hostActive = await lockActiveHost(tx, current.hostId);
  if (next.to === ExperienceStatus.APPROVED && !hostActive) {
    throw hostInactive();
  }

  /* Version AND status must still match: two admins cannot both decide. */
  const [updated] = await tx
    .update(experience)
    .set({
      status: next.to,
      suspendedByAdmin: next.suspendedByAdmin,
      /* Every decision ends a suspension pause: an admin hold now owns the listing. */
      pausedBySuspension: false,
      rejectionNote: next.rejectionNote,
      /* Only a live listing stays featured: suspend and reject clear it (restore does not re-feature). */
      featured: next.to === ExperienceStatus.APPROVED ? undefined : false,
      publishedAt:
        next.to === ExperienceStatus.APPROVED
          ? sql`coalesce(${experience.publishedAt}, now())`
          : undefined,
      version: sql`${experience.version} + 1`,
    })
    .where(
      and(
        eq(experience.id, id),
        eq(experience.version, version),
        inArray(experience.status, [current.status]),
      ),
    )
    .returning({
      hostId: experience.hostId,
      titleAr: experience.titleAr,
      titleEn: experience.titleEn,
      version: experience.version,
    });

  if (!updated) {
    throw conflict();
  }

  await writeAudit(tx, actor, {
    action: `experience.${decision}`,
    targetType: "experience",
    targetId: id,
    metadata: {
      reason: reason ?? null,
      from: current.status,
      to: next.to,
      version: updated.version,
    },
  });
  await notifyUser(tx, {
    userId: updated.hostId,
    type: NotificationType.ADMIN,
    data: {
      event: `listing.${decision}`,
      experienceId: id,
      titleAr: updated.titleAr,
      titleEn: updated.titleEn,
      reason: reason ?? null,
    },
    link: HOST_LISTINGS_PATH,
  });
  /* Emails slice (jobs): the host is also told by email when a listing is approved or rejected. */
  if (
    decision === ListingDecision.APPROVE ||
    decision === ListingDecision.REJECT
  ) {
    await enqueueEmail(tx, {
      userId: updated.hostId,
      template:
        decision === ListingDecision.APPROVE
          ? "host-listing-approved"
          : "host-listing-rejected",
      data: {
        experienceId: id,
        titleAr: updated.titleAr,
        titleEn: updated.titleEn,
        reason: reason ?? null,
      },
      dedupeKey: `listing-${decision}:${id}:v${updated.version}`,
    });
  }

  return { id, status: next.to, version: updated.version };
};

export const decideListing = async (input: DecisionInput) => {
  const needsReason =
    input.decision === ListingDecision.REJECT ||
    input.decision === ListingDecision.SUSPEND;

  if (needsReason && !input.reason) {
    throw invalid("reasonRequired");
  }

  return db.transaction((tx) => decide(tx, input));
};
