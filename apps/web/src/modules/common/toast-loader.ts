import { toast } from "@workspace/ui-web/toast-manager";

import type { ToastEvent } from "@workspace/ui-web/toast-manager";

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
 * Loads the toast viewport once, on demand. If the chunk fails to load (offline, a deploy
 * replaced it), the queued toasts go to `onFailed` as plain text instead of staying stuck,
 * and the next toast tries the load again.
 */
export const createViewportLoader = <T>({
  load,
  onLoaded,
  onFailed,
}: {
  readonly load: () => Promise<T>;
  readonly onLoaded: (viewport: T) => void;
  readonly onFailed: (texts: string[]) => void;
}) => {
  let state: "idle" | "loading" | "ready" = "idle";

  const attempt = async () => {
    let viewport: T;
    try {
      viewport = await load();
    } catch {
      state = "idle";
      onFailed(toastTexts(toast.takePending()));
      return;
    }
    state = "ready";
    onLoaded(viewport);
  };

  return () => {
    if (state !== "idle") return;
    state = "loading";
    void attempt();
  };
};
