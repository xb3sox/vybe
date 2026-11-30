"use client";

import { createContext, useContext } from "react";

/**
 * Whether the server saw a session for this request. Lets guest-facing widgets
 * (wishlist heart, tab-bar badge) skip the auth client and its session request:
 * for guests they render a light version, members load the full one on demand.
 * `null` = no provider above (unknown): callers fall back to the full version.
 * Sign-in and sign-out refresh the router, so the value follows the session.
 */
const ViewerContext = createContext<boolean | null>(null);

export const ViewerProvider = ({
  signedIn,
  children,
}: {
  readonly signedIn: boolean;
  readonly children: React.ReactNode;
}) => <ViewerContext value={signedIn}>{children}</ViewerContext>;

export const useSignedInHint = () => useContext(ViewerContext);
