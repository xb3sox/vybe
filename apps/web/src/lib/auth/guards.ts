import { notFound, redirect } from "next/navigation";

import { pathsConfig } from "~/config/paths";

import { getSession } from "./server";

import type { UserRole } from "@workspace/auth";

/**
 * Server-component guards for route layouts/pages.
 * UX only — every API route must still enforce access itself
 * (`requireUser` / `requireRole` / `requireVerified` in `@workspace/api`).
 */
export const requireSession = async () => {
  const session = await getSession();

  if (!session?.user) {
    return redirect(pathsConfig.auth.login);
  }

  return session;
};

export const requireRole = async (
  roles: readonly UserRole[],
  { fallback }: { fallback?: string } = {},
) => {
  const session = await requireSession();

  if (!roles.some((role) => role === session.user.role)) {
    return fallback ? redirect(fallback) : notFound();
  }

  return session;
};
