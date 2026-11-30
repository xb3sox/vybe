/**
 * A host's own listings: draft → review → live.
 *
 *   DRAFT / REJECTED   saved freely (autosave); "submit" sends them to review.
 *   PENDING            waiting for an admin; edits keep it in the queue.
 *   APPROVED / PAUSED  an edit must be complete and sends the listing back to
 *                      review (no self-approval — the old app's rule).
 *   ARCHIVED           read-only.
 *
 * Every write is scoped to `host_id = actor` (someone else's id → 404) and
 * guarded by the row `version`.
 */
import { randomBytes } from "node:crypto";

import { and, count, desc, eq, gt, inArray, ne, sql } from "@workspace/db";
import { availabilitySlot, experience } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  BookingStatus,
  CancellationPolicy,
  ExperienceStatus,
  SlotStatus,
} from "@workspace/shared/constants";

import { listHostBookings } from "../bookings/service";
import { getCityTimeZone } from "../experiences/cities";
import { removeUploadObjects, syncAttachedUploads } from "../uploads/service";
import { hostError } from "./errors";
import { getListingIssues, MAX_LISTING_PHOTOS } from "./schema";
import { hasUpcomingSlots } from "./slots";

import type { ListingFields } from "./schema";
import type { Experience } from "@workspace/db/schema";

export const LISTING_UPLOAD_TARGET = "experience";

const AUTOSAVE_STATUSES = new Set<string>([
  ExperienceStatus.DRAFT,
  ExperienceStatus.REJECTED,
]);

const slugify = (title: string) =>
  title
    .toLowerCase()
    .normalize("NFKD")
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 60);

const newSlug = (title: string) =>
  `${slugify(title) || "experience"}-${randomBytes(4).toString("hex")}`;

const DRAFT_SLUG_PREFIX = "draft-";

/** The editable fields of a stored listing, in the wizard's shape. */
export const toListingFields = (row: Experience): ListingFields => ({
  titleAr: row.titleAr,
  titleEn: row.titleEn,
  taglineAr: row.taglineAr,
  taglineEn: row.taglineEn,
  descriptionAr: row.descriptionAr,
  descriptionEn: row.descriptionEn,
  category: row.category,
  city: row.city,
  district: row.district ?? "",
  meetingPointAr: row.meetingPointAr ?? "",
  meetingPointEn: row.meetingPointEn ?? "",
  durationMinutes: row.durationMinutes,
  minGuests: row.minGuests,
  maxGuests: row.maxGuests,
  priceHalalas: row.priceHalalas,
  includedAr: row.includedAr,
  includedEn: row.includedEn,
  audience: row.audience as ListingFields["audience"],
  cancellationPolicy: CancellationPolicy.FLEXIBLE,
  images: row.images,
});

const toDto = (row: Experience) => ({
  id: row.id,
  slug: row.slug,
  status: row.status,
  version: row.version,
  currency: row.currency,
  timezone: row.timezone,
  rejectionNote: row.rejectionNote,
  suspendedByAdmin: row.suspendedByAdmin,
  updatedAt: row.updatedAt.toISOString(),
  fields: toListingFields(row),
  /** Fields still missing before it can be submitted. */
  issues: getListingIssues(toListingFields(row)),
});
export type HostListing = ReturnType<typeof toDto>;

const findOwn = async (hostId: string, id: string) => {
  const [row] = await db
    .select()
    .from(experience)
    .where(and(eq(experience.id, id), eq(experience.hostId, hostId)));
  if (!row) throw hostError("notFound");
  return row;
};

export const getHostListing = async (hostId: string, id: string) =>
  toDto(await findOwn(hostId, id));

export const listHostListings = async (hostId: string, now = new Date()) => {
  const rows = await db
    .select({
      id: experience.id,
      slug: experience.slug,
      titleAr: experience.titleAr,
      titleEn: experience.titleEn,
      status: experience.status,
      city: experience.city,
      priceHalalas: experience.priceHalalas,
      currency: experience.currency,
      images: experience.images,
      rejectionNote: experience.rejectionNote,
      suspendedByAdmin: experience.suspendedByAdmin,
      version: experience.version,
      updatedAt: experience.updatedAt,
      /* Table names are spelled out: inside a single-table select, drizzle
         renders interpolated columns unqualified, which would compare the
         slot's own id here. */
      upcomingSlots: sql<number>`(
        select count(*)::int from availability_slot s
        where s.experience_id = "experience"."id"
          and s.status <> ${SlotStatus.CANCELLED}
          and s.starts_at > ${now.toISOString()}
      )`,
    })
    .from(experience)
    .where(
      and(
        eq(experience.hostId, hostId),
        ne(experience.status, ExperienceStatus.ARCHIVED),
      ),
    )
    .orderBy(desc(experience.updatedAt))
    .limit(200);

  return rows.map(({ images, updatedAt, ...row }) => ({
    ...row,
    image: images[0] ?? null,
    updatedAt: updatedAt.toISOString(),
  }));
};
export type HostListingSummary = Awaited<
  ReturnType<typeof listHostListings>
>[number];

export const createListing = async (
  hostId: string,
  input: Partial<ListingFields> &
    Pick<ListingFields, "titleAr" | "category" | "city">,
) => {
  const { images: _images, cancellationPolicy: _policy, ...fields } = input;
  const [row] = await db
    .insert(experience)
    .values({
      titleEn: "",
      descriptionAr: "",
      descriptionEn: "",
      priceHalalas: 0,
      durationMinutes: 120,
      minGuests: 1,
      maxGuests: 8,
      ...fields,
      /* Sessions are entered and shown in the venue's zone, not the host's device. */
      timezone: getCityTimeZone(input.city),
      hostId,
      slug: `${DRAFT_SLUG_PREFIX}${randomBytes(8).toString("hex")}`,
      status: ExperienceStatus.DRAFT,
    })
    .returning();
  if (!row) throw hostError("notFound");
  return toDto(row);
};

