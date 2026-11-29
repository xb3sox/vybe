import { Hono } from "hono";
import { some } from "hono/combine";
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
import { logger as loggerMiddleware } from "hono/logger";

import { auth } from "@workspace/auth/server";
import { Platform } from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";
import { matchesPattern } from "@workspace/shared/utils";

import { localize, delay } from "./middleware";
import { adminRouter } from "./modules/admin/router";
import { authRouter } from "./modules/auth/router";
import { bookingsRouter } from "./modules/bookings/router";
import { communitiesRouter } from "./modules/communities/router";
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
import { onError } from "./utils/on-error";

import type { Context } from "hono";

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
  .use(loggerMiddleware((...args) => logger.info(...args)))
  .use(delay)
  .use(localize)
  .use(monitor.middleware)
  .route("/status", monitor.routes)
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
