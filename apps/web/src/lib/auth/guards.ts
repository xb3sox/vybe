import { notFound, redirect } from "next/navigation";

import { pathsConfig } from "~/config/paths";

import { getFreshSession } from "./server";

import type { UserRole } from "@workspace/auth";

/**
 * Server-component guards for route layouts/pages.
 * UX only — every API route must still enforce access itself
 * (`requireUser` / `requireRole` / `requireVerified` in `@workspace/api`).
 *
 * They read the session fresh from the database (no cookie cache), so a
 * demotion, ban, tombstone or revoked session takes effect on the next request.
 */
export const requireSession = async () => {
  const session = await getFreshSession();

  if (!session?.user || session.user.banned || session.user.deletedAt) {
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
