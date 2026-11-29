"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

import { useAnalyticsConsent } from "~/modules/pages/consent/use-consent";

const TelemetryRuntime = dynamic(() => import("./telemetry-runtime"), {
  ssr: false,
});

/**
 * Off until the visitor opts in on the cookie notice (essential cookies only by
 * default). The SDKs load after the first opt-in and stay mounted for the rest of
 * the visit, so withdrawing consent still reaches them and stops capture.
 */
export const TelemetryProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const enabled = useAnalyticsConsent();
  const [hasOptedIn, setHasOptedIn] = useState(false);

  if (enabled && !hasOptedIn) setHasOptedIn(true);

  return (
    <>
      {children}
      {hasOptedIn ? <TelemetryRuntime enabled={enabled} /> : null}
    </>
  );
};
