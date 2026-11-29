import { Hono } from "hono";

/**
 * wishlist API — mounted at `/api/wishlist`.
 * Owned by the wishlist feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const wishlistRouter = new Hono();
