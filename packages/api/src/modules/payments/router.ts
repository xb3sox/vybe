import { Hono } from "hono";
import * as z from "zod";

import { and, eq } from "@workspace/db";
import { booking, bookingCharge } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { fakePaymentControls } from "@workspace/payments";
import { env } from "@workspace/payments/env";
import { HttpStatusCode, NodeEnv } from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";
import { HttpException } from "@workspace/shared/utils";

import { requireUser, validate } from "../../middleware";
import { bookingError } from "../bookings/errors";
import { getPaymentProvider } from "../bookings/provider";
import { settleCharge } from "../bookings/settle";

/** A pending/settled charge on the fake provider that belongs to this user. */
const ownFakeCharge = async (providerRef: string, userId: string) => {
  /* Never in production, whatever the provider config says. */
  if (env.NODE_ENV === NodeEnv.PRODUCTION) throw bookingError("notFound");
  const provider = getPaymentProvider();
  if (!provider.isFake) throw bookingError("notFound");

  const [row] = await db
    .select({ charge: bookingCharge, booking })
    .from(bookingCharge)
    .innerJoin(booking, eq(booking.id, bookingCharge.bookingId))
    .where(
      and(
        eq(bookingCharge.provider, provider.name),
        eq(bookingCharge.providerRef, providerRef),
        eq(bookingCharge.userId, userId),
      ),
    );
  if (!row) throw bookingError("notFound");
  return row;
};

/** Moyasar invoice callback body: only the invoice id is read (never trusted for money). */
const invoiceCallbackSchema = z.object({ id: z.string().min(1).max(128) });

const fakeSettleSchema = z.object({
  ref: z.string().min(1).max(128),
  outcome: z.enum(["paid", "failed"]),
  method: z.enum(["mada", "card", "applepay", "stcpay"]).default("mada"),
});

/**
 * payments API — mounted at `/api/payments`.
 * Webhooks are authenticated by the provider (secret token / signature) and
 * only *trigger* a fetch-to-confirm; the body is never trusted for money.
 */
export const paymentsRouter = new Hono<{ Variables: { locale: string } }>()
  .post("/webhooks/:provider", async (c) => {
    const provider = getPaymentProvider();
    if (c.req.param("provider") !== provider.name) {
      throw new HttpException(HttpStatusCode.NOT_FOUND);
    }

    const rawBody = await c.req.text();
    const event = await provider.verifyWebhook({
      rawBody,
      headers: c.req.raw.headers,
    });
    if (!event) {
      logger.warn("rejected unauthenticated payment webhook");
      throw new HttpException(HttpStatusCode.UNAUTHORIZED, {
        code: "error.unauthorized",
      });
    }
    if (!event.providerRef) return c.json({ received: true });

    const result = await settleCharge({ providerRef: event.providerRef });
    return c.json({ received: true, outcome: result.outcome });
  })
  /*
   * Invoice `callback_url` (Moyasar POSTs the invoice object when it is paid).
   * Unauthenticated by design, so it is only a trigger: the id must be one of
   * our charges, and the status always comes from a fetch to the provider.
   */
  .post("/callbacks/:provider", async (c) => {
    const provider = getPaymentProvider();
    if (c.req.param("provider") !== provider.name) {
      throw new HttpException(HttpStatusCode.NOT_FOUND);
    }
    const parsed = invoiceCallbackSchema.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!parsed.success) {
      throw new HttpException(HttpStatusCode.BAD_REQUEST);
    }
    const result = await settleCharge({ providerRef: parsed.data.id });
    return c.json({ received: true, outcome: result.outcome });
  })
  /* ---- Fake provider simulator (404 whenever a real provider is configured) ---- */
  .get("/fake/:ref", requireUser, async (c) => {
    const { charge, booking: trip } = await ownFakeCharge(
      c.req.param("ref"),
      c.var.user.id,
    );
    const remote = fakePaymentControls.peek(c.req.param("ref"));
    return c.json({
      bookingId: trip.id,
      chargeId: charge.id,
      code: trip.code,
      titleAr: trip.titleAr,
      titleEn: trip.titleEn,
      amountHalalas: remote.amountHalalas,
      currency: remote.currency,
      status: remote.status,
      isAmend: charge.kind === "AMEND",
    });
  })
  .post(
    "/fake/settle",
    requireUser,
    validate("json", fakeSettleSchema),
    async (c) => {
      const body = c.req.valid("json");
      const { booking: trip } = await ownFakeCharge(body.ref, c.var.user.id);
      fakePaymentControls.settle(body.ref, body.outcome, body.method);

      /* Same path as a real provider: signed webhook → fetch-to-confirm. */
      const provider = getPaymentProvider();
      const event = await provider.verifyWebhook(
        fakePaymentControls.webhook(body.ref),
      );
      const result = event?.providerRef
        ? await settleCharge({ providerRef: event.providerRef })
        : null;
      return c.json({ bookingId: trip.id, outcome: result?.outcome ?? null });
    },
  );
