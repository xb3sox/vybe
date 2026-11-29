import { Hono } from "hono";

import { UserRole } from "@workspace/auth";

import {
  requireAdminSecurity,
  requireRole,
  requireUser,
} from "../../middleware";
import { getCustomersCount } from "./customers/queries";
import { customersRouter } from "./customers/router";
import { getOrganizationsCount } from "./organizations/queries";
import { organizationsRouter } from "./organizations/router";
import { getUsersCount } from "./users/queries";
import { usersRouter } from "./users/router";

export const adminRouter = new Hono()
  /* Fresh DB read: a demotion, ban or revoked session takes effect immediately. */
  .use(requireUser)
  .use(requireRole(UserRole.ADMIN))
  /* Two-factor enrolled + 12 h admin session. */
  .use(requireAdminSecurity)
  .route("/users", usersRouter)
  .route("/organizations", organizationsRouter)
  .route("/customers", customersRouter)
  .get("/summary", async (c) => {
    const [users, organizations, customers] = await Promise.all([
      getUsersCount(),
      getOrganizationsCount(),
      getCustomersCount(),
    ]);

    return c.json({ users, organizations, customers });
  });
