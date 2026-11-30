/**
 * Sessions (availability slots) of a host's own listings. Times are typed in
 * the listing's time zone and stored as instants. Seats only ever move by
 * atomic deltas, and a session with bookings is cancelled through the
 * bookings service (`cancelSlot`), which refunds everyone in full.
 */
import { and, asc, eq, gt, gte, lt, ne, sql } from "@workspace/db";
import {
  availabilitySlot,
  experience,
  slotCancellation,
  slotPrice,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { ExperienceStatus, SlotStatus } from "@workspace/shared/constants";

import { cancelSlot } from "../bookings/service";
import { hostError } from "./errors";
import { MAX_SLOT_AHEAD_DAYS, MAX_SLOTS_PER_REQUEST } from "./schema";
import { addDays, expandSlotDays, localDayOf, zonedTimeToUtc } from "./time";

import type { Actor } from "../bookings/service";
import type { CreateSlotsInput } from "./schema";

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The host's listing, share-locked: a city change that would move the zone
 * (`updateListing`, FOR UPDATE) waits for this, or this sees the new zone.
 */
const ownListing = async (tx: Tx, hostId: string, experienceId: string) => {
  const [row] = await tx
    .select({
      id: experience.id,
      status: experience.status,
      timezone: experience.timezone,
      durationMinutes: experience.durationMinutes,
    })
    .from(experience)
    .where(and(eq(experience.id, experienceId), eq(experience.hostId, hostId)))
    .for("share");
  if (!row) throw hostError("notFound");
  return row;
};

/** Future sessions that are not cancelled (open or full); caller holds the listing lock. */
export const hasUpcomingSlots = async (tx: Tx, experienceId: string) => {
  const [row] = await tx
    .select({ id: availabilitySlot.id })
    .from(availabilitySlot)
    .where(
      and(
        eq(availabilitySlot.experienceId, experienceId),
        ne(availabilitySlot.status, SlotStatus.CANCELLED),
        gt(availabilitySlot.startsAt, sql`now()`),
      ),
    )
    .limit(1);
  return Boolean(row);
};

/** One session or a repeating run. Days that already have that start time are skipped. */
export const createSlots = async (
  hostId: string,
  input: CreateSlotsInput,
  now = new Date(),
) => {
  const days = expandSlotDays(input.date, input.repeat);
  if (days.length > MAX_SLOTS_PER_REQUEST) throw hostError("tooManySlots");

  const created = await db.transaction(async (tx) => {
    /* The zone is read under the lock, so it cannot change between conversion and insert. */
    const listing = await ownListing(tx, hostId, input.experienceId);
    if (listing.status === ExperienceStatus.ARCHIVED) {
      throw hostError("listingArchived");
    }

    const latest = now.getTime() + MAX_SLOT_AHEAD_DAYS * DAY_MS;
    const starts = days.map((day) =>
      zonedTimeToUtc(day, input.time, listing.timezone),
    );
    const future = starts.filter((start) => start.getTime() > now.getTime());
    if (future.length === 0) throw hostError("slotInPast");
    if (future.some((start) => start.getTime() > latest)) {
      throw hostError("slotTooFar");
    }

    const rows = await tx
      .insert(availabilitySlot)
      .values(
        future.map((startsAt) => ({
          experienceId: listing.id,
          startsAt,
          /* Stored now: a later change of the listing duration never moves it. */
          endsAt: new Date(
            startsAt.getTime() + listing.durationMinutes * MINUTE_MS,
          ),
          capacity: input.capacity,
          seatsLeft: input.capacity,
        })),
      )
      .onConflictDoNothing({
        target: [availabilitySlot.experienceId, availabilitySlot.startsAt],
      })
      .returning({
        id: availabilitySlot.id,
        startsAt: availabilitySlot.startsAt,
      });
    /* Same transaction: a session is never bookable at the wrong price. */
    if (rows.length > 0 && input.priceHalalas != null) {
      const priceHalalas = input.priceHalalas;
      await tx
        .insert(slotPrice)
        .values(rows.map((row) => ({ slotId: row.id, priceHalalas })));
    }
    return rows;
  });
  if (created.length === 0) throw hostError("slotExists");

  return {
    created: created.map((slot) => ({
      id: slot.id,
      startsAt: slot.startsAt.toISOString(),
    })),
    /** Past days and start times that were already on the calendar. */
    skipped: days.length - created.length,
  };
};

/** Sessions of the host's listings between two calendar days, each in its listing's own time zone. */
export const listHostSlots = async (
  hostId: string,
  input: { from?: string; to?: string; experienceId?: string } = {},
  now = new Date(),
) => {
  const from = input.from ?? localDayOf(now);
  const to = input.to ?? addDays(from, 28);

  const rows = await db
    .select({
      id: availabilitySlot.id,
      experienceId: availabilitySlot.experienceId,
      startsAt: availabilitySlot.startsAt,
      endsAt: availabilitySlot.endsAt,
      capacity: availabilitySlot.capacity,
      seatsLeft: availabilitySlot.seatsLeft,
      status: availabilitySlot.status,
      /** The session's own price, or null = the listing price. */
      priceHalalas: slotPrice.priceHalalas,
      listingPriceHalalas: experience.priceHalalas,
      currency: experience.currency,
      titleAr: experience.titleAr,
      titleEn: experience.titleEn,
      timezone: experience.timezone,
      listingStatus: experience.status,
      cancelReason: slotCancellation.reason,
    })
    .from(availabilitySlot)
    .innerJoin(experience, eq(experience.id, availabilitySlot.experienceId))
    .leftJoin(
      slotCancellation,
      eq(slotCancellation.slotId, availabilitySlot.id),
    )
    .leftJoin(slotPrice, eq(slotPrice.slotId, availabilitySlot.id))
    .where(
      and(
        eq(experience.hostId, hostId),
        input.experienceId ? eq(experience.id, input.experienceId) : undefined,
        /* Listings can sit in different zones (UTC−12 … UTC+14): fetch a
           window wide enough for all of them, then keep each session by the
           calendar day it falls on in ITS listing's zone. */
        gte(
          availabilitySlot.startsAt,
          zonedTimeToUtc(addDays(from, -1), "00:00"),
        ),
        lt(availabilitySlot.startsAt, zonedTimeToUtc(addDays(to, 2), "00:00")),
      ),
    )
    .orderBy(asc(availabilitySlot.startsAt))
    .limit(600);

  return rows
    .map((row) => ({
      ...row,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      /** Seats taken (paid or being paid for). Capacity can never go below it. */
      booked: row.capacity - row.seatsLeft,
      day: localDayOf(row.startsAt, row.timezone),
      hasStarted: row.startsAt.getTime() <= now.getTime(),
    }))
    .filter((row) => row.day >= from && row.day <= to);
};
export type HostSlot = Awaited<ReturnType<typeof listHostSlots>>[number];

const ownSlot = async (hostId: string, slotId: string) => {
  const [row] = await db
    .select({
      id: availabilitySlot.id,
      status: availabilitySlot.status,
      startsAt: availabilitySlot.startsAt,
      capacity: availabilitySlot.capacity,
      seatsLeft: availabilitySlot.seatsLeft,
    })
    .from(availabilitySlot)
    .innerJoin(experience, eq(experience.id, availabilitySlot.experienceId))
    .where(and(eq(availabilitySlot.id, slotId), eq(experience.hostId, hostId)));
  if (!row) throw hostError("notFound");
  return row;
};

/**
 * Changes capacity with ONE atomic statement: the new capacity is applied as
 * a delta to `seats_left`, and only if it still covers the seats already
 * taken — so a booking racing with the edit can never be squeezed out.
 */
export const updateSlotCapacity = async (
  hostId: string,
  slotId: string,
  capacity: number,
  now = new Date(),
) => {
  const slot = await ownSlot(hostId, slotId);
  if (slot.status === SlotStatus.CANCELLED) throw hostError("slotCancelled");
  if (slot.startsAt.getTime() <= now.getTime()) throw hostError("slotStarted");

  const [updated] = await db
    .update(availabilitySlot)
    .set({
      capacity,
      seatsLeft: sql`${availabilitySlot.seatsLeft} + (${capacity} - ${availabilitySlot.capacity})`,
      status: sql`CASE WHEN ${availabilitySlot.seatsLeft} + (${capacity} - ${availabilitySlot.capacity}) = 0 THEN 'FULL'::slot_status ELSE 'OPEN'::slot_status END`,
    })
    .where(
      and(
        eq(availabilitySlot.id, slotId),
        ne(availabilitySlot.status, SlotStatus.CANCELLED),
        sql`${availabilitySlot.capacity} - ${availabilitySlot.seatsLeft} <= ${capacity}`,
      ),
    )
    .returning({
      id: availabilitySlot.id,
      capacity: availabilitySlot.capacity,
      seatsLeft: availabilitySlot.seatsLeft,
      status: availabilitySlot.status,
    });
  if (!updated) throw hostError("capacityBelowBooked");

  return updated;
};

/**
 * Sets (or, with null, clears) a session's own price. Only for a session that
 * has not started and is not cancelled. The slot row is locked so a checkout
 * in flight quotes either the old price or the new one, never a mix; bookings
 * already made keep the price they were charged.
 */
export const updateSlotPrice = async (
  hostId: string,
  slotId: string,
  priceHalalas: number | null,
  now = new Date(),
) => {
  await ownSlot(hostId, slotId);

  return db.transaction(async (tx) => {
    const [slot] = await tx
      .select({
        id: availabilitySlot.id,
        status: availabilitySlot.status,
        startsAt: availabilitySlot.startsAt,
      })
      .from(availabilitySlot)
      .where(eq(availabilitySlot.id, slotId))
      .for("update");
    if (!slot) throw hostError("notFound");
    if (slot.status === SlotStatus.CANCELLED) throw hostError("slotCancelled");
    if (slot.startsAt.getTime() <= now.getTime()) {
      throw hostError("slotStarted");
    }

    if (priceHalalas === null) {
      await tx.delete(slotPrice).where(eq(slotPrice.slotId, slotId));
    } else {
      await tx
        .insert(slotPrice)
        .values({ slotId, priceHalalas })
        .onConflictDoUpdate({
          target: slotPrice.slotId,
          set: { priceHalalas, updatedAt: new Date() },
        });
    }

    return { id: slotId, priceHalalas };
  });
};

/**
 * Cancels a session that has not started: the bookings service closes it and
 * refunds every guest in full. The host's reason is kept for the record.
 */
export const cancelHostSlot = async (input: {
  actor: Actor;
  slotId: string;
  reason: string;
  now?: Date;
}) => {
  const slot = await ownSlot(input.actor.id, input.slotId);
  if (slot.status === SlotStatus.CANCELLED) throw hostError("slotCancelled");
  if (slot.startsAt.getTime() <= (input.now ?? new Date()).getTime()) {
    throw hostError("slotStarted");
  }

  await db
    .insert(slotCancellation)
    .values({
      slotId: slot.id,
      cancelledById: input.actor.id,
      reason: input.reason,
    })
    .onConflictDoNothing();

  const result = await cancelSlot({ slotId: slot.id, actor: input.actor });
  return {
    slotId: slot.id,
    cancelledBookings: result.cancelled.length,
    refundedHalalas: result.cancelled.reduce(
      (sum, row) => sum + row.refundedHalalas + row.pendingRefundHalalas,
      0,
    ),
    /** Refunds that did not go through yet; the cron retries them. */
    failed: result.failed.length,
  };
};
