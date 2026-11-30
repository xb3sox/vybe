import { quoteFor, sessionUnitPrice } from "@workspace/payments/pricing";
import { BPS_DENOMINATOR, SERVICE_FEE_BPS } from "@workspace/shared/constants";

/** Whole percent shown next to the fee line (12). */
export const SERVICE_FEE_PERCENT = (SERVICE_FEE_BPS * 100) / BPS_DENOMINATOR;

/**
 * Price preview for the experience page, in integer halalas. Uses the same
 * function as the checkout quote (`@workspace/payments/pricing`), so the
 * numbers (incl. the VAT-included line) always match what checkout charges.
 */
export const getPriceBreakdown = (unitPriceHalalas: number, guests: number) =>
  quoteFor(unitPriceHalalas, guests);

/** Per-person price of one session: its own price when the host set one, else the listing price. */
export const sessionPrice = (
  listingPriceHalalas: number,
  slot: { priceHalalas: number | null } | null | undefined,
) => sessionUnitPrice(listingPriceHalalas, slot?.priceHalalas);
