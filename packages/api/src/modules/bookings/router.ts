import { Hono } from "hono";

/**
 * bookings API — mounted at `/api/bookings`.
 * Owned by the bookings feature: add routes here, guard them with
 * `requireUser` / `requireVerified` / `requireRole` from "../../middleware".
 */
export const bookingsRouter = new Hono();
