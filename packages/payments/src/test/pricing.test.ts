import { describe, expect, it } from "vitest";

import {
  amendQuoteFor,
  divideRounded,
  FULL_REFUND_WINDOW_MS,
  guestRefundFor,
  quoteFor,
  refundTierFor,
  serviceFeeFor,
  sessionUnitPrice,
  vatIncludedIn,
} from "../pricing";

/** Deterministic PRNG (mulberry32) so property runs are reproducible. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

describe("quoteFor", () => {
  it("prices unit × guests + 12% fee, VAT included", () => {
    const quote = quoteFor(35_000, 2);
    expect(quote).toEqual({
      unitPriceHalalas: 35_000,
      guests: 2,
      subtotalHalalas: 70_000,
      serviceFeeHalalas: 8_400,
      totalHalalas: 78_400,
      /* 78 400 × 15 / 115 = 10 226.09 → 10 226 */
      vatHalalas: 10_226,
      currency: "SAR",
    });
  });

  it("rounds the fee half-up like the legacy Math.round", () => {
    expect(serviceFeeFor(1)).toBe(0);
    expect(serviceFeeFor(5)).toBe(1); // 0.6
    expect(serviceFeeFor(125)).toBe(15);
    expect(serviceFeeFor(12_345)).toBe(Math.round(12_345 * 0.12));
  });

  it("rejects non-integer or negative money and guests", () => {
    expect(() => quoteFor(10.5, 1)).toThrow(RangeError);
    expect(() => quoteFor(-1, 1)).toThrow(RangeError);
    expect(() => quoteFor(100, 0)).toThrow(RangeError);
    expect(() => quoteFor(100, 1.5)).toThrow(RangeError);
    expect(() => quoteFor(2_000_000_000, 2)).toThrow(RangeError);
  });

  it("holds its invariants for 5 000 random quotes (property)", () => {
    const next = random(42);
    for (let run = 0; run < 5_000; run++) {
      const unit = Math.floor(next() * 500_000);
      const guests = 1 + Math.floor(next() * 20);
      const quote = quoteFor(unit, guests);

      expect(Number.isInteger(quote.totalHalalas)).toBe(true);
      expect(quote.subtotalHalalas).toBe(unit * guests);
      expect(quote.totalHalalas).toBe(
        quote.subtotalHalalas + quote.serviceFeeHalalas,
      );
      expect(quote.serviceFeeHalalas).toBe(Math.round(unit * guests * 0.12));
      /* VAT is the 15/115 share of the total, within half a halala. */
      expect(
        Math.abs(quote.vatHalalas - (quote.totalHalalas * 15) / 115),
      ).toBeLessThanOrEqual(0.5);
      expect(quote.vatHalalas).toBeLessThanOrEqual(quote.totalHalalas);
    }
  });
});

describe("divideRounded / vatIncludedIn", () => {
  it("rounds half up on exact integers", () => {
    expect(divideRounded(5, 2)).toBe(3);
    expect(divideRounded(4, 2)).toBe(2);
    expect(divideRounded(1, 3)).toBe(0);
    expect(vatIncludedIn(11_500)).toBe(1_500);
    expect(vatIncludedIn(0)).toBe(0);
  });
});

describe("guestRefundFor (refund tiers)", () => {
  const startsAt = new Date("2026-12-10T18:00:00+03:00");
  const booking = { totalHalalas: 22_400, serviceFeeHalalas: 2_400, startsAt };

  it("refunds in full at exactly 24h before start", () => {
    const now = new Date(startsAt.getTime() - FULL_REFUND_WINDOW_MS);
    expect(guestRefundFor({ ...booking, now })).toBe(22_400);
    expect(refundTierFor(startsAt, now)).toBe("FULL");
  });

  it("refunds half of (total − fee) one millisecond inside 24h", () => {
    const now = new Date(startsAt.getTime() - FULL_REFUND_WINDOW_MS + 1);
    expect(guestRefundFor({ ...booking, now })).toBe(10_000);
    expect(refundTierFor(startsAt, now)).toBe("HALF");
  });

  it("rounds an odd half up", () => {
    const now = new Date(startsAt.getTime() - 60_000);
    expect(
      guestRefundFor({
        totalHalalas: 1_121,
        serviceFeeHalalas: 120,
        startsAt,
        now,
      }),
    ).toBe(501); // 1001 / 2 = 500.5
  });

  it("refunds nothing at or after start", () => {
    expect(guestRefundFor({ ...booking, now: startsAt })).toBe(0);
    expect(refundTierFor(startsAt, startsAt)).toBe("NONE");
  });
});

describe("amendQuoteFor", () => {
  it("charges the difference at the original unit price", () => {
    const current = quoteFor(10_000, 2);
    const result = amendQuoteFor(current, 3);
    expect(result.quote.totalHalalas).toBe(33_600);
    expect(result.deltaHalalas).toBe(33_600 - 22_400);
  });

  it("refunds the difference when the party shrinks, zero when unchanged", () => {
    const current = quoteFor(10_000, 4);
    expect(amendQuoteFor(current, 2).deltaHalalas).toBe(22_400 - 44_800);
    expect(amendQuoteFor(current, 4).deltaHalalas).toBe(0);
  });
});

describe("sessionUnitPrice", () => {
  it("uses the session's own price when set (free included), else the listing's", () => {
    expect(sessionUnitPrice(10_000, null)).toBe(10_000);
    expect(sessionUnitPrice(10_000, undefined)).toBe(10_000);
    expect(sessionUnitPrice(10_000, 15_000)).toBe(15_000);
    expect(sessionUnitPrice(10_000, 0)).toBe(0);
    expect(quoteFor(sessionUnitPrice(10_000, 15_000), 2).totalHalalas).toBe(
      33_600,
    );
  });
});
