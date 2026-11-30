"use client";

import { useEffect } from "react";

import { identify, Provider, reset } from "@workspace/analytics-web";
import {
  identify as identifyMonitoring,
  initialize as initializeMonitoring,
} from "@workspace/monitoring-web";

import { pseudonymousId } from "~/lib/analytics/events";
import { authClient } from "~/lib/auth/client";

/**
 * Analytics and browser error monitoring. Loaded on demand (see `telemetry.tsx`),
 * so guests who never opt in never download the SDKs or ask for the session twice.
 */
export default function TelemetryRuntime({
  enabled,
}: {
  readonly enabled: boolean;
}) {
  const session = authClient.useSession();

  /* Opt-in during the visit: start browser error capture now, as a reload would. */
  useEffect(() => {
    if (enabled) initializeMonitoring();
  }, [enabled]);

  useEffect(() => {
    /* Without consent the SDKs are never started, so there is nothing to identify or reset. */
    if (session.isPending || !enabled) return;

    const user = session.data?.user;
    if (!user) {
      identifyMonitoring(null);
      reset();
      return;
    }

    /* No PII: a one-way pseudonym instead of the id, and no email or name (#48). */
    let isCurrent = true;
    const identifyPseudonymously = async () => {
      const id = await pseudonymousId(user.id);
      if (!isCurrent) return;
      identifyMonitoring({ id });
      identify(id, {});
    };
    void identifyPseudonymously();
    return () => {
      isCurrent = false;
    };
  }, [session, enabled]);

  return <Provider enabled={enabled}>{null}</Provider>;
}
