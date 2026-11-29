import { Hono } from "hono";

/**
 * payouts API — mounted at `/api/payouts`.
 * Owned by the payouts feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const payoutsRouter = new Hono();
