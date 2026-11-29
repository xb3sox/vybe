import { initialize } from "@workspace/monitoring-web";

import { hasAnalyticsConsent } from "./src/modules/pages/consent/consent";

/*
 * Browser error monitoring runs on the analytics SDK, which stores an identifier
 * in the browser. So it starts only for visitors who opted in on the cookie
 * notice; everyone else gets essential cookies only. Server-side monitoring
 * (instrumentation.ts) is not affected.
 */
if (hasAnalyticsConsent()) {
  initialize();
}

export { onRouterTransitionStart } from "@workspace/monitoring-web";
