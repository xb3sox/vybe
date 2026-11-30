/** Hosted provider payment for a pending charge (step after `checkout.ts`). */
import { eq } from "@workspace/db";
import { booking, bookingCharge, payment } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { BookingChargeKind } from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { bookingError } from "./errors";
import { appUrl, getPaymentProvider, localePath } from "./provider";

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
