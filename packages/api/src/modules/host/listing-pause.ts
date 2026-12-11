/**
 * Host pause / resume of a live listing (split from `listings.ts`).
 */
import { and, eq, lockActiveHost } from "@workspace/db";
import { experience } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { BookingStatus, ExperienceStatus } from "@workspace/shared/constants";

import { listHostBookings } from "../bookings/service";
import { hostError } from "./errors";
import { toDto } from "./listings";

/**
 * Host pause / resume of a live listing. Never lifts an admin lock, never resumes for a
 * suspended host (host row locked first, as a suspension does). The listing row is locked
 * for the whole decision: a checkout takes a shared lock on it, so a guest either books
 * before the pause (and blocks it) or finds the listing paused.
 */
export const setListingPaused = async (
  hostId: string,
  id: string,
  input: { paused: boolean; version: number; now?: Date },
) =>
  db.transaction(async (tx) => {
    const active = input.paused || (await lockActiveHost(tx, hostId));
    if (!active) throw hostError("listingLocked");
    const [current] = await tx
      .select()
      .from(experience)
      .where(and(eq(experience.id, id), eq(experience.hostId, hostId)))
      .for("update");
    if (!current) throw hostError("notFound");
    if (current.version !== input.version) throw hostError("staleVersion");

    const from = input.paused
      ? ExperienceStatus.APPROVED
      : ExperienceStatus.PAUSED;
    if (current.status !== from) throw hostError("listingNotPausable");

    if (!input.paused) {
      if (current.suspendedByAdmin || current.pausedBySuspension) {
        throw hostError("listingLocked");
      }
    } else {
      /* A hidden listing must not strand guests: confirmed bookings AND
         seats being paid for right now, on THIS listing. */
      const [live] = await listHostBookings({
        hostId,
        experienceId: id,
        status: [BookingStatus.CONFIRMED, BookingStatus.PENDING_PAYMENT],
        from: input.now ?? new Date(),
        limit: 1,
      });
      if (live) throw hostError("listingHasBookings");
    }

    const [row] = await tx
      .update(experience)
      .set({
        status: input.paused
          ? ExperienceStatus.PAUSED
          : ExperienceStatus.APPROVED,
        /* A paused listing leaves the featured set; resuming does not re-feature it. */
        featured: input.paused ? false : undefined,
        version: current.version + 1,
      })
      .where(eq(experience.id, id))
      .returning();
    if (!row) throw hostError("staleVersion");
    return toDto(row);
  });
