/*
 * Cookie consent for Vybe. Essential cookies only by default; analytics may run
 * only after the visitor opts in. Client-safe (no server imports): analytics
 * wiring reads `hasAnalyticsConsent()` or the `useAnalyticsConsent()` hook.
 * On the server use `hasAnalyticsConsentOnServer()` from `./consent.server`.
 */
export const CONSENT_COOKIE = "vybe_consent";
/** Six months, then the question is asked again. */
export const CONSENT_MAX_AGE_SECONDS = 60 * 60 * 24 * 180;
export const CONSENT_EVENT = "vybe:consent";

export const ConsentChoice = {
  ESSENTIAL: "essential",
  ANALYTICS: "analytics",
} as const;
export type ConsentChoice = (typeof ConsentChoice)[keyof typeof ConsentChoice];

const CHOICES: readonly string[] = Object.values(ConsentChoice);

/** The stored choice in a `Cookie` header / `document.cookie` string, or `null` if none was made. */
export const parseConsent = (cookies: string): ConsentChoice | null => {
  const prefix = `${CONSENT_COOKIE}=`;
  const value = cookies
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);

  return value && CHOICES.includes(value) ? (value as ConsentChoice) : null;
};

export const getConsent = () =>
  typeof document === "undefined" ? null : parseConsent(document.cookie);

/** True only after an explicit opt-in. No choice yet means no analytics. */
export const hasAnalyticsConsent = () =>
  getConsent() === ConsentChoice.ANALYTICS;

export const setConsent = (choice: ConsentChoice) => {
  const secure = globalThis.location.protocol === "https:" ? "; Secure" : "";
  // eslint-disable-next-line unicorn/no-document-cookie -- one first-party preference cookie; the Cookie Store API is not in every supported browser.
  document.cookie = `${CONSENT_COOKIE}=${choice}; Path=/; Max-Age=${CONSENT_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
  globalThis.dispatchEvent(new Event(CONSENT_EVENT));
};

export const subscribeToConsent = (onChange: () => void) => {
  globalThis.addEventListener(CONSENT_EVENT, onChange);

  return () => globalThis.removeEventListener(CONSENT_EVENT, onChange);
};

/** Forgets the choice, so the notice asks again. Analytics stay off until a new opt-in. */
export const clearConsent = () => {
  // eslint-disable-next-line unicorn/no-document-cookie -- see setConsent.
  document.cookie = `${CONSENT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  globalThis.dispatchEvent(new Event(CONSENT_EVENT));
};
