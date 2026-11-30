import type { ToastEvent } from "@workspace/ui-web/toast-manager";
import type { ComponentType } from "react";

/** The readable text of queued toasts (title, then description), for the plain fallback. */
export const toastTexts = (events: readonly ToastEvent[]) =>
  events
    .filter((event) => event.action === "add")
    .map((event) => {
      const options = event.options as {
        title?: unknown;
        description?: unknown;
      };
      return [options.title, options.description]
        .filter((part): part is string => typeof part === "string" && !!part)
        .join(" ");
    })
    .filter(Boolean);

/**
 * A `React.lazy` loader that shares one request while it runs and forgets a failed one, so a
 * later attempt (a fresh `lazy()` after the next toast) really fetches the chunk again.
 */
export const createRetryingLoader = (
  importer: () => Promise<ComponentType>,
) => {
  let inFlight: Promise<{ default: ComponentType }> | null = null;

  return () => {
    inFlight ??= importer().then(
      (component) => ({ default: component }),
      (error: unknown) => {
        inFlight = null;
        throw error;
      },
    );
    return inFlight;
  };
};

export const loadViewport = createRetryingLoader(() =>
  import("@workspace/ui-web/toast").then((mod) => mod.Toaster as ComponentType),
);

const failureListeners = new Set<() => void>();

/** Subscribes to "the toast viewport chunk failed to load" (see `toast.tsx`). */
export const onViewportFailure = (listener: () => void) => {
  failureListeners.add(listener);
  return () => {
    failureListeners.delete(listener);
  };
};

export const reportViewportFailure = () => {
  failureListeners.forEach((listener) => listener());
};
