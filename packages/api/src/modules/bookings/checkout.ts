/**
 * Checkout: server-side quote → ONE transaction (idempotency claim, atomic
 * seat hold, PENDING_PAYMENT booking, pending payment + charge) → hosted
 * provider payment. Nothing here confirms a booking: see `settle.ts`.
 */
import { createHash, randomInt } from "node:crypto";

import { and, eq, inArray } from "@workspace/db";
import {
  availabilitySlot,
  booking,
  bookingCharge,
  experience,
  idempotencyKey,
  payment,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { quoteFor } from "@workspace/payments/pricing";
import {
  BOOKING_HOLD_MINUTES,
  BookingChargeKind,
  BookingStatus,
  ExperienceStatus,
  SlotStatus,
} from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { bookingError, isUniqueViolation } from "./errors";
import { lockSlot, reserveSeats } from "./ledger";
import { getPaymentProvider, localePath, appUrl } from "./provider";

import type { Tx } from "./ledger";

const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const OPERATION = "booking.create";

export const newBookingCode = () =>
  `VYB-${Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("")}`;

export const holdUntil = (now = new Date()) =>
  new Date(now.getTime() + BOOKING_HOLD_MINUTES * 60_000);

const loadSlot = async (slotId: string) => {
  const [row] = await db
    .select({ slot: availabilitySlot, experience })
    .from(availabilitySlot)
    .innerJoin(experience, eq(experience.id, availabilitySlot.experienceId))
    .where(eq(availabilitySlot.id, slotId));
  return row ?? null;
};

type SlotWithExperience = NonNullable<Awaited<ReturnType<typeof loadSlot>>>;

const assertBookable = (
  row: SlotWithExperience,
  input: { userId: string; guests: number; now: Date },
) => {
  const { slot, experience: listing } = row;

  if (
    listing.status !== ExperienceStatus.APPROVED ||
    listing.suspendedByAdmin
  ) {
    throw bookingError("slotUnavailable");
  }
  if (listing.hostId === input.userId) throw bookingError("ownListing");
  if (slot.status === SlotStatus.CANCELLED || slot.startsAt <= input.now) {
    throw bookingError("slotUnavailable");
  }
  if (input.guests < listing.minGuests || input.guests > listing.maxGuests) {
    throw bookingError("guestsOutOfRange");
  }
  if (slot.status === SlotStatus.FULL || slot.seatsLeft < input.guests) {
    throw bookingError("soldOut");
  }
};

/** Read-only, server-computed quote for the checkout page. */
export const getCheckoutQuote = async (input: {
  slotId: string;
  guests: number;
  userId: string;
  now?: Date;
}) => {
  const row = await loadSlot(input.slotId);
  if (!row) throw bookingError("notFound");
  assertBookable(row, { ...input, now: input.now ?? new Date() });

  return {
    slot: row.slot,
    experience: row.experience,
    quote: quoteFor(
      row.experience.priceHalalas,
      input.guests,
      row.experience.currency,
    ),
  };
};

export interface CheckoutResult {
  bookingId: string;
  chargeId: string;
  code: string;
}

const fingerprint = (body: unknown) =>
  createHash("sha256").update(JSON.stringify(body)).digest("hex");

/** Seats + booking + pending payment, in one transaction. */
const reserve = async (
  tx: Tx,
  input: { userId: string; slotId: string; guests: number; now: Date },
): Promise<CheckoutResult> => {
  /* Lock order: slot first (the listing is only read). */
  const slot = await lockSlot(tx, input.slotId);
  if (!slot) throw bookingError("notFound");
  const [listing] = await tx
    .select()
    .from(experience)
    .where(eq(experience.id, slot.experienceId));
  if (!listing) throw bookingError("notFound");
  assertBookable({ slot, experience: listing }, input);

  if (!(await reserveSeats(tx, slot.id, input.guests))) {
    throw bookingError("soldOut");
  }

  const quote = quoteFor(listing.priceHalalas, input.guests, listing.currency);
  const holdExpiresAt = holdUntil(input.now);
  const provider = getPaymentProvider();

  const [created] = await tx
    .insert(booking)
    .values({
      code: newBookingCode(),
      guestId: input.userId,
      hostId: listing.hostId,
      experienceId: listing.id,
      slotId: slot.id,
      guests: input.guests,
      unitPriceHalalas: quote.unitPriceHalalas,
      subtotalHalalas: quote.subtotalHalalas,
      serviceFeeHalalas: quote.serviceFeeHalalas,
      totalHalalas: quote.totalHalalas,
      currency: quote.currency,
      titleAr: listing.titleAr,
      titleEn: listing.titleEn,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      timezone: listing.timezone,
      cancellationPolicy: listing.cancellationPolicy,
      status: BookingStatus.PENDING_PAYMENT,
      holdExpiresAt,
    })
    .returning();
  if (!created) throw bookingError("slotUnavailable");

  const [pending] = await tx
    .insert(payment)
    .values({
      bookingId: created.id,
      userId: input.userId,
      amountHalalas: quote.totalHalalas,
      currency: quote.currency,
      provider: provider.name,
    })
    .returning();
  if (!pending) throw bookingError("slotUnavailable");

  const [charge] = await tx
    .insert(bookingCharge)
    .values({
      bookingId: created.id,
      paymentId: pending.id,
      userId: input.userId,
      kind: BookingChargeKind.INITIAL,
      amountHalalas: quote.totalHalalas,
      currency: quote.currency,
      provider: provider.name,
      guests: input.guests,
      holdExpiresAt,
    })
    .returning({ id: bookingCharge.id });
  if (!charge) throw bookingError("slotUnavailable");

  return { bookingId: created.id, chargeId: charge.id, code: created.code };
};

/** A live booking the guest already holds on this slot (double submit from another tab). */
const findLiveBooking = async (userId: string, slotId: string) => {
  const [row] = await db
    .select({ booking, chargeId: bookingCharge.id })
    .from(booking)
    .innerJoin(
      bookingCharge,
      and(
        eq(bookingCharge.bookingId, booking.id),
        eq(bookingCharge.kind, BookingChargeKind.INITIAL),
      ),
    )
    .where(
      and(
        eq(booking.guestId, userId),
        eq(booking.slotId, slotId),
        inArray(booking.status, [
          BookingStatus.PENDING_PAYMENT,
          BookingStatus.CONFIRMED,
        ]),
      ),
    );
  return row ?? null;
};

/**
 * Creates (or, for the same idempotency key, returns) the pending booking.
 * Same key + same body → same booking; same key + different body → 409.
 */
export const createCheckout = async (input: {
  userId: string;
  slotId: string;
  guests: number;
  idempotencyKey: string;
  now?: Date;
}): Promise<CheckoutResult> => {
  const now = input.now ?? new Date();
  const requestFingerprint = fingerprint({
    slotId: input.slotId,
    guests: input.guests,
  });

  try {
    return await db.transaction(async (tx) => {
      const claimed = await tx
        .insert(idempotencyKey)
        .values({
          actorId: input.userId,
          operation: OPERATION,
          key: input.idempotencyKey,
          requestFingerprint,
          expiresAt: new Date(now.getTime() + 24 * 60 * 60_000),
        })
        .onConflictDoNothing()
        .returning({ key: idempotencyKey.key });

      if (claimed.length === 0) {
        const [existing] = await tx
          .select()
          .from(idempotencyKey)
          .where(
            and(
              eq(idempotencyKey.actorId, input.userId),
              eq(idempotencyKey.operation, OPERATION),
              eq(idempotencyKey.key, input.idempotencyKey),
            ),
          );
        if (existing?.requestFingerprint !== requestFingerprint) {
          throw bookingError("idempotencyConflict");
        }
        const result = existing.result as CheckoutResult | null;
        if (!result) throw bookingError("idempotencyConflict");
        return result;
      }

      const result = await reserve(tx, { ...input, now });
      await tx
        .update(idempotencyKey)
        .set({ result, statusCode: 201 })
        .where(
          and(
            eq(idempotencyKey.actorId, input.userId),
            eq(idempotencyKey.operation, OPERATION),
            eq(idempotencyKey.key, input.idempotencyKey),
          ),
        );
      return result;
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;

    const live = await findLiveBooking(input.userId, input.slotId);
    if (
      live?.booking.status === BookingStatus.PENDING_PAYMENT &&
      live.booking.guests === input.guests
    ) {
      return {
        bookingId: live.booking.id,
        chargeId: live.chargeId,
        code: live.booking.code,
      };
    }
    throw bookingError("alreadyBooked");
  }
};

/**
 * Creates the hosted payment for a pending charge exactly once (the charge
 * row is locked while the provider is called) and returns its URL.
 */
export const ensureProviderPayment = async (input: {
  chargeId: string;
  locale: string;
}) => {
  const provider = getPaymentProvider();

  return db.transaction(async (tx) => {
    const [charge] = await tx
      .select({ charge: bookingCharge, booking })
      .from(bookingCharge)
      .innerJoin(booking, eq(booking.id, bookingCharge.bookingId))
      .where(eq(bookingCharge.id, input.chargeId))
      .for("update", { of: bookingCharge });
    if (!charge) throw bookingError("notFound");
    if (charge.charge.redirectUrl) {
      return {
        redirectUrl: charge.charge.redirectUrl,
        providerRef: charge.charge.providerRef,
      };
    }
    if (
      charge.charge.status !== "PENDING" ||
      charge.charge.holdExpiresAt <= new Date()
    ) {
      throw bookingError("slotUnavailable");
    }

    const kind =
      charge.charge.kind === BookingChargeKind.AMEND ? "&kind=amend" : "";
    const returnPath = `/checkout/return?booking=${charge.booking.id}${kind}`;
    let created;
    try {
      created = await provider.createPayment({
        amountHalalas: charge.charge.amountHalalas,
        currency: charge.charge.currency,
        description: `${charge.booking.code} · ${input.locale === "ar" ? charge.booking.titleAr : charge.booking.titleEn}`,
        reference: charge.charge.id,
        notifyUrl: `${appUrl()}/api/payments/webhooks/${provider.name}`,
        returnUrl: localePath(input.locale, returnPath),
        backUrl: localePath(input.locale, returnPath),
        expiresAt: charge.charge.holdExpiresAt,
        locale: input.locale,
        metadata: {
          bookingId: charge.booking.id,
          bookingCode: charge.booking.code,
        },
      });
    } catch (error) {
      logger.error("payment creation failed", {
        chargeId: charge.charge.id,
        error: error instanceof Error ? error.message : "unknown",
      });
      throw bookingError("providerUnavailable");
    }

    await tx
      .update(bookingCharge)
      .set({
        providerRef: created.providerRef,
        redirectUrl: created.redirectUrl,
      })
      .where(eq(bookingCharge.id, charge.charge.id));
    if (charge.charge.kind === BookingChargeKind.INITIAL) {
      await tx
        .update(payment)
        .set({ providerRef: created.providerRef })
        .where(eq(payment.id, charge.charge.paymentId));
    }

    return created;
  });
};
