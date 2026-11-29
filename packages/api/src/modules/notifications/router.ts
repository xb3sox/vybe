import { Hono } from "hono";

/**
 * notifications API — mounted at `/api/notifications`.
 * Owned by the notifications feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const notificationsRouter = new Hono();
