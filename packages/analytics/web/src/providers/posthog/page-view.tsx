"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { usePostHog } from "posthog-js/react";
import { useEffect } from "react";

import { onPostHogReady } from "./client";

export const PageView = () => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const posthog = usePostHog();

  useEffect(() => {
    if (!pathname) {
      return;
    }

    /* Origin + path only: the query string can carry free text. A query change still counts as a view. */
    const url = window.origin + pathname;

    onPostHogReady(() => {
      posthog.capture("$pageview", {
        $current_url: url,
      });
    });
  }, [pathname, searchParams, posthog]);

  return null;
};
