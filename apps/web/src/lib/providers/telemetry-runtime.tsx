"use client";

import { useEffect } from "react";

import { identify, Provider, reset } from "@workspace/analytics-web";
import {
  identify as identifyMonitoring,
  initialize as initializeMonitoring,
} from "@workspace/monitoring-web";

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
    identifyMonitoring(user ?? null);

    if (user) {
      identify(user.id, { email: user.email, name: user.name });
    } else {
      reset();
    }
  }, [session, enabled]);

  return <Provider enabled={enabled}>{null}</Provider>;
}
