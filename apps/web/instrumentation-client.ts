import { hasAnalyticsConsent } from "./src/modules/pages/consent/consent";

import type { onRouterTransitionStart as OnRouterTransitionStart } from "@workspace/monitoring-web";

/*
 * Browser error monitoring runs on the analytics SDK, which stores an identifier
 * in the browser. So it starts only for visitors who opted in on the cookie
 * notice; everyone else gets essential cookies only (and never downloads the SDK).
 * Server-side monitoring (instrumentation.ts) is not affected.
 */
const monitoring = hasAnalyticsConsent()
  ? import("@workspace/monitoring-web").then((mod) => {
      mod.initialize();
      return mod;
    })
  : null;

export const onRouterTransitionStart: typeof OnRouterTransitionStart = (
  ...args
) => {
  void monitoring?.then((mod) => mod.onRouterTransitionStart(...args));
};
