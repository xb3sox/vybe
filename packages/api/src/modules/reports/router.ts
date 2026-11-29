import { Hono } from "hono";

import { requireUser, requireVerified, validate } from "../../middleware";
import { createReportSchema } from "./schema";
import { createReport } from "./service";

/**
 * reports API — mounted at `/api/reports`. Guests report listings, reviews, profiles,
 * posts and communities; admins resolve them in `/api/moderation` (shared `report` table).
 */
export const reportsRouter = new Hono().post(
  "/",
  requireUser,
  requireVerified,
  validate("json", createReportSchema),
  async (c) =>
    c.json(
      await createReport({
        reporterId: c.var.user.id,
        input: c.req.valid("json"),
      }),
      201,
    ),
);
