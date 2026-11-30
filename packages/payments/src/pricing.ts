/**
 * Vybe money maths — the ONE place prices, fees, VAT and refunds are computed.
 * Pure integer arithmetic on halalas (1 SAR = 100). Safe to import on the client
 * for display, but the server always recomputes before charging.
 *
 *   unitPrice = the session's own price, else the listing price (sessionUnitPrice)
 *   subtotal = unitPrice × guests
 *   fee      = round(subtotal × SERVICE_FEE_BPS / 10 000)          (12%)
 *   total    = subtotal + fee                                     (what the guest pays)
 *   vat      = round(total × VAT_BPS / (10 000 + VAT_BPS))           (15%, included in total)
 *
 * Guest cancellation refund (every policy, legacy rule):
 *   ≥ 24h before start  → everything still held (full)
 *   0 < t < 24h         → round((total − fee) / 2)
 *   at/after start      → 0 (cancellation refused upstream)
 * Host / admin / slot cancellation → full.
 *
 * Rounding is half-up on exact integers (no floats are ever multiplied).
 */
import {
  BPS_DENOMINATOR,
  DEFAULT_CURRENCY,
  SERVICE_FEE_BPS,
  VAT_BPS,
} from "@workspace/shared/constants";

export const FULL_REFUND_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface Quote {
  unitPriceHalalas: number;
  guests: number;
  subtotalHalalas: number;
  serviceFeeHalalas: number;
  totalHalalas: number;
  /** VAT included in `totalHalalas` (not added on top). */
  vatHalalas: number;
  currency: string;
}

const assertHalalas = (value: number, name: string) => {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer (halalas).`);
  }
};

/** round(numerator / denominator), half-up, for non-negative integers. */
export const divideRounded = (numerator: number, denominator: number) => {
  assertHalalas(numerator, "numerator");
  if (!Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new RangeError("denominator must be a positive integer.");
  }

  return Math.floor((2 * numerator + denominator) / (2 * denominator));
};

export const serviceFeeFor = (subtotalHalalas: number) =>
  divideRounded(subtotalHalalas * SERVICE_FEE_BPS, BPS_DENOMINATOR);

export const vatIncludedIn = (totalHalalas: number) =>
  divideRounded(totalHalalas * VAT_BPS, BPS_DENOMINATOR + VAT_BPS);

/**
 * The per-person price of ONE session: the host's own price for that session
 * when they set one (`slot_price`), otherwise the listing price. Every quote
 * for a session (listing page, checkout, the expected-total check) starts here.
 */
export const sessionUnitPrice = (
  listingPriceHalalas: number,
  slotPriceHalalas: number | null | undefined,
) => slotPriceHalalas ?? listingPriceHalalas;

export const quoteFor = (
  unitPriceHalalas: number,
  guests: number,
  currency: string = DEFAULT_CURRENCY,
): Quote => {
  assertHalalas(unitPriceHalalas, "unitPriceHalalas");
  if (!Number.isSafeInteger(guests) || guests < 1) {
    throw new RangeError("guests must be a positive integer.");
  }

  const subtotalHalalas = unitPriceHalalas * guests;
  /* Matches the int4 columns; the DB CHECKs would reject anything larger anyway. */
  if (subtotalHalalas > 2_000_000_000) {
    throw new RangeError("subtotal is out of range.");
  }

  const serviceFeeHalalas = serviceFeeFor(subtotalHalalas);
  const totalHalalas = subtotalHalalas + serviceFeeHalalas;

  return {
    unitPriceHalalas,
    guests,
    subtotalHalalas,
    serviceFeeHalalas,
    totalHalalas,
    vatHalalas: vatIncludedIn(totalHalalas),
    currency,
  };
};

export interface GuestRefundInput {
  totalHalalas: number;
  serviceFeeHalalas: number;
  startsAt: Date;
  now?: Date;
}

/** What a guest gets back when they cancel (before the 24h boundary: full). */
export const guestRefundFor = ({
  totalHalalas,
  serviceFeeHalalas,
  startsAt,
  now = new Date(),
}: GuestRefundInput) => {
  assertHalalas(totalHalalas, "totalHalalas");
  assertHalalas(serviceFeeHalalas, "serviceFeeHalalas");

  const msToStart = startsAt.getTime() - now.getTime();

  if (msToStart >= FULL_REFUND_WINDOW_MS) return totalHalalas;
  if (msToStart > 0) {
    return divideRounded(Math.max(0, totalHalalas - serviceFeeHalalas), 2);
  }

  return 0;
};

export const RefundTier = {
  FULL: "FULL",
  HALF: "HALF",
  NONE: "NONE",
} as const;
export type RefundTier = (typeof RefundTier)[keyof typeof RefundTier];

export const refundTierFor = (startsAt: Date, now = new Date()): RefundTier => {
  const msToStart = startsAt.getTime() - now.getTime();
  if (msToStart >= FULL_REFUND_WINDOW_MS) return RefundTier.FULL;
  if (msToStart > 0) return RefundTier.HALF;
  return RefundTier.NONE;
};

export interface AmendQuote {
  quote: Quote;
  /** > 0: guest pays this much more. < 0: guest is refunded the absolute value. */
  deltaHalalas: number;
}

/** Re-price a party-size change at the ORIGINAL unit price snapshot. */
export const amendQuoteFor = (
  current: { unitPriceHalalas: number; totalHalalas: number; currency: string },
  newGuests: number,
): AmendQuote => {
  const quote = quoteFor(current.unitPriceHalalas, newGuests, current.currency);

  return { quote, deltaHalalas: quote.totalHalalas - current.totalHalalas };
};
