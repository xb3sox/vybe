import { Hono } from "hono";

/**
 * payments API — mounted at `/api/payments`.
 * Owned by the payments feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const paymentsRouter = new Hono();
