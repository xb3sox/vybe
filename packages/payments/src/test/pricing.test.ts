import { describe, expect, it } from "vitest";

import {
  amendChargeFor,
  amendQuoteFor,
  amendRefundFor,
  divideRounded,
  FULL_REFUND_WINDOW_MS,
  guestRefundFor,
  quoteFor,
  refundDeadlinesFor,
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

describe("guestRefundFor by policy (#122)", () => {
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  const startsAt = new Date("2026-12-20T18:00:00+03:00");
  const booking = { totalHalalas: 22_400, serviceFeeHalalas: 2_400, startsAt };
  const odd = { totalHalalas: 1_121, serviceFeeHalalas: 120, startsAt };
  const at = (msBefore: number) => new Date(startsAt.getTime() - msBefore);

  const cases = [
    ["MODERATE", 5 * DAY, 22_400, "FULL"],
    ["MODERATE", 5 * DAY - 1, 10_000, "HALF"],
    ["MODERATE", DAY, 10_000, "HALF"],
    ["MODERATE", DAY - 1, 0, "NONE"],
    ["MODERATE", 0, 0, "NONE"],
    ["STRICT", 30 * DAY, 10_000, "HALF"],
    ["STRICT", 7 * DAY, 10_000, "HALF"],
    ["STRICT", 7 * DAY - 1, 0, "NONE"],
    ["STRICT", DAY, 0, "NONE"],
    ["STRICT", 0, 0, "NONE"],
  ] as const;

  it.each(cases)(
    "%s at %i ms before start refunds %i (%s)",
    (policy, msBefore, refund, tier) => {
      const now = at(msBefore);
      expect(guestRefundFor({ ...booking, now, policy })).toBe(refund);
      expect(refundTierFor(startsAt, now, policy)).toBe(tier);
    },
  );

  it("rounds an odd half up for MODERATE and STRICT", () => {
    expect(
      guestRefundFor({ ...odd, now: at(2 * DAY), policy: "MODERATE" }),
    ).toBe(501);
    expect(guestRefundFor({ ...odd, now: at(7 * DAY), policy: "STRICT" })).toBe(
      501,
    );
  });

  it("FLEXIBLE by name matches the default", () => {
    for (const msBefore of [DAY, DAY - 1, 1, 0]) {
      const now = at(msBefore);
      expect(guestRefundFor({ ...booking, now, policy: "FLEXIBLE" })).toBe(
        guestRefundFor({ ...booking, now }),
      );
    }
  });

  it("gives the deadlines each policy shows in copy", () => {
    expect(refundDeadlinesFor(startsAt, "FLEXIBLE")).toEqual({
      fullUntil: at(DAY),
      halfUntil: startsAt,
    });
    expect(refundDeadlinesFor(startsAt, "MODERATE")).toEqual({
      fullUntil: at(5 * DAY),
      halfUntil: at(DAY),
    });
    expect(refundDeadlinesFor(startsAt, "STRICT")).toEqual({
      fullUntil: null,
      halfUntil: at(7 * DAY),
    });
  });
});

describe("amendRefundFor", () => {
  const startsAt = new Date("2026-12-20T18:00:00+03:00");
  const DAY = 24 * 60 * 60 * 1000;
  const current = quoteFor(10_000, 4);
  const next = quoteFor(10_000, 2);
  const at = (msBefore: number) => new Date(startsAt.getTime() - msBefore);

  it("FLEXIBLE refunds the whole difference, even inside 24h", () => {
    for (const msBefore of [10 * DAY, 1]) {
      expect(
        amendRefundFor({
          current,
          next,
          startsAt,
          now: at(msBefore),
          policy: "FLEXIBLE",
        }),
      ).toBe(22_400);
    }
  });

  it("MODERATE / STRICT refund the dropped seats by the cancel tier", () => {
    const refund = (policy: "MODERATE" | "STRICT", msBefore: number) =>
      amendRefundFor({ current, next, startsAt, now: at(msBefore), policy });
    expect(refund("MODERATE", 5 * DAY)).toBe(22_400);
    expect(refund("MODERATE", 2 * DAY)).toBe(10_000);
    expect(refund("MODERATE", DAY - 1)).toBe(0);
    expect(refund("STRICT", 7 * DAY)).toBe(10_000);
    expect(refund("STRICT", 7 * DAY - 1)).toBe(0);
  });

  it("refunds nothing when the party does not shrink", () => {
    expect(
      amendRefundFor({
        current,
        next: current,
        startsAt,
        now: at(10 * DAY),
        policy: "MODERATE",
      }),
    ).toBe(0);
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

describe("amendChargeFor", () => {
  it("credits money still held above the current total before charging", () => {
    /* STRICT 2 → 1 kept 22 400; 1 → 2 again owes nothing more. */
    expect(amendChargeFor(11_200, 22_400 - 11_200)).toBe(0);
    /* MODERATE 2 → 1 refunded 5 000: 17 400 held, 5 000 still owed. */
    expect(amendChargeFor(11_200, 17_400 - 11_200)).toBe(5_000);
    expect(amendChargeFor(11_200, 0)).toBe(11_200);
    expect(amendChargeFor(11_200, -500)).toBe(11_200);
    expect(amendChargeFor(-11_200, 5_000)).toBe(0);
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
