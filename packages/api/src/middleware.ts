import { zValidator } from "@hono/zod-validator";
import { createMiddleware } from "hono/factory";

import {
  getAllRolesAtOrAbove,
  hasAdminPermission,
  MemberRole,
  UserRole,
} from "@workspace/auth";
import { auth } from "@workspace/auth/server";
import { getLocaleFromRequest } from "@workspace/i18n/server";
import { getValidationLocale } from "@workspace/i18n/validation";
import { HttpStatusCode, NodeEnv } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { env } from "./env";
import {
  ADMIN_SESSION_MAX_AGE_MS,
  hasSecondFactorSession,
} from "./lib/admin-security";

import type { Permissions, User } from "@workspace/auth";
import type { Session } from "@workspace/auth/server";
import type { ValidationTargets } from "hono";
import type { $ZodRawIssue, $ZodType } from "zod/v4/core";

/**
 * Reusable middleware that enforces users are logged in before running the
 * procedure
 */
export const enforceAuth = createMiddleware<{
  Variables: {
    user: User;
  };
}>(async (c, next) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  const user = session?.user ?? null;

  if (!user) {
    throw new HttpException(HttpStatusCode.UNAUTHORIZED, {
      code: "error.unauthorized",
    });
  }

  c.set("user", user);
  await next();
});

/**
 * Vybe guard #1 — signed-in, ACTIVE account.
 *
 * Reads the session straight from the database (no cookie cache), so a
 * suspension, role change or sign-out elsewhere takes effect immediately.
 * Sets `c.var.user`. Use on every authenticated Vybe route.
 */
export const requireUser = createMiddleware<{
  Variables: {
    user: User;
    session: Session["session"];
  };
}>(async (c, next) => {
  const session = await auth.api.getSession({
    headers: c.req.raw.headers,
    query: { disableCookieCache: true },
  });
  const user = session?.user ?? null;

  if (!user) {
    throw new HttpException(HttpStatusCode.UNAUTHORIZED, {
      code: "error.unauthorized",
    });
  }

  if (user.banned || user.deletedAt) {
    throw new HttpException(HttpStatusCode.FORBIDDEN, {
      code: "shell:error.suspended",
    });
  }

  /* Per-user responses must never be cached by shared caches. */
  c.header("Cache-Control", "no-store");
  c.set("user", user);
  if (session) c.set("session", session.session);
  await next();
});

/** Sensitive admin actions need a sign-in (password + second factor) this recent. */
export const ADMIN_REAUTH_MAX_AGE_MS = 15 * 60 * 1000;

const sessionAge = (session: { createdAt: Date | string } | undefined) =>
  session ? Date.now() - new Date(session.createdAt).getTime() : Infinity;

/**
 * Vybe guard #4 — admin hardening. Chain after `requireRole("ADMIN")` on every
 * admin router: the admin must have two-factor enrolled, the current session
 * must have passed it (`session_mfa`), and an admin session is cut after 12
 * hours (sign in again).
 */
export const requireAdminSecurity = createMiddleware<{
  Variables: {
    user: User;
    session: Session["session"];
  };
}>(async (c, next) => {
  if (!c.var.user.twoFactorEnabled) {
    throw new HttpException(HttpStatusCode.FORBIDDEN, {
      code: "shell:error.adminTwoFactorRequired",
    });
  }

  /* Enrolled is not enough: this very session must have passed the second factor. */
  if (!(await hasSecondFactorSession(c.var.session?.id))) {
    throw new HttpException(HttpStatusCode.UNAUTHORIZED, {
      code: "shell:error.adminSecondFactorSession",
    });
  }

  if (sessionAge(c.var.session) > ADMIN_SESSION_MAX_AGE_MS) {
    throw new HttpException(HttpStatusCode.UNAUTHORIZED, {
      code: "shell:error.adminSessionExpired",
    });
  }

  await next();
});

/**
 * Re-authentication for the most sensitive actions (role grant, payout
 * approval, IBAN reveal, account deletion by an admin): the session must come
 * from a sign-in in the last 15 minutes.
 */
export const requireRecentSignIn = createMiddleware<{
  Variables: {
    session: Session["session"];
  };
}>(async (c, next) => {
  if (sessionAge(c.var.session) > ADMIN_REAUTH_MAX_AGE_MS) {
    throw new HttpException(HttpStatusCode.FORBIDDEN, {
      code: "shell:error.reauthRequired",
    });
  }

  await next();
});

/**
 * Vybe guard #2 — verified email. Chain after `requireUser` on every money
 * or social write path (booking, payout, message, post, review, report).
 */
export const requireVerified = createMiddleware<{
  Variables: {
    user: User;
  };
}>(async (c, next) => {
  if (!c.var.user.emailVerified) {
    throw new HttpException(HttpStatusCode.FORBIDDEN, {
      code: "shell:error.unverified",
    });
  }

  await next();
});

/**
 * Vybe guard #3 — platform role. Chain after `requireUser`.
 * `requireRole("HOST")` admits hosts and admins; `requireRole("ADMIN")` admins only.
 */
