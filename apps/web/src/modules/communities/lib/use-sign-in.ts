"use client";

import { useRouter } from "next/navigation";

import { pathsConfig } from "~/config/paths";
import { authClient } from "~/lib/auth/client";

/**
 * Member-only actions need an account. Signed out, `requireSignIn()` sends the
 * visitor to sign in and back to this exact page, and returns `false`.
 */
export const useSignIn = () => {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();

  const requireSignIn = () => {
    /* The session is still loading: a tap now must not look like "signed out". */
    if (isPending) return false;
    if (session?.user) return true;

    const back = `${window.location.pathname}${window.location.search}`;
    router.push(
      `${pathsConfig.auth.login}?redirectTo=${encodeURIComponent(back)}`,
    );

    return false;
  };

  return { requireSignIn, isSignedIn: Boolean(session?.user) };
};
