/**
 * Payment provider contract. Every implementation must:
 * - keep card data off our servers (hosted / tokenised page only),
 * - take and return integer minor units (halalas),
 * - be the ONLY source of truth for "paid": callers confirm by `fetchPayment`,
 *   never from a redirect, a client request or a webhook body.
 */

export const ProviderPaymentStatus = {
  /** Created, not paid yet (guest may still retry on the hosted page). */
  PENDING: "PENDING",
  PAID: "PAID",
  /** Terminal: will never be paid. */
  FAILED: "FAILED",
  EXPIRED: "EXPIRED",
} as const;
export type ProviderPaymentStatus =
  (typeof ProviderPaymentStatus)[keyof typeof ProviderPaymentStatus];

/** Display-safe method labels. */
export const PaymentMethod = {
  MADA: "mada",
  CARD: "card",
  APPLE_PAY: "applepay",
  STC_PAY: "stcpay",
  SIMULATED: "simulated",
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

export interface CreatePaymentInput {
  amountHalalas: number;
  currency: string;
  /** Shown on the hosted page. */
  description: string;
  /** Our charge id — also sent as metadata so events can be traced back. */
  reference: string;
  /** Server-to-server notification URL (webhook). */
  notifyUrl: string;
  /** Where the guest lands after paying (we still fetch-to-confirm there). */
  returnUrl: string;
  /** Where the guest lands if they go back. */
  backUrl: string;
  /** The hosted page refuses payment after this instant. */
  expiresAt: Date;
  locale: string;
  metadata?: Record<string, string>;
}

export interface CreatedPayment {
  providerRef: string;
  /** Hosted payment page. */
  redirectUrl: string;
}

export interface FetchedPayment {
  providerRef: string;
  status: ProviderPaymentStatus;
  amountHalalas: number;
  currency: string;
  refundedHalalas: number;
  /** Provider id of the captured charge (refunds target it). Null until paid. */
  chargeRef: string | null;
  method: string | null;
  metadata: Record<string, string>;
}

export interface RefundInput {
  /** The charge (not the hosted session) to refund. */
  chargeRef: string;
  amountHalalas: number;
  /** What OUR ledger says was already refunded on this charge before this call. */
  alreadyRefundedHalalas: number;
}

export interface RefundResult {
  /** Provider total refunded on the charge after this call. */
  refundedTotalHalalas: number;
  /** True when the provider already had this refund (safe retry after a crash). */
  replayed: boolean;
}

export interface WebhookInput {
  rawBody: string;
  headers: Headers;
}

/** Authenticated hint only: callers must still `fetchPayment(providerRef)`. */
export interface WebhookEvent {
  eventId: string;
  type: string;
  providerRef: string | null;
}

export interface PaymentProvider {
  /** Stored on `payment.provider` / ledger rows. */
  name: string;
  isFake: boolean;
  createPayment: (input: CreatePaymentInput) => Promise<CreatedPayment>;
  fetchPayment: (providerRef: string) => Promise<FetchedPayment>;
  refund: (input: RefundInput) => Promise<RefundResult>;
  /** Returns null when the request is not authentic. Never throws on bad input. */
  verifyWebhook: (input: WebhookInput) => Promise<WebhookEvent | null>;
}

export const PaymentErrorCode = {
  CONFIG: "payments.config",
  PROVIDER: "payments.provider",
  REFUND_DRIFT: "payments.refund_drift",
} as const;
export type PaymentErrorCode =
  (typeof PaymentErrorCode)[keyof typeof PaymentErrorCode];

export interface PaymentError extends Error {
  paymentCode: PaymentErrorCode;
}

export const paymentError = (
  paymentCode: PaymentErrorCode,
  message: string,
): PaymentError => Object.assign(new Error(message), { paymentCode });

export const isPaymentError = (error: unknown): error is PaymentError =>
  error instanceof Error && "paymentCode" in error;
