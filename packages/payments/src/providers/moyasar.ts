/**
 * Moyasar (https://docs.moyasar.com) via the hosted **invoice** checkout page:
 * card / mada / Apple Pay / STC Pay details are entered on checkout.moyasar.com,
 * never on Vybe. Amounts are integer halalas (Moyasar "smallest currency unit").
 *
 * - create:  POST /v1/invoices            → { id, url }
 * - fetch:   GET  /v1/invoices/:id        → status + payments[] (fetch-to-confirm)
 * - refund:  POST /v1/payments/:id/refund { amount }   (partial or full)
 * - webhook: JSON event whose `secret_token` must equal MOYASAR_WEBHOOK_SECRET;
 *            `data` is a payment object carrying `invoice_id`.
 */
import { timingSafeEqual } from "node:crypto";
import * as z from "zod";

import {
  PaymentErrorCode,
  PaymentMethod,
  ProviderPaymentStatus,
  paymentError,
} from "../types";

import type {
  FetchedPayment,
  PaymentProvider,
  ProviderPaymentStatus as Status,
} from "../types";

export const MOYASAR_API_URL = "https://api.moyasar.com/v1";
export const MOYASAR_MINIMUM_HALALAS = 100;
const TIMEOUT_MS = 10_000;

export interface MoyasarConfig {
  secretKey: string;
  webhookSecret: string;
  apiUrl?: string;
  fetch?: typeof fetch;
}

const sourceSchema = z
  .object({
    type: z.string().optional(),
    company: z.string().nullish(),
  })
  .passthrough();

