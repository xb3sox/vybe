"use client";

import { useEffect, useRef } from "react";

/**
 * Calls `callback` every `ms` while the tab is visible. A hidden tab makes no requests at all;
 * coming back (tab switch or window focus) runs it once straight away and resumes the rhythm.
 * Runs never overlap: the next one is scheduled when the previous one finished.
 */
export const useVisibleInterval = (
  callback: () => void | Promise<void>,
  ms: number,
  enabled = true,
) => {
  const latest = useRef(callback);

  useEffect(() => {
    latest.current = callback;
  });

  useEffect(() => {
    if (!enabled) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let running = false;

    const tick = async () => {
      clearTimeout(timer);
      if (stopped || running || document.visibilityState !== "visible") return;

      running = true;
      try {
        await latest.current();
      } catch {
        /* A failed poll is retried on the next tick. */
      } finally {
        running = false;
      }

      if (!stopped) timer = setTimeout(() => void tick(), ms);
    };

    const resume = () => {
      if (document.visibilityState === "visible") void tick();
    };

    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    timer = setTimeout(() => void tick(), ms);

    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
    };
  }, [ms, enabled]);
};
