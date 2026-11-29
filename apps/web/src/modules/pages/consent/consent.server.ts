import { cookies } from "next/headers";

import { CONSENT_COOKIE, ConsentChoice, parseConsent } from "./consent";

/** Server-side twin of `hasAnalyticsConsent()`: true only after an explicit opt-in. */
export const hasAnalyticsConsentOnServer = async () =>
  (await cookies()).get(CONSENT_COOKIE)?.value === ConsentChoice.ANALYTICS;

/** The visitor's stored choice from the request cookie, `null` when none was made. */
export const getConsentOnServer = async () =>
  parseConsent(
    `${CONSENT_COOKIE}=${(await cookies()).get(CONSENT_COOKIE)?.value ?? ""}`,
  );
