import { Hono } from "hono";

/**
 * communities API — mounted at `/api/communities`.
 * Owned by the communities feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const communitiesRouter = new Hono();
