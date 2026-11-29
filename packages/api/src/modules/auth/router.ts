import { Hono } from "hono";

import { ERROR_MESSAGES, UserRole } from "@workspace/auth";
import { auth } from "@workspace/auth/server";
import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException, isHttpStatus } from "@workspace/shared/utils";

import {
  requireAdminSecurity,
  requireRole,
  requireUser,
} from "../../middleware";

import type { AuthErrorCode } from "@workspace/auth";

export const authRouter = new Hono()
  /*
   * Better Auth's admin plugin endpoints (list users, list sessions, …) get the
   * same gate as /api/admin: ADMIN role, two-factor on this session, 12 h.
   * Its unaudited mutations are refused outright (DISABLED_PATH_PREFIXES).
   */
  .use(
    "/admin/*",
    requireUser,
    requireRole(UserRole.ADMIN),
    requireAdminSecurity,
  )
  .on(["GET", "POST"], "*", async (c) => {
    const res = await auth.handler(c.req.raw);

    if (["2", "3"].includes(res.status.toString().slice(0, 1))) {
      return res;
    }

    const text = await res.text();
    const json = (() => {
      try {
        return JSON.parse(text) as { code: AuthErrorCode; message: string };
      } catch {
        return null;
      }
    })();

    throw new HttpException(
      isHttpStatus(res.status)
        ? res.status
        : HttpStatusCode.INTERNAL_SERVER_ERROR,
      json
        ? json.code in ERROR_MESSAGES
          ? {
              code: ERROR_MESSAGES[json.code as keyof typeof ERROR_MESSAGES],
            }
          : json
        : undefined,
    );
  });
