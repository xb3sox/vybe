import { Hono } from "hono";

/**
 * host API — mounted at `/api/host`.
 * Owned by the host feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const hostRouter = new Hono();
