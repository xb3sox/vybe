import { Hono } from "hono";

/**
 * reviews API — mounted at `/api/reviews`.
 * Owned by the reviews feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const reviewsRouter = new Hono();
