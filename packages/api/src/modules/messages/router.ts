import { Hono } from "hono";

/**
 * messages API — mounted at `/api/messages`.
 * Owned by the messages feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const messagesRouter = new Hono();
