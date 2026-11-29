"use client";

import { useSyncExternalStore } from "react";

import { ConsentChoice, getConsent, subscribeToConsent } from "./consent";

const UNKNOWN = "unknown";

/**
 * The stored choice, `null` when none was made, `"unknown"` until the browser has been read.
 * Pass the choice the server read from the request cookie to render it in the first HTML.
 */
export const useConsentChoice = (serverChoice?: ConsentChoice | null) =>
  useSyncExternalStore<ConsentChoice | typeof UNKNOWN | null>(
    subscribeToConsent,
    getConsent,
    () => (serverChoice === undefined ? UNKNOWN : serverChoice),
  );

/** Live `hasAnalyticsConsent()`: flips as soon as the visitor chooses. False on the server. */
export const useAnalyticsConsent = () =>
  useConsentChoice() === ConsentChoice.ANALYTICS;
