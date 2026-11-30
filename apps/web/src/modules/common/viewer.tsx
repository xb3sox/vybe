"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect } from "react";

import { subscribeToSessionChange } from "./session-signal";

/**
 * Whether the server saw a session for this request. Lets guest-facing widgets
 * (wishlist heart, tab-bar badge) skip the auth client and its session request:
 * for guests they render a light version, members load the full one on demand.
 * `null` = no provider above (unknown): callers fall back to the full version.
 *
 * The value comes from the server render, so it is re-read whenever the session changes:
 * sign-in / sign-out here or in another tab (see `session-signal.ts`) refreshes the router.
 */
const ViewerContext = createContext<boolean | null>(null);

export const ViewerProvider = ({
  signedIn,
  children,
}: {
  readonly signedIn: boolean;
  readonly children: React.ReactNode;
}) => {
  const router = useRouter();

  useEffect(() => subscribeToSessionChange(() => router.refresh()), [router]);

  return <ViewerContext value={signedIn}>{children}</ViewerContext>;
};

export const useSignedInHint = () => useContext(ViewerContext);
