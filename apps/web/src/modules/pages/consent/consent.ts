/*
 * Cookie consent for Vybe. Essential cookies only by default; analytics may run
 * only after the visitor opts in. Client-safe (no server imports): analytics
 * wiring reads `hasAnalyticsConsent()` or the `useAnalyticsConsent()` hook.
 * On the server use `hasAnalyticsConsentOnServer()` from `./consent.server`.
 */
import {
  CONSENT_COOKIE,
  CONSENT_MAX_AGE_SECONDS,
  ConsentChoice,
  parseConsent,
} from "./consent-cookie";

export {
  CONSENT_COOKIE,
  CONSENT_MAX_AGE_SECONDS,
  ConsentChoice,
  parseConsent,
} from "./consent-cookie";

export const CONSENT_EVENT = "vybe:consent";
/** Same-origin channel: a choice made in one tab reaches every other open tab. */
export const CONSENT_CHANNEL = "vybe:consent";

export const getConsent = () =>
  typeof document === "undefined" ? null : parseConsent(document.cookie);

/** True only after an explicit opt-in. No choice yet means no analytics. */
export const hasAnalyticsConsent = () =>
  getConsent() === ConsentChoice.ANALYTICS;

/** Tells this tab (event) and every other tab (channel) that the cookie changed. */
const announce = () => {
  globalThis.dispatchEvent(new Event(CONSENT_EVENT));
  if (typeof BroadcastChannel === "undefined") return;

  const channel = new BroadcastChannel(CONSENT_CHANNEL);
  // eslint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is same-origin by design and takes no target origin.
  channel.postMessage(CONSENT_EVENT);
  channel.close();
};

export const setConsent = (choice: ConsentChoice) => {
  const secure = globalThis.location.protocol === "https:" ? "; Secure" : "";
  // eslint-disable-next-line unicorn/no-document-cookie -- one first-party preference cookie; the Cookie Store API is not in every supported browser.
  document.cookie = `${CONSENT_COOKIE}=${choice}; Path=/; Max-Age=${CONSENT_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
  announce();
};

/**
 * Fires when the choice changes in this tab or in any other tab, so a withdrawal
 * stops capture everywhere at once, without a reload.
 */
export const subscribeToConsent = (onChange: () => void) => {
  globalThis.addEventListener(CONSENT_EVENT, onChange);
  const channel =
    typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel(CONSENT_CHANNEL);
  channel?.addEventListener("message", onChange);

  return () => {
    globalThis.removeEventListener(CONSENT_EVENT, onChange);
    channel?.close();
  };
};

/** Forgets the choice, so the notice asks again. Analytics stay off until a new opt-in. */
export const clearConsent = () => {
  // eslint-disable-next-line unicorn/no-document-cookie -- see setConsent.
  document.cookie = `${CONSENT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  announce();
};
