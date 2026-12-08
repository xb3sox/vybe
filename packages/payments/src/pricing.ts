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
 * Guest cancellation refund, by the booking's snapshotted policy (t = time to start):
 *   FLEXIBLE  t ≥ 24h → full · 0 < t < 24h → half · t ≤ 0 → 0 (refused upstream)
 *   MODERATE  t ≥ 5d  → full · 24h ≤ t < 5d → half · t < 24h → 0
 *   STRICT    t ≥ 7d  → half · t < 7d → 0
 *   full = everything still held; half = round((total − fee) / 2).
 * Host / admin / slot cancellation → full, for every policy.
 *
 * Rounding is half-up on exact integers (no floats are ever multiplied).
 */
import {
  BPS_DENOMINATOR,
  CancellationPolicy,
  DEFAULT_CURRENCY,
  SERVICE_FEE_BPS,
  VAT_BPS,
} from "@workspace/shared/constants";

const DAY_MS = 24 * 60 * 60 * 1000;

/** FLEXIBLE's full-refund window. */
export const FULL_REFUND_WINDOW_MS = DAY_MS;

export interface RefundWindows {
  /** Full refund at least this long before start; null = never full. */
  fullMs: number | null;
  /** Half refund at least this long before start (when not full). */
  halfMs: number;
}

/**
 * Refund windows per cancellation policy (owner decision on #122).
 * FLEXIBLE's half tier runs until the start: t > 0 is t ≥ 1 ms (integer ms).
 */
export const REFUND_WINDOWS: Record<CancellationPolicy, RefundWindows> = {
  [CancellationPolicy.FLEXIBLE]: { fullMs: DAY_MS, halfMs: 1 },
  [CancellationPolicy.MODERATE]: { fullMs: 5 * DAY_MS, halfMs: DAY_MS },
  [CancellationPolicy.STRICT]: { fullMs: null, halfMs: 7 * DAY_MS },
};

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

export const RefundTier = {
  FULL: "FULL",
  HALF: "HALF",
  NONE: "NONE",
} as const;
export type RefundTier = (typeof RefundTier)[keyof typeof RefundTier];

/** The tier a guest cancellation gets at `now` under the booking's `policy`. */
export const refundTierFor = (
  startsAt: Date,
  now = new Date(),
  policy: CancellationPolicy = CancellationPolicy.FLEXIBLE,
): RefundTier => {
  const { fullMs, halfMs } = REFUND_WINDOWS[policy];
  const msToStart = startsAt.getTime() - now.getTime();
  if (fullMs !== null && msToStart >= fullMs) return RefundTier.FULL;
  if (msToStart >= halfMs) return RefundTier.HALF;
  return RefundTier.NONE;
};

export interface GuestRefundInput {
  totalHalalas: number;
  serviceFeeHalalas: number;
  startsAt: Date;
  now?: Date;
  /** The booking's snapshotted policy, never the listing's current one. */
  policy?: CancellationPolicy;
}

/** What a guest gets back when they cancel, by the booking's policy. */
export const guestRefundFor = ({
  totalHalalas,
  serviceFeeHalalas,
  startsAt,
  now = new Date(),
  policy = CancellationPolicy.FLEXIBLE,
}: GuestRefundInput) => {
  assertHalalas(totalHalalas, "totalHalalas");
  assertHalalas(serviceFeeHalalas, "serviceFeeHalalas");

  const tier = refundTierFor(startsAt, now, policy);
  if (tier === RefundTier.FULL) return totalHalalas;
  if (tier === RefundTier.HALF) {
    return divideRounded(Math.max(0, totalHalalas - serviceFeeHalalas), 2);
  }

  return 0;
};

/**
 * Deadlines for copy: full refund until `fullUntil`, half until `halfUntil`.
 * null = the policy has no such tier. FLEXIBLE's half tier ends at the start.
 */
export const refundDeadlinesFor = (
  startsAt: Date,
  policy: CancellationPolicy,
) => {
  const { fullMs, halfMs } = REFUND_WINDOWS[policy];
  const start = startsAt.getTime();

  return {
    fullUntil: fullMs === null ? null : new Date(start - fullMs),
    halfUntil: new Date(start - (halfMs <= 1 ? 0 : halfMs)),
  };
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

/**
 * What a bigger party still has to pay. Money kept from an earlier smaller
 * party (MODERATE / STRICT keep part of it) is still held above the current
 * total, so it counts first: the guest never pays twice for the same seat.
 */
export const amendChargeFor = (deltaHalalas: number, creditHalalas: number) =>
  Math.max(0, deltaHalalas - Math.max(0, creditHalalas));

/**
 * Refund owed when a guest shrinks the party. FLEXIBLE keeps its rule (the
 * whole difference back until the start). MODERATE / STRICT refund the dropped
 * seats by the same tier as a cancellation, so a smaller party is never a
 * cheaper way out than cancelling.
 */
export const amendRefundFor = ({
  current,
  next,
  startsAt,
  now = new Date(),
  policy,
}: {
  current: { totalHalalas: number; serviceFeeHalalas: number };
  next: { totalHalalas: number; serviceFeeHalalas: number };
  startsAt: Date;
  now?: Date;
  policy: CancellationPolicy;
}) => {
  const removedTotal = Math.max(0, current.totalHalalas - next.totalHalalas);
  if (policy === CancellationPolicy.FLEXIBLE) return removedTotal;

  return guestRefundFor({
    totalHalalas: removedTotal,
    serviceFeeHalalas: Math.max(
      0,
      current.serviceFeeHalalas - next.serviceFeeHalalas,
    ),
    startsAt,
    now,
    policy,
  });
};
