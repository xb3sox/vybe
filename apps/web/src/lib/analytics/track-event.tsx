"use client";

import { useEffect } from "react";

import { trackEvent } from "./events";

import type { AnalyticsEventName, AnalyticsEvents } from "./events";

/** Fires one funnel event when a server-rendered screen is shown (and again if its props change). */
export const TrackEvent = <Name extends AnalyticsEventName>({
  name,
  props,
}: {
  readonly name: Name;
  readonly props: AnalyticsEvents[Name];
}) => {
  const key = JSON.stringify(props);

  useEffect(() => {
    void trackEvent(name, JSON.parse(key) as AnalyticsEvents[Name]);
  }, [name, key]);

  return null;
};