/**
 * Saves fields. Drafts and rejected listings take partial saves; anything
 * that was already sent to review must stay complete and (re)joins the queue.
 */
export const updateListing = async (
  hostId: string,
  id: string,
  input: Partial<ListingFields> & { version: number },
) => {
  const { version, images, cancellationPolicy: _policy, ...fields } = input;
  if (images && images.length > MAX_LISTING_PHOTOS) {
    throw hostError("tooManyPhotos");
  }

  const { row, dropped } = await db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(experience)
      .where(and(eq(experience.id, id), eq(experience.hostId, hostId)))
      .for("update");
    if (!current) throw hostError("notFound");
    if (current.status === ExperienceStatus.ARCHIVED) {
      throw hostError("listingArchived");
    }
    if (current.version !== version) throw hostError("staleVersion");
    /* Suspended by an admin: an edit must not walk it into the ordinary
       approval queue (approving there would lift the suspension). It stays
       as it is until an admin restores it. */
    if (
      current.status === ExperienceStatus.PAUSED &&
      (current.suspendedByAdmin || current.pausedBySuspension)
    ) {
      throw hostError("listingLocked");
    }

    /* Zone follows a REAL city change only, and never under upcoming sessions
       (they would show at another local time). Slot creation share-locks this row. */
    const nextZone =
      fields.city && fields.city !== current.city
        ? getCityTimeZone(fields.city)
        : current.timezone;
    if (nextZone !== current.timezone && (await hasUpcomingSlots(tx, id))) {
      throw hostError("zoneChangeHasSessions");
    }

    const isAutosave = AUTOSAVE_STATUSES.has(current.status);
    const next = { ...current, ...fields, images: images ?? current.images };
    if (!isAutosave && getListingIssues(toListingFields(next)).length > 0) {
      throw hostError("listingIncomplete");
    }

    const removed = images
      ? await syncAttachedUploads(tx, {
          ownerId: hostId,
          targetType: LISTING_UPLOAD_TARGET,
          targetId: id,
          keys: images,
        })
      : [];

    const [updated] = await tx
      .update(experience)
      .set({
        ...fields,
        timezone: nextZone,
        ...(images ? { images } : {}),
        /* Edited content is reviewed again before guests can see it. */
        ...(isAutosave ? {} : { status: ExperienceStatus.PENDING }),
        version: current.version + 1,
      })
      .where(eq(experience.id, id))
      .returning();
    if (!updated) throw hostError("notFound");

    return { row: updated, dropped: removed };
  });

  await removeUploadObjects(dropped);
  return toDto(row);
};

/** DRAFT / REJECTED → PENDING, once every required field is there. */
export const submitListing = async (
  hostId: string,
  id: string,
  version: number,
) => {
  const current = await findOwn(hostId, id);
  /* The revision that is validated below is the one that gets submitted. */
  if (current.version !== version) throw hostError("staleVersion");
  if (current.status === ExperienceStatus.PENDING) {
    throw hostError("alreadyInReview");
  }
  if (!AUTOSAVE_STATUSES.has(current.status)) {
    throw hostError("listingLocked");
  }
  if (getListingIssues(toListingFields(current)).length > 0) {
    throw hostError("listingIncomplete");
  }

  const [row] = await db
    .update(experience)
    .set({
      status: ExperienceStatus.PENDING,
      /* A public address is minted once, from the English title. */
      ...(current.slug.startsWith(DRAFT_SLUG_PREFIX)
        ? { slug: newSlug(current.titleEn) }
        : {}),
      version: current.version + 1,
    })
    .where(
      and(
        eq(experience.id, id),
        eq(experience.hostId, hostId),
        eq(experience.version, current.version),
        inArray(experience.status, [
          ExperienceStatus.DRAFT,
          ExperienceStatus.REJECTED,
        ]),
      ),
    )
    .returning();
  if (!row) throw hostError("staleVersion");
  return toDto(row);
};

/**
 * Host pause / resume of a live listing. Never lifts an admin lock. The
 * listing row is locked for the whole decision: a checkout takes a shared
 * lock on it, so a guest either books before the pause (and blocks it) or
 * finds the listing paused.
 */
export const setListingPaused = async (
  hostId: string,
  id: string,
  input: { paused: boolean; version: number; now?: Date },
) =>
  db.transaction(async (tx) => {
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
        version: current.version + 1,
      })
      .where(eq(experience.id, id))
      .returning();
    if (!row) throw hostError("staleVersion");
    return toDto(row);
  });

/** A draft that never went to review can be thrown away (with its photos). */
export const deleteDraftListing = async (hostId: string, id: string) => {
  const dropped = await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ status: experience.status })
      .from(experience)
      .where(and(eq(experience.id, id), eq(experience.hostId, hostId)))
      .for("update");
    if (!current) throw hostError("notFound");
    if (current.status !== ExperienceStatus.DRAFT) {
      throw hostError("listingNotDeletable");
    }
    const [slots] = await tx
      .select({ total: count() })
      .from(availabilitySlot)
      .where(
        and(
          eq(availabilitySlot.experienceId, id),
          gt(availabilitySlot.capacity, availabilitySlot.seatsLeft),
        ),
      );
    if ((slots?.total ?? 0) > 0) throw hostError("listingNotDeletable");

    const removed = await syncAttachedUploads(tx, {
      ownerId: hostId,
      targetType: LISTING_UPLOAD_TARGET,
      targetId: id,
      keys: [],
    });
    await tx.delete(experience).where(eq(experience.id, id));
    return removed;
  });

  await removeUploadObjects(dropped);
  return { id };
};
