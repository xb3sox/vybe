import { MIN_PAYOUT_HALALAS, MIN_PRICE_HALALAS } from "@workspace/api/lib/host";
import { REVIEW_WINDOW_DAYS } from "@workspace/api/lib/reviews";
import { formatMoney, formatNumber } from "@workspace/i18n";
import {
  FULL_REFUND_WINDOW_MS,
  guestRefundFor,
  quoteFor,
} from "@workspace/payments/pricing";
import {
  BOOKING_HOLD_MINUTES,
  BPS_DENOMINATOR,
  HALALAS_PER_UNIT,
  HOST_SHARE_BPS,
  SERVICE_FEE_BPS,
  VAT_BPS,
} from "@workspace/shared/constants";

const HOUR_MS = 60 * 60 * 1000;
const EXAMPLE_PRICE_HALALAS = 200 * HALALAS_PER_UNIT;
const EXAMPLE_GUESTS = 3;

/**
 * Every number the static pages quote, read from the same constants and the same
 * pricing functions the checkout uses. Change a rule in code and the copy follows.
 */
export const getFacts = (locale: string) => {
  const percent = (bps: number) =>
    formatNumber(bps / BPS_DENOMINATOR, { locale, style: "percent" });
  const count = (value: number) => formatNumber(value, { locale });
  const money = (halalas: number) => formatMoney(halalas, { locale });

  const quote = quoteFor(EXAMPLE_PRICE_HALALAS, EXAMPLE_GUESTS);
  const hostGets = Math.round(
    (quote.subtotalHalalas * HOST_SHARE_BPS) / BPS_DENOMINATOR,
  );
  const startsAt = new Date(FULL_REFUND_WINDOW_MS * 2);
  const refundAt = (msBefore: number) =>
    guestRefundFor({
      totalHalalas: quote.totalHalalas,
      serviceFeeHalalas: quote.serviceFeeHalalas,
      startsAt,
      now: new Date(startsAt.getTime() - msBefore),
    });

  return {
    /** Interpolation values shared by every string on the static pages. */
    values: {
      fee: percent(SERVICE_FEE_BPS),
      vat: percent(VAT_BPS),
      hostFee: percent(BPS_DENOMINATOR - HOST_SHARE_BPS),
      hostShare: percent(HOST_SHARE_BPS),
      hours: count(FULL_REFUND_WINDOW_MS / HOUR_MS),
      hold: count(BOOKING_HOLD_MINUTES),
      reviewDays: count(REVIEW_WINDOW_DAYS),
      minPayout: money(MIN_PAYOUT_HALALAS),
      minPrice: money(MIN_PRICE_HALALAS),
      price: money(EXAMPLE_PRICE_HALALAS),
      guests: count(EXAMPLE_GUESTS),
    },
    /** The worked example on "How it works", already formatted. */
    example: {
      subtotal: money(quote.subtotalHalalas),
      fee: money(quote.serviceFeeHalalas),
      total: money(quote.totalHalalas),
      vat: money(quote.vatHalalas),
      hostFee: money(quote.subtotalHalalas - hostGets),
      hostGets: money(hostGets),
      refundFull: money(refundAt(FULL_REFUND_WINDOW_MS)),
      refundHalf: money(refundAt(HOUR_MS)),
      refundNone: money(refundAt(0)),
    },
  };
};

export type Facts = ReturnType<typeof getFacts>;