const paymentSchema = z
  .object({
    id: z.string(),
    status: z.string(),
    amount: z.number().int(),
    currency: z.string(),
    refunded: z.number().int().default(0),
    captured: z.number().int().optional(),
    invoice_id: z.string().nullish(),
    source: sourceSchema.nullish(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
  })
  .passthrough();

const invoiceSchema = z
  .object({
    id: z.string(),
    status: z.string(),
    amount: z.number().int(),
    currency: z.string(),
    url: z.string().optional(),
    payments: z.array(paymentSchema).nullish(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
  })
  .passthrough();

const webhookSchema = z
  .object({
    id: z.string(),
    type: z.string(),
    secret_token: z.string().optional(),
    live: z.boolean().optional(),
    data: z
      .object({ id: z.string().optional(), invoice_id: z.string().nullish() })
      .passthrough()
      .optional(),
  })
  .passthrough();

const PAID_PAYMENT_STATUSES = new Set(["paid", "captured", "refunded"]);

const invoiceStatus = (status: string): Status => {
  switch (status) {
    case "paid":
    case "refunded":
      return ProviderPaymentStatus.PAID;
    case "expired":
      return ProviderPaymentStatus.EXPIRED;
    case "failed":
    case "canceled":
    case "voided":
      return ProviderPaymentStatus.FAILED;
    default:
      /* initiated, on_hold, … — the guest can still pay. */
      return ProviderPaymentStatus.PENDING;
  }
};

export const moyasarMethod = (
  source: z.infer<typeof sourceSchema> | null | undefined,
) => {
  if (!source?.type) return null;
  if (source.type === "applepay") return PaymentMethod.APPLE_PAY;
  if (source.type === "stcpay") return PaymentMethod.STC_PAY;
  if (source.company === "mada") return PaymentMethod.MADA;
  return PaymentMethod.CARD;
};

const stringRecord = (value: Record<string, unknown> | null | undefined) =>
  Object.fromEntries(
    Object.entries(value ?? {}).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );

/**
 * A 4xx answer means Moyasar processed and refused the request (validation,
 * auth, amount above what is left, rate limit): nothing moved. A timeout, a
 * 5xx, 408 or 409 is ambiguous — the request may have gone through.
 */
const isRejection = (status: number) =>
  status >= 400 && status < 500 && status !== 408 && status !== 409;

const safeEqual = (a: string, b: string) => {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
};

export const createMoyasarProvider = (
  config: MoyasarConfig,
): PaymentProvider => {
  const apiUrl = (config.apiUrl ?? MOYASAR_API_URL).replace(/\/$/, "");
  const doFetch = config.fetch ?? fetch;
  const authorization = `Basic ${Buffer.from(`${config.secretKey}:`).toString("base64")}`;
  const isLiveKey = config.secretKey.startsWith("sk_live_");

  const request = async <T>(
    path: string,
    schema: z.ZodType<T>,
    init: { method?: "GET" | "POST"; body?: unknown } = {},
  ) => {
    let response: Response;
    try {
      response = await doFetch(`${apiUrl}${path}`, {
        method: init.method ?? "GET",
        headers: {
          authorization,
          accept: "application/json",
          ...(init.body ? { "content-type": "application/json" } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw paymentError(PaymentErrorCode.PROVIDER, "Moyasar is unreachable.");
    }

    if (!response.ok) {
      /* Never echo the body: it can contain request details. */
      throw paymentError(
        isRejection(response.status)
          ? PaymentErrorCode.REJECTED
          : PaymentErrorCode.PROVIDER,
        `Moyasar ${init.method ?? "GET"} ${path.split("/")[1]} failed with ${response.status}.`,
      );
    }

    const parsed = schema.safeParse(await response.json());
    if (!parsed.success) {
      throw paymentError(
        PaymentErrorCode.PROVIDER,
        "Unexpected Moyasar response.",
      );
    }

    return parsed.data;
  };

  const fetchPayment = async (providerRef: string): Promise<FetchedPayment> => {
    const invoice = await request(
      `/invoices/${encodeURIComponent(providerRef)}`,
      invoiceSchema,
    );
    const charge =
      invoice.payments?.find((payment) =>
        PAID_PAYMENT_STATUSES.has(payment.status),
      ) ?? null;

    return {
      providerRef: invoice.id,
      status: invoiceStatus(invoice.status),
      amountHalalas: invoice.amount,
      currency: invoice.currency,
      /* `captured` is the settled amount of the underlying payment (falls back to amount when paid). */
      capturedHalalas: charge ? (charge.captured ?? charge.amount) : 0,
      chargeCurrency: charge?.currency ?? null,
      refundedHalalas: charge?.refunded ?? 0,
      chargeRef: charge?.id ?? null,
      method: moyasarMethod(charge?.source),
      metadata: stringRecord(invoice.metadata),
    };
  };

  return {
    name: "moyasar",
    isFake: false,
    /* Moyasar rejects invoices below 100 halalas (docs: amount >= 100). */
    minimumAmountHalalas: MOYASAR_MINIMUM_HALALAS,

    createPayment: async (input) => {
      const invoice = await request("/invoices", invoiceSchema, {
        method: "POST",
        body: {
          amount: input.amountHalalas,
          currency: input.currency,
          description: input.description,
          callback_url: input.notifyUrl,
          success_url: input.returnUrl,
          back_url: input.backUrl,
          expired_at: input.expiresAt.toISOString(),
          metadata: { ...input.metadata, reference: input.reference },
        },
      });

      if (!invoice.url || invoice.amount !== input.amountHalalas) {
        throw paymentError(
          PaymentErrorCode.PROVIDER,
          "Invalid Moyasar invoice.",
        );
      }

      const url = new URL(invoice.url);
      url.searchParams.set("lang", input.locale === "ar" ? "ar" : "en");

      return { providerRef: invoice.id, redirectUrl: url.toString() };
    },

    fetchPayment,

    fetchCharge: async (chargeRef) => {
      const payment = await request(
        `/payments/${encodeURIComponent(chargeRef)}`,
        paymentSchema,
      );
      return {
        chargeRef: payment.id,
        amountHalalas: payment.captured ?? payment.amount,
        currency: payment.currency,
        refundedHalalas: payment.refunded,
      };
    },

    /* Raw POST: Moyasar refunds are not idempotent, so the caller records the attempt first. */
    refund: async ({ chargeRef, amountHalalas }) => {
      const after = await request(
        `/payments/${encodeURIComponent(chargeRef)}/refund`,
        paymentSchema,
        { method: "POST", body: { amount: amountHalalas } },
      );
      return { refundedTotalHalalas: after.refunded };
    },

    verifyWebhook: async ({ rawBody }) => {
      if (!config.webhookSecret) return null;

      let json: unknown;
      try {
        json = JSON.parse(rawBody);
      } catch {
        return null;
      }

      const parsed = webhookSchema.safeParse(json);
      if (!parsed.success || !parsed.data.secret_token) return null;
      if (!safeEqual(parsed.data.secret_token, config.webhookSecret)) {
        return null;
      }
      /* A test-mode event must never touch a live account and vice versa. */
      if (parsed.data.live !== undefined && parsed.data.live !== isLiveKey) {
        return null;
      }

      return {
        eventId: parsed.data.id,
        type: parsed.data.type,
        providerRef: parsed.data.data?.invoice_id ?? null,
      };
    },
  };
};
