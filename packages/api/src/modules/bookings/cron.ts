import { createMiddleware } from "hono/factory";
import { timingSafeEqual } from "node:crypto";

import { env } from "@workspace/payments/env";
import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

/** `Authorization: Bearer <CRON_SECRET>`. Without a configured secret the route is closed. */
export const requireCronSecret = createMiddleware(async (c, next) => {
  const secret = env.CRON_SECRET;
  const header = c.req.header("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";

  const left = Buffer.from(given);
  const right = Buffer.from(secret ?? "");
  const valid =
    right.length > 0 &&
    left.length === right.length &&
    timingSafeEqual(left, right);

  if (!valid) {
    throw new HttpException(HttpStatusCode.UNAUTHORIZED, {
      code: "error.unauthorized",
    });
  }

  await next();
});
