/**
 * Admin feature / unfeature of a listing (split from `listings.ts`). The home hero and the
 * default sort read `experience.featured`; this is its only setter. Suspend, reject, the
 * report hold, the host pause and archiving clear it in their own transaction.
 */
import { and, eq, ne, sql } from "@workspace/db";
import { experience } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { ExperienceStatus, HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { conflict, notFound, writeAudit } from "./audit";

import type { AuditActor } from "./audit";

/** Only a live listing (approved, no admin lock) can be featured: 409. */
const notApproved = () =>
  new HttpException(HttpStatusCode.CONFLICT, {
    code: "moderation:error.notApproved",
  });

export interface FeatureInput {
  readonly id: string;
  readonly featured: boolean;
  readonly version: number;
  readonly actor: AuditActor;
}

/**
 * Sets or clears `featured`. Same state again changes nothing and writes no audit row.
 * Otherwise a conditional write on `version` (and, to feature, on the listing still being
 * live), so a concurrent decision or host pause makes this one 409 instead of racing it.
 */
export const setListingFeatured = ({
  id,
  featured,
  version,
  actor,
}: FeatureInput) =>
  db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        status: experience.status,
        suspendedByAdmin: experience.suspendedByAdmin,
        featured: experience.featured,
        version: experience.version,
      })
      .from(experience)
      .where(eq(experience.id, id));

    if (!current) {
      throw notFound();
    }
    if (current.featured === featured) {
      return { id, featured, version: current.version, changed: false };
    }

    const isLive =
      current.status === ExperienceStatus.APPROVED && !current.suspendedByAdmin;
    if (featured && !isLive) {
      throw notApproved();
    }

    const [updated] = await tx
      .update(experience)
      .set({ featured, version: sql`${experience.version} + 1` })
      .where(
        and(
          eq(experience.id, id),
          eq(experience.version, version),
          ne(experience.featured, featured),
          featured
            ? and(
                eq(experience.status, ExperienceStatus.APPROVED),
                eq(experience.suspendedByAdmin, false),
              )
            : undefined,
        ),
      )
      .returning({ version: experience.version });

    if (!updated) {
      throw conflict();
    }

    await writeAudit(tx, actor, {
      action: featured ? "listing.feature" : "listing.unfeature",
      targetType: "experience",
      targetId: id,
      metadata: { status: current.status, version: updated.version },
    });

    return { id, featured, version: updated.version, changed: true };
  });
