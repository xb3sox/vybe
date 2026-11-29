/*
 * The consent cookie itself: names and parsing only, with no browser APIs, so the
 * server and the edge runtime can read a visitor's choice from a request.
 */
export const CONSENT_COOKIE = "vybe_consent";
/** Six months, then the question is asked again. */
export const CONSENT_MAX_AGE_SECONDS = 60 * 60 * 24 * 180;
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
