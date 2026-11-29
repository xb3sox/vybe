import { Hono } from "hono";

/**
 * profile API — mounted at `/api/profile`.
 * Owned by the profile feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const profileRouter = new Hono();
