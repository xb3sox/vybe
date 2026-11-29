/* eslint-disable i18next/no-literal-string */
"use client";

import { useEffect } from "react";

import { hasAnalyticsConsent } from "../modules/pages/consent/consent";

export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    /* Only for visitors who opted in, and the SDK is loaded on demand. */
    if (!hasAnalyticsConsent()) return;
    void import("@workspace/monitoring-web").then((mod) =>
      hasAnalyticsConsent() ? mod.captureException(error) : undefined,
    );
  }, [error]);

  return (
    <html lang="en">
      <body>
        <h2>Something went wrong!</h2>
        <p>{error.message}</p>
        {(error.digest ?? error.stack) && (
          <details>
            <summary>More details</summary>
            {error.digest && <p>{error.digest}</p>}
            {error.stack && <pre>{error.stack}</pre>}
          </details>
        )}
        <button onClick={() => retry()}>Try again</button>
      </body>
    </html>
  );
}
