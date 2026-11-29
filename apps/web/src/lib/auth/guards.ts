import { notFound, redirect } from "next/navigation";

import { UserRole } from "@workspace/auth";

import { pathsConfig } from "~/config/paths";

import { getFreshSession } from "./server";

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

/** Mirrors `ADMIN_SESSION_MAX_AGE_MS` in `@workspace/api` (the API is the real gate). */
const ADMIN_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/**
 * Admin area: ADMIN role, two-factor enrolled (else sent to Account → Security
 * to enrol) and a session younger than 12 hours (else sign in again).
 */
export const requireAdmin = async () => {
  const session = await requireRole([UserRole.ADMIN]);

  if (!session.user.twoFactorEnabled) {
    return redirect(`${pathsConfig.account.security}?required=admin-2fa`);
  }

  const age = Date.now() - new Date(session.session.createdAt).getTime();
  if (age > ADMIN_SESSION_MAX_AGE_MS) {
    return redirect(
      `${pathsConfig.auth.login}?redirectTo=${encodeURIComponent(pathsConfig.admin.index)}`,
    );
  }

  return session;
};
