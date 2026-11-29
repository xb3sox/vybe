import { Hono } from "hono";

import {
  requireRole,
  requireUser,
  requireVerified,
  validate,
} from "../../middleware";
import { requireCronSecret } from "../bookings/cron";
import { payoutDestinationSchema, requestPayoutSchema } from "../host/schema";
import { accrueHostEarnings } from "./earnings";
import { getEarnings, requestPayout, savePayoutDestination } from "./service";

/**
 * payouts API — mounted at `/api/payouts`. Hosts only; every write also needs
 * a verified email. Admin settlement lives in the admin slice.
 */
export const payoutsRouter = new Hono()
  .get("/", requireUser, requireRole("HOST"), async (c) =>
    c.json(await getEarnings(c.var.user.id)),
  )
  .put(
    "/destination",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    validate("json", payoutDestinationSchema),
    async (c) =>
      c.json(await savePayoutDestination(c.var.user.id, c.req.valid("json"))),
  )
  .post(
    "/",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    validate("json", requestPayoutSchema),
    async (c) => {
      const result = await requestPayout(c.var.user.id, c.req.valid("json"));
      return c.json(result, result.replayed ? 200 : 201);
    },
  )
  .post("/cron/accrue", requireCronSecret, async (c) =>
    c.json(await accrueHostEarnings()),
  );