export const requireRole = (
  role: typeof UserRole.HOST | typeof UserRole.ADMIN,
) =>
  createMiddleware<{
    Variables: {
      user: User;
    };
  }>(async (c, next) => {
    const userRole = c.var.user.role;
    const allowed =
      userRole === UserRole.ADMIN ||
      (role === UserRole.HOST && userRole === UserRole.HOST);

    if (!allowed) {
      throw new HttpException(HttpStatusCode.FORBIDDEN, {
        code: "error.forbidden",
      });
    }

    await next();
  });

/**
 * Reusable middleware that enforces that the authenticated user
 * has global admin permissions
 */
export const enforceAdmin = createMiddleware<{
  Variables: {
    user: User;
  };
}>(async (c, next) => {
  const user = c.var.user;

  if (!hasAdminPermission(user)) {
    throw new HttpException(HttpStatusCode.FORBIDDEN, {
      code: "error.forbidden",
    });
  }

  await next();
});

/**
 * Reusable middleware that enforces that the authenticated user
 * has the specified permissions in the user scope
 */
export const enforceUserPermission = ({
  permissions,
}: {
  permissions: Permissions;
}) =>
  createMiddleware<{ Variables: { user: User } }>(async (c, next) => {
    const hasPermission = await auth.api.hasPermission({
      body: {
        permissions,
      },
      headers: c.req.raw.headers,
    });

    if (!hasPermission.success) {
      throw new HttpException(HttpStatusCode.FORBIDDEN, {
        code: "error.forbidden",
      });
    }

    await next();
  });

/**
 * Middleware to enforce that the authenticated user has the required permissions
 * for a given organization before allowing access to the route handler.
 */
export const enforceOrganizationPermission = ({
  organizationId,
  permissions,
}: {
  organizationId?: string;
  permissions: Permissions;
}) =>
  createMiddleware<{
    Variables: {
      user: User;
    };
  }>(async (c, next) => {
    const hasPermission = await auth.api.hasPermission({
      body: {
        organizationId,
        permissions,
      },
      headers: c.req.raw.headers,
    });

    if (!hasPermission.success) {
      throw new HttpException(HttpStatusCode.FORBIDDEN, {
        code: "error.forbidden",
      });
    }

    await next();
  });

/**
 * Middleware to enforce that the authenticated user is at least a member
 * of the given organization before allowing access to the route handler.
 */
export const enforceMembership = ({
  organizationId,
  role = MemberRole.MEMBER,
}: {
  organizationId: string;
  role?: MemberRole;
}) =>
  createMiddleware<{
    Variables: {
      user: User;
    };
  }>(async (c, next) => {
    const user = c.var.user;
    try {
      const { members } = await auth.api.listMembers({
        query: {
          organizationId,
          filterField: "userId",
          filterValue: user.id,
          filterOperator: "eq",
        },
        headers: c.req.raw.headers,
      });

      const member = members.find((member) => member.userId === user.id);

      if (!member || !getAllRolesAtOrAbove(role).includes(member.role)) {
        throw new HttpException(HttpStatusCode.FORBIDDEN, {
          code: "error.forbidden",
        });
      }
    } catch {
      throw new HttpException(HttpStatusCode.FORBIDDEN, {
        code: "error.forbidden",
      });
    }

    await next();
  });

/**
 * Middleware for adding an articifial delay in development.
 *
 * You can remove this if you don't like it, but it can help catch unwanted waterfalls by simulating
 * network latency that would occur in production but not in local development.
 */
export const delay = createMiddleware(async (_, next) => {
  if (env.NODE_ENV === NodeEnv.DEVELOPMENT) {
    // artificial delay in dev 100-500ms
    const waitMs = Math.floor(Math.random() * 400) + 100;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }

  await next();
});

/**
 * Middleware for setting the language based on the cookie and accept-language header.
 */
export const localize = createMiddleware<{
  Variables: {
    locale: string;
  };
}>(async (c, next) => {
  const locale = getLocaleFromRequest(c.req.raw);
  c.set("locale", locale);
  await next();
});

/**
 * Middleware for validating the request input using Zod.
 */
export const validate = <
  T extends $ZodType,
  Target extends keyof ValidationTargets,
>(
  target: Target,
  schema: T,
) =>
  zValidator(target, schema, (result, c) => {
    if (!result.success) {
      const error = result.error.issues[0];

      if (!error) {
        throw new HttpException(HttpStatusCode.UNPROCESSABLE_ENTITY);
      }

      const locale =
        "locale" in c.var && typeof c.var.locale === "string"
          ? c.var.locale
          : getLocaleFromRequest(c.req.raw);
      const mapped = getValidationLocale(locale)().localeError(
        error as $ZodRawIssue,
      );
      const message =
        (typeof mapped === "string" ? mapped : mapped?.message) ??
        error.message;

      throw new HttpException(HttpStatusCode.UNPROCESSABLE_ENTITY, {
        code: error.code,
        message,
      });
    }
  });
