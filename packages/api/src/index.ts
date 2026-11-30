import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { except, some } from "hono/combine";
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
import { logger as loggerMiddleware } from "hono/logger";

import { auth } from "@workspace/auth/server";
import { HttpStatusCode, Platform } from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";
import { HttpException, matchesPattern } from "@workspace/shared/utils";

import { localize, delay } from "./middleware";
import { adminRouter } from "./modules/admin/router";
import { authRouter } from "./modules/auth/router";
import { bookingsRouter } from "./modules/bookings/router";
import { communitiesRouter } from "./modules/communities/router";
import { cspReportRouter } from "./modules/csp/router";
import { experiencesRouter } from "./modules/experiences/router";
import { hostRouter } from "./modules/host/router";
import { jobsRouter } from "./modules/jobs/router";
import { messagesRouter } from "./modules/messages/router";
import { moderationRouter } from "./modules/moderation/router";
import { notificationsRouter } from "./modules/notifications/router";
import { organizationRouter } from "./modules/organization/router";
import { paymentsRouter } from "./modules/payments/router";
import { payoutsRouter } from "./modules/payouts/router";
import { profileRouter } from "./modules/profile/router";
import { reportsRouter } from "./modules/reports/router";
import { reviewsRouter } from "./modules/reviews/router";
import { uploadsRouter } from "./modules/uploads/router";
import { userRouter } from "./modules/user/router";
import { wishlistRouter } from "./modules/wishlist/router";
import { monitor } from "./monitor";
import { rateLimiter } from "./rate-limits";
import { onError } from "./utils/on-error";

import type { Context } from "hono";

/** JSON API bodies. Uploads stream through their own, larger cap (`modules/uploads`). */
export const MAX_JSON_BODY_BYTES = 1024 * 1024;

const appRouter = new Hono()
  .basePath("/api")
  .use(
    some(
      (c: Context) =>
        !!c.req.header("x-client-platform")?.startsWith(Platform.MOBILE),
      /* Scheduler calls: Bearer secret and no cookies, so there is no ambient credential to forge (the route still checks the secret). */
      (c: Context) =>
        c.req.path.startsWith("/api/jobs/") &&
        !c.req.header("cookie") &&
        !!c.req.header("authorization")?.startsWith("Bearer "),
      csrf({
        origin: (origin, c) =>
          [...auth.options.trustedOrigins, new URL(c.req.url).origin].some(
            (trustedOrigin) => matchesPattern(origin, trustedOrigin),
          ),
      }),
    ),
  )
  .use(
    cors({
      origin: "*",
      allowHeaders: ["Content-Type", "Authorization"],
      maxAge: 3600,
      credentials: true,
    }),
  )
  .use(
    except(
      (c: Context) => c.req.path.startsWith("/api/uploads"),
      bodyLimit({
        maxSize: MAX_JSON_BODY_BYTES,
        onError: () => {
          throw new HttpException(HttpStatusCode.PAYLOAD_TOO_LARGE, {
            code: "shell:error.payloadTooLarge",
          });
        },
      }),
    ),
  )
  .use(
    /* CSP reports are limited and logged by their own route: no request line each. */
    except(
      (c: Context) => c.req.path.startsWith("/api/csp-report"),
      loggerMiddleware((...args) => logger.info(...args)),
    ),
  )
  .use(delay)
  .use(localize)
  .use(rateLimiter)
  .use(monitor.middleware)
  .route("/status", monitor.routes)
  /* Browser CSP violation reports: no auth, own body cap and in-memory limits. */
  .route("/csp-report", cspReportRouter)
  .route("/admin", adminRouter)
  .route("/auth", authRouter)
  .route("/organizations", organizationRouter)
  .route("/user", userRouter)
  /* Vybe feature modules — one router per feature, registered once here. */
  .route("/experiences", experiencesRouter)
  .route("/bookings", bookingsRouter)
  .route("/payments", paymentsRouter)
  .route("/reviews", reviewsRouter)
  .route("/reports", reportsRouter)
  .route("/wishlist", wishlistRouter)
  .route("/communities", communitiesRouter)
  .route("/messages", messagesRouter)
  .route("/notifications", notificationsRouter)
  .route("/profile", profileRouter)
  .route("/host", hostRouter)
  .route("/payouts", payoutsRouter)
  .route("/uploads", uploadsRouter)
  .route("/jobs", jobsRouter)
  .route("/moderation", moderationRouter)
  .onError(onError);

type AppRouter = typeof appRouter;

export type { AppRouter };
export { appRouter };
