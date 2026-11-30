"use client";

import { useEffect } from "react";

import { Provider, track } from "@workspace/analytics-web";
import { initialize as initializeMonitoring } from "@workspace/monitoring-web";

import { connectAnalytics } from "~/lib/analytics/events";

/**
 * Analytics and browser error monitoring. Loaded on demand (see `telemetry.tsx`),
 * so guests who never opt in never download the SDKs. No user is identified to
 * either SDK (#48): no id, email or name, hashed or not.
 */
export default function TelemetryRuntime({
  enabled,
}: {
  readonly enabled: boolean;
}) {
  /* Opt-in during the visit: start browser error capture now, as a reload would. */
  useEffect(() => {
    if (enabled) initializeMonitoring();
  }, [enabled]);

  /* After the Provider's own effect (a child) has asked the SDK to opt in;
     the provider captures only once the SDK is ready and opted in. */
  useEffect(() => (enabled ? connectAnalytics(track) : undefined), [enabled]);

  return <Provider enabled={enabled}>{null}</Provider>;
}
