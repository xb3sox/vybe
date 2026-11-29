import { createMiddleware } from "hono/factory";
import { createHash, timingSafeEqual } from "node:crypto";

import { env } from "@workspace/payments/env";
import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * `Authorization: Bearer <CRON_SECRET>`. Fails closed: with no secret configured every
 * call is a 401. Both sides are hashed first, so the comparison is constant-time and
 * does not leak the secret length either.
 */
export const requireJobsSecret = createMiddleware(async (c, next) => {
  const secret = env.CRON_SECRET;
  const header = c.req.header("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";

  const matches = timingSafeEqual(digest(given), digest(secret ?? ""));
  if (!secret || !matches) {
    throw new HttpException(HttpStatusCode.UNAUTHORIZED, {
      code: "error.unauthorized",
    });
  }

  await next();
});
