"use client";

import { useEffect, useState } from "react";

import { toast } from "@workspace/ui-web/toast-manager";

import { createViewportLoader } from "./toast-loader";

import type { ComponentType } from "react";

const FALLBACK_MS = 6000;

/**
 * Mounts the toast viewport (base-ui toast, swipe and focus handling) on the first toast;
 * toasts raised meanwhile are replayed. If that chunk cannot load, the messages are still
 * announced in a plain status line, and the next toast retries the load.
 */
export const Toaster = () => {
  const [Viewport, setViewport] = useState<ComponentType | null>(null);
  const [fallback, setFallback] = useState<string[]>([]);

  useEffect(() => {
    const requestViewport = createViewportLoader({
      load: () => import("@workspace/ui-web/toast").then((mod) => mod.Toaster),
      onLoaded: (component) => setViewport(() => component),
      onFailed: setFallback,
    });

    return toast.onDemand(requestViewport);
  }, []);

  useEffect(() => {
    if (fallback.length === 0) return;
    const timer = setTimeout(() => setFallback([]), FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [fallback]);

  return (
    <>
      {Viewport ? <Viewport /> : null}
      {fallback.length > 0 ? (
        <div
          role="status"
          className="bg-popover text-popover-foreground fixed inset-x-4 bottom-4 z-100 mx-auto flex max-w-sm flex-col gap-1 rounded-2xl border p-4 text-sm shadow-lg"
        >
          {fallback.map((text, index) => (
            <p key={index}>{text}</p>
          ))}
        </div>
      ) : null}
    </>
  );
};

export { toast };
