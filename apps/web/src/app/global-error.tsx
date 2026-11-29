/* eslint-disable i18next/no-literal-string */
"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    /* Loaded on demand: the error pages must not pull the SDK into every first load. */
    void import("@workspace/monitoring-web").then((mod) =>
      mod.captureException(error),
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
