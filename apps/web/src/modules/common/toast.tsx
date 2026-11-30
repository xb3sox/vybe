"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { toast } from "@workspace/ui-web/toast-manager";

import {
  loadViewport,
  onViewportFailure,
  reportViewportFailure,
  toastTexts,
} from "./toast-loader";

import type { ComponentType } from "react";

const FALLBACK_MS = 6000;

/**
 * Stands in for the viewport when its chunk failed to load: reports the failure (the queued
 * toasts go to the plain fallback) and loads the chunk again on the next toast.
 */
const RecoveringViewport = () => {
  const [Loaded, setLoaded] = useState<ComponentType | null>(null);

  useEffect(() => {
    const retry = async () => {
      try {
        const { default: Viewport } = await loadViewport();
        setLoaded(() => Viewport);
      } catch {
        reportViewportFailure();
      }
    };

    reportViewportFailure();
    return toast.onDemand(() => void retry());
  }, []);

  return Loaded ? <Loaded /> : null;
};

/* The toast components (base-ui toast, swipe and focus handling) load with the first toast. */
const ToastViewport = dynamic(
  () =>
    loadViewport().then(
      (mod) => mod.default,
      () => RecoveringViewport,
    ),
  { ssr: false },
);

/**
 * Mounts the toast viewport on the first toast; toasts raised meanwhile are replayed. If the
 * chunk cannot load, the messages still show in a plain status line instead of reaching the
 * page's error boundary, and the next toast tries the load again.
 */
export const Toaster = () => {
  const [needed, setNeeded] = useState(false);
  const [fallback, setFallback] = useState<string[]>([]);

  useEffect(() => toast.onDemand(() => setNeeded(true)), []);
  useEffect(
    () => onViewportFailure(() => setFallback(toastTexts(toast.takePending()))),
    [],
  );

  useEffect(() => {
    if (fallback.length === 0) return;
    const timer = setTimeout(() => setFallback([]), FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [fallback]);

  return (
    <>
      {needed ? <ToastViewport /> : null}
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
