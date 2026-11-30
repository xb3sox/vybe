/*
 * The core funnel as ONE typed event map (#48). Rules:
 *  - nothing is sent before the visitor opts in on the cookie notice;
 *  - no PII: no emails, names, free text or raw ids; only coarse, typed fields;
 *  - events go through the telemetry runtime, which is loaded only after
 *    opt-in, so guests who never opt in never download the analytics SDK;
 *  - no user is ever identified: the SDK's anonymous id is all there is.
 */
/* Relative (not `~/`) so the unit test resolves it without the Next.js alias. */
import { hasAnalyticsConsent } from "../../modules/pages/consent/consent";

type PaymentKind = "booking" | "amend";

export interface AnalyticsEvents {
  search: {
    hasQuery: boolean;
    hasDate: boolean;
    /** A canonical city key only (see `getSearchEventProps`). */
    city?: string;
    category?: string;
    results: number;
  };
  listing_view: { city: string; category: string };
  checkout_start: { guests: number; totalHalalas: number; currency: string };
  payment_succeeded: { kind: PaymentKind };
  payment_failed: { kind: PaymentKind };
  booking_cancelled: { hasRefund: boolean };
  host_listing_submitted: { isResubmission: boolean };
  become_host: { city: string };
  sign_up: { method: "email" };
}
export type AnalyticsEventName = keyof AnalyticsEvents;

/** What may leave the browser per event: anything else is dropped, even if a caller casts. */
const EVENT_PROPS: {
  readonly [
    Name in AnalyticsEventName
  ]: readonly (keyof AnalyticsEvents[Name])[];
} = {
  search: ["hasQuery", "hasDate", "city", "category", "results"],
  listing_view: ["city", "category"],
  checkout_start: ["guests", "totalHalalas", "currency"],
  payment_succeeded: ["kind"],
  payment_failed: ["kind"],
  booking_cancelled: ["hasRefund"],
  host_listing_submitted: ["isResubmission"],
  become_host: ["city"],
  sign_up: ["method"],
};

type PropValue = string | number | boolean;

const isPropValue = (value: unknown): value is PropValue =>
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean";

type Sink = (name: string, data: Record<string, PropValue>) => void;

/** Events seen before the runtime was ready (cold load right after opt-in). */
const MAX_QUEUED = 20;
const queue: [string, Record<string, PropValue>][] = [];
let sink: Sink | null = null;

/* Consent is read again at the last moment: a withdrawal in flight wins. */
const deliver = (name: string, data: Record<string, PropValue>) => {
  if (sink && hasAnalyticsConsent()) sink(name, data);
};

/** Sends one funnel event, or does nothing without analytics consent. */
export const trackEvent = <Name extends AnalyticsEventName>(
  name: Name,
  props: AnalyticsEvents[Name],
): void => {
  if (!hasAnalyticsConsent()) return;

  const source = props as Record<string, unknown>;
  const data: Record<string, PropValue> = {};
  for (const key of EVENT_PROPS[name] as readonly string[]) {
    const value = source[key];
    if (isPropValue(value)) data[key] = value;
  }

  if (sink) {
    deliver(name, data);
    return;
  }
  queue.push([name, data]);
  if (queue.length > MAX_QUEUED) queue.shift();
};

/**
 * Called by the telemetry runtime (loaded only after opt-in) once its SDK is
 * set up: queued events are sent through it, then every new one. The returned
 * function disconnects it (consent withdrawn) and drops anything still queued.
 */
export const connectAnalytics = (next: Sink) => {
  sink = next;
  for (const [name, data] of queue.splice(0)) deliver(name, data);

  return () => {
    if (sink === next) sink = null;
    queue.length = 0;
  };
};
