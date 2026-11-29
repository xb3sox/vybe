"use client";

import { useEffect } from "react";

import { identify, Provider, reset } from "@workspace/analytics-web";
import { initialize as initializeMonitoring } from "@workspace/monitoring-web";

import { authClient } from "~/lib/auth/client";
import { useAnalyticsConsent } from "~/modules/pages/consent/use-consent";

export const AnalyticsProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const session = authClient.useSession();
  /* Off until the visitor opts in on the cookie notice (essential cookies only by default). */
  const enabled = useAnalyticsConsent();

  /* Opt-in during the visit: start browser error capture now, as a reload would. */
  useEffect(() => {
    if (enabled) initializeMonitoring();
  }, [enabled]);

  useEffect(() => {
    if (session.isPending) {
      return;
    }

    /* Without consent the SDK is never started, so there is nothing to reset. */
    if (!enabled) {
      return;
    }

    if (session.data?.user) {
      const { id, email, name } = session.data.user;
      identify(id, { email, name });
    } else {
      reset();
    }
  }, [session, enabled]);

  return <Provider enabled={enabled}>{children}</Provider>;
};
