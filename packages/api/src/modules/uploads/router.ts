import { Hono } from "hono";

/**
 * uploads API — mounted at `/api/uploads`.
 * Owned by the uploads feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const uploadsRouter = new Hono();
