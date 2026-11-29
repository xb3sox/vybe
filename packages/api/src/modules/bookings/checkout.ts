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
  NotificationType,
  PaymentStatus,
  SlotStatus,
} from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { lockActiveAccounts } from "./accounts";
import { bookingError, isUniqueViolation } from "./errors";
import { lockSlot, notify, reserveSeats } from "./ledger";
import { getPaymentProvider, localePath, appUrl } from "./provider";

import type { Tx } from "./ledger";

const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const OPERATION = "booking.create";
/** Provider name on the payment row of a free booking (no money moves). */
export const FREE_PROVIDER = "none";

export const newBookingCode = () =>
  `VYB-${Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("")}`;

/** Seats are held 15 minutes, never past the session start. */
export const holdUntil = (now: Date, startsAt: Date) =>
  new Date(
    Math.min(now.getTime() + BOOKING_HOLD_MINUTES * 60_000, startsAt.getTime()),
  );

/** A paid total must reach the provider minimum; 0 is a free booking (no payment). */
export const assertPayable = (totalHalalas: number) => {
  if (
    totalHalalas > 0 &&
    totalHalalas < getPaymentProvider().minimumAmountHalalas
  ) {
    throw bookingError("belowMinimum");
  }
};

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
  const quote = quoteFor(
    row.experience.priceHalalas,
    input.guests,
    row.experience.currency,
  );
  assertPayable(quote.totalHalalas);

  return { slot: row.slot, experience: row.experience, quote };
};

export interface CheckoutResult {
  bookingId: string;
  /** Null for a free booking (confirmed at once, nothing to pay). */
  chargeId: string | null;
  code: string;
}

/** The total (and currency) the guest saw on the checkout page. */
export interface ExpectedPrice {
  totalHalalas: number;
  currency: string;
}

const matchesQuote = (
  expected: ExpectedPrice,
  quote: { totalHalalas: number; currency: string },
) =>
  expected.totalHalalas === quote.totalHalalas &&
  expected.currency === quote.currency;

const fingerprint = (body: unknown) =>
  createHash("sha256").update(JSON.stringify(body)).digest("hex");

/** Seats + booking + pending payment, in one transaction. */
const reserve = async (
  tx: Tx,
  input: {
    userId: string;
    slotId: string;
    guests: number;
    now: Date;
    expected?: ExpectedPrice;
  },
): Promise<CheckoutResult> => {
  /* Lock order: guest + host accounts (vs. account deletion), then slot; the listing is only read. */
  const [owner] = await tx
    .select({ hostId: experience.hostId })
    .from(availabilitySlot)
    .innerJoin(experience, eq(experience.id, availabilitySlot.experienceId))
    .where(eq(availabilitySlot.id, input.slotId));
  if (!owner) throw bookingError("notFound");
  await lockActiveAccounts(tx, [input.userId, owner.hostId]);

  const slot = await lockSlot(tx, input.slotId);
  if (!slot) throw bookingError("notFound");
  /* Shared lock: a host pausing the listing (FOR UPDATE) waits for this
     checkout, or this checkout sees the pause. Never both. */
  const [listing] = await tx
    .select()
    .from(experience)
    .where(eq(experience.id, slot.experienceId))
    .for("share");
  if (!listing) throw bookingError("notFound");
  assertBookable({ slot, experience: listing }, input);
  const quote = quoteFor(listing.priceHalalas, input.guests, listing.currency);
  /* Under the listing lock: never charge a total the guest was not shown. */
  if (input.expected && !matchesQuote(input.expected, quote)) {
    throw bookingError("priceChanged");
  }
  /* Before any seat is held: the provider would refuse this amount. */
  assertPayable(quote.totalHalalas);

  if (!(await reserveSeats(tx, slot.id, input.guests))) {
    throw bookingError("soldOut");
  }

  const isFree = quote.totalHalalas === 0;
  const holdExpiresAt = holdUntil(input.now, slot.startsAt);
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
      status: isFree ? BookingStatus.CONFIRMED : BookingStatus.PENDING_PAYMENT,
      holdExpiresAt: isFree ? null : holdExpiresAt,
      confirmedAt: isFree ? input.now : null,
    })
    .returning();
  if (!created) throw bookingError("slotUnavailable");

  if (isFree) {
    await tx.insert(payment).values({
      bookingId: created.id,
      userId: input.userId,
      amountHalalas: 0,
      currency: quote.currency,
      provider: FREE_PROVIDER,
      status: PaymentStatus.PAID,
    });
    await notify(tx, {
      userId: created.guestId,
      type: NotificationType.BOOKING_CONFIRMED,
      booking: created,
      link: `/trips/${created.id}`,
    });
    await notify(tx, {
      userId: created.hostId,
      type: NotificationType.NEW_BOOKING,
      booking: created,
      link: "/host/bookings",
    });
    return { bookingId: created.id, chargeId: null, code: created.code };
  }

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
    .leftJoin(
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
  /** What the guest was shown. The API route always sends it; a mismatch is `priceChanged`. */
  expected?: ExpectedPrice;
  now?: Date;
}): Promise<CheckoutResult> => {
  const now = input.now ?? new Date();
  const requestFingerprint = fingerprint({
    slotId: input.slotId,
    guests: input.guests,
    ...(input.expected ? { expected: input.expected } : {}),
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
      live.booking.guests === input.guests &&
      (!input.expected || matchesQuote(input.expected, live.booking))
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
        /* Moyasar POSTs the invoice here when paid; the route only triggers a fetch-to-confirm. */
        notifyUrl: `${appUrl()}/api/payments/callbacks/${provider.name}`,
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
