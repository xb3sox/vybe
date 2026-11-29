import { Hono } from "hono";

/**
 * moderation API — mounted at `/api/moderation`.
 * Owned by the moderation feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const moderationRouter = new Hono();
