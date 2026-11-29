/**
 * Local fake provider — used automatically when MOYASAR_SECRET_KEY is absent
 * outside production (see `createPaymentProvider`). It behaves like a hosted
 * page: the guest is sent to a simulator URL, "pays" there, and the app then
 * confirms by `fetchPayment`, exactly like the real flow.
 *
 * State lives in process memory (shared via globalThis so hot reloads and
 * route bundles see one store). Webhooks are HMAC-SHA256 signed with a
 * per-process secret, so a forged or unsigned event is rejected.
 */
import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

import {
  PaymentErrorCode,
  PaymentMethod,
  ProviderPaymentStatus,
  paymentError,
} from "../types";

import type { FetchedPayment, PaymentProvider, WebhookInput } from "../types";

export const FAKE_SIGNATURE_HEADER = "x-vybe-fake-signature";

interface FakePayment {
  providerRef: string;
  chargeRef: string;
  amountHalalas: number;
  currency: string;
  status: (typeof ProviderPaymentStatus)[keyof typeof ProviderPaymentStatus];
  refundedHalalas: number;
  method: string | null;
  metadata: Record<string, string>;
  expiresAt: Date;
  failRefunds: number;
}

interface FakeStore {
  secret: string;
  payments: Map<string, FakePayment>;
}

const STORE_KEY = Symbol.for("vybe.payments.fake");

const store = (): FakeStore => {
  const holder = globalThis as unknown as Record<symbol, FakeStore | undefined>;
  holder[STORE_KEY] ??= {
    secret: randomBytes(32).toString("hex"),
    payments: new Map(),
  };
  return holder[STORE_KEY];
};

const sign = (body: string) =>
  createHmac("sha256", store().secret).update(body).digest("hex");

const get = (providerRef: string) => {
  const payment = store().payments.get(providerRef);
  if (!payment) {
    throw paymentError(PaymentErrorCode.PROVIDER, "Unknown fake payment.");
  }
  if (
    payment.status === ProviderPaymentStatus.PENDING &&
    payment.expiresAt.getTime() <= Date.now()
  ) {
    payment.status = ProviderPaymentStatus.EXPIRED;
  }
  return payment;
};

const snapshot = (payment: FakePayment): FetchedPayment => ({
  providerRef: payment.providerRef,
  status: payment.status,
  amountHalalas: payment.amountHalalas,
  currency: payment.currency,
  refundedHalalas: payment.refundedHalalas,
  chargeRef:
    payment.status === ProviderPaymentStatus.PAID ? payment.chargeRef : null,
  method: payment.method,
  metadata: payment.metadata,
});

export interface FakeProviderConfig {
  /** Builds the simulator page URL for a fake payment reference. */
  simulatorUrl: (providerRef: string, locale: string) => string;
}

export const createFakeProvider = (
  config: FakeProviderConfig,
): PaymentProvider => ({
  name: "fake",
  isFake: true,

  createPayment: (input) => {
    const providerRef = `fake_${randomUUID()}`;
    store().payments.set(providerRef, {
      providerRef,
      chargeRef: `fake_charge_${randomUUID()}`,
      amountHalalas: input.amountHalalas,
      currency: input.currency,
      status: ProviderPaymentStatus.PENDING,
      refundedHalalas: 0,
      method: null,
      metadata: { ...input.metadata, reference: input.reference },
      expiresAt: input.expiresAt,
      failRefunds: 0,
    });

    return Promise.resolve({
      providerRef,
      redirectUrl: config.simulatorUrl(providerRef, input.locale),
    });
  },

  fetchPayment: (providerRef) => Promise.resolve(snapshot(get(providerRef))),

  refund: ({ chargeRef, amountHalalas, alreadyRefundedHalalas }) => {
    const payment = [...store().payments.values()].find(
      (entry) => entry.chargeRef === chargeRef,
    );
    if (payment?.status !== ProviderPaymentStatus.PAID) {
      return Promise.reject(
        paymentError(PaymentErrorCode.PROVIDER, "Charge is not refundable."),
      );
    }
    if (payment.refundedHalalas >= alreadyRefundedHalalas + amountHalalas) {
      return Promise.resolve({
        refundedTotalHalalas: payment.refundedHalalas,
        replayed: true,
      });
    }
    if (payment.refundedHalalas !== alreadyRefundedHalalas) {
      return Promise.reject(
        paymentError(PaymentErrorCode.REFUND_DRIFT, "Refund drift."),
      );
    }
    if (payment.failRefunds > 0) {
      payment.failRefunds -= 1;
      return Promise.reject(
        paymentError(PaymentErrorCode.PROVIDER, "Simulated refund failure."),
      );
    }
    if (payment.refundedHalalas + amountHalalas > payment.amountHalalas) {
      return Promise.reject(
        paymentError(PaymentErrorCode.PROVIDER, "Refund exceeds the charge."),
      );
    }

    payment.refundedHalalas += amountHalalas;
    return Promise.resolve({
      refundedTotalHalalas: payment.refundedHalalas,
      replayed: false,
    });
  },

  verifyWebhook: ({ rawBody, headers }) => {
    const signature = headers.get(FAKE_SIGNATURE_HEADER) ?? "";
    const expected = sign(rawBody);
    const valid =
      signature.length === expected.length &&
      timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
    if (!valid) return Promise.resolve(null);

    try {
      const body = JSON.parse(rawBody) as {
        id?: unknown;
        type?: unknown;
        providerRef?: unknown;
      };
      if (typeof body.providerRef !== "string") return Promise.resolve(null);

      return Promise.resolve({
        eventId: typeof body.id === "string" ? body.id : randomUUID(),
        type: typeof body.type === "string" ? body.type : "payment_paid",
        providerRef: body.providerRef,
      });
    } catch {
      return Promise.resolve(null);
    }
  },
});

/* ---- Simulator + test controls (fake provider only) ---- */

export const fakePaymentControls = {
  /** The simulator page "pays" (or declines) a fake hosted payment. */
  settle: (
    providerRef: string,
    outcome: "paid" | "failed",
    method: string = PaymentMethod.SIMULATED,
  ) => {
    const payment = get(providerRef);
    if (payment.status !== ProviderPaymentStatus.PENDING)
      return snapshot(payment);
    payment.status =
      outcome === "paid"
        ? ProviderPaymentStatus.PAID
        : ProviderPaymentStatus.FAILED;
    payment.method = outcome === "paid" ? method : null;
    return snapshot(payment);
  },
  /** Signed webhook body + headers, as the provider would deliver it. */
  webhook: (providerRef: string, type = "payment_paid"): WebhookInput => {
    const rawBody = JSON.stringify({ id: randomUUID(), type, providerRef });
    return {
      rawBody,
      headers: new Headers({
        "content-type": "application/json",
        [FAKE_SIGNATURE_HEADER]: sign(rawBody),
      }),
    };
  },
  /** Test only: pretend the provider reports a different amount. */
  tamperAmount: (providerRef: string, amountHalalas: number) => {
    get(providerRef).amountHalalas = amountHalalas;
  },
  /** Test only: make the next `count` refunds on this payment fail. */
  failRefunds: (providerRef: string, count: number) => {
    get(providerRef).failRefunds = count;
  },
  peek: (providerRef: string) => snapshot(get(providerRef)),
};
