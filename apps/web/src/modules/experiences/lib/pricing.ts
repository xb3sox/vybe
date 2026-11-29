import { BPS_DENOMINATOR, SERVICE_FEE_BPS } from "@workspace/shared/constants";

/** Whole percent shown next to the fee line (12). */
export const SERVICE_FEE_PERCENT = (SERVICE_FEE_BPS * 100) / BPS_DENOMINATOR;

/**
 * Price preview for the experience page, in integer halalas. Same rule as the
 * booking record: fee = round(subtotal × SERVICE_FEE_BPS). Checkout is the
 * source of truth; this only shows the guest what to expect.
 */
export const getPriceBreakdown = (unitPriceHalalas: number, guests: number) => {
  const subtotalHalalas = unitPriceHalalas * guests;
  const serviceFeeHalalas = Math.round(
    (subtotalHalalas * SERVICE_FEE_BPS) / BPS_DENOMINATOR,
  );

  return {
    subtotalHalalas,
    serviceFeeHalalas,
    totalHalalas: subtotalHalalas + serviceFeeHalalas,
  };
};
