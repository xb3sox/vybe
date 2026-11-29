"use client";

import { useSyncExternalStore } from "react";

import { ConsentChoice, getConsent, subscribeToConsent } from "./consent";

const UNKNOWN = "unknown";

/** The stored choice, `null` when none was made, `"unknown"` until the browser has been read. */
export const useConsentChoice = () =>
  useSyncExternalStore<ConsentChoice | typeof UNKNOWN | null>(
    subscribeToConsent,
    getConsent,
    () => UNKNOWN,
  );

/** Live `hasAnalyticsConsent()`: flips as soon as the visitor chooses. False on the server. */
export const useAnalyticsConsent = () =>
  useConsentChoice() === ConsentChoice.ANALYTICS;
