import { Hono } from "hono";

/**
 * experiences API — mounted at `/api/experiences`.
 * Owned by the experiences feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const experiencesRouter = new Hono();
