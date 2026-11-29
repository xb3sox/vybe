import { cookies } from "next/headers";

import { CONSENT_COOKIE, ConsentChoice } from "./consent";

/** Server-side twin of `hasAnalyticsConsent()`: true only after an explicit opt-in. */
export const hasAnalyticsConsentOnServer = async () =>
  (await cookies()).get(CONSENT_COOKIE)?.value === ConsentChoice.ANALYTICS;
