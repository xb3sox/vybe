/*
 * The core funnel as ONE typed event map (#48). Rules:
 *  - nothing is sent before the visitor opts in on the cookie notice;
 *  - no PII: no emails, names, free text or raw ids; only coarse, typed fields;
 *  - the analytics SDK is imported on demand, so guests who never opt in never
 *    download it (it is not in the first-load bundle).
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

/** Sends one funnel event, or does nothing without analytics consent. */
export const trackEvent = async <Name extends AnalyticsEventName>(
  name: Name,
  props: AnalyticsEvents[Name],
): Promise<void> => {
  if (!hasAnalyticsConsent()) return;

  const source = props as Record<string, unknown>;
  const data: Record<string, PropValue> = {};
  for (const key of EVENT_PROPS[name] as readonly string[]) {
    const value = source[key];
    if (isPropValue(value)) data[key] = value;
  }

  try {
    const { track } = await import("@workspace/analytics-web");
    track(name, data);
  } catch {
    /* Analytics must never break a page. */
  }
};

/** A stable, one-way stand-in for a user id: analytics never sees the real one. */
export const pseudonymousId = async (userId: string) => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`vybe-analytics:${userId}`),
  );
  return [...new Uint8Array(digest)]
    .slice(0, 16)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};
