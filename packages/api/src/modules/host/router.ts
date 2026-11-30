import { Hono } from "hono";
import * as z from "zod";

import { getClientIp } from "@workspace/auth/client-ip";

import { bookingActorOf } from "../../lib/admin-security";
import {
  requireRole,
  requireUser,
  requireVerified,
  validate,
} from "../../middleware";
import {
  cancelBookingForHost,
  completeBookingForHost,
  getBookingForHost,
  listBookingsForHost,
} from "./bookings";
import { setListingPaused } from "./listing-pause";
import {
  createListing,
  deleteDraftListing,
  getHostListing,
  listHostListings,
  submitListing,
  updateListing,
} from "./listings";
import { getHostOverview } from "./overview";
import { becomeHost, getHostProfile } from "./profile";
import {
  becomeHostSchema,
  createListingSchema,
  createSlotsSchema,
  listBookingsQuerySchema,
  listSlotsQuerySchema,
  reasonSchema,
  updateListingSchema,
  updateSlotPriceSchema,
  updateSlotSchema,
  versionSchema,
} from "./schema";
import {
  cancelHostSlot,
  createSlots,
  listHostSlots,
  updateSlotCapacity,
  updateSlotPrice,
} from "./slots";

const pauseSchema = versionSchema.extend({ paused: z.boolean() });

/* ADMIN counts only for a session that passes the admin guard (see bookingActorOf). */
const actorOf = bookingActorOf;

const localeOf = (c: { var: { locale?: string } }) =>
  c.var.locale === "en" ? "en" : "ar";

/**
 * host API — mounted at `/api/host`.
 * Reads: requireUser → requireRole("HOST"). Writes add requireVerified.
 * Ownership is checked in the services: someone else's listing, session or
 * booking is a 404, so ids cannot be probed.
 */
export const hostRouter = new Hono<{ Variables: { locale: string } }>()
  /* Any signed-in, verified account may ask to become a host. */
  .post(
    "/become",
    requireUser,
    requireVerified,
    validate("json", becomeHostSchema),
    async (c) =>
      c.json(
        await becomeHost(
          { id: c.var.user.id, name: c.var.user.name },
          c.req.valid("json"),
          getClientIp(c.req.raw.headers) ?? undefined,
        ),
        201,
      ),
  )
  .get("/profile", requireUser, requireRole("HOST"), async (c) =>
    c.json(await getHostProfile(c.var.user.id)),
  )
  .get("/overview", requireUser, requireRole("HOST"), async (c) =>
    c.json(await getHostOverview(c.var.user.id)),
  )
  .get("/listings", requireUser, requireRole("HOST"), async (c) =>
    c.json(await listHostListings(c.var.user.id)),
  )
  .post(
    "/listings",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    validate("json", createListingSchema),
    async (c) =>
      c.json(await createListing(c.var.user.id, c.req.valid("json")), 201),
  )
  .get("/listings/:id", requireUser, requireRole("HOST"), async (c) =>
    c.json(await getHostListing(c.var.user.id, c.req.param("id"))),
  )
  .patch(
    "/listings/:id",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    validate("json", updateListingSchema),
    async (c) =>
      c.json(
        await updateListing(
          c.var.user.id,
          c.req.param("id"),
          c.req.valid("json"),
        ),
      ),
  )
  .post(
    "/listings/:id/submit",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    validate("json", versionSchema),
    async (c) =>
      c.json(
        await submitListing(
          c.var.user.id,
          c.req.param("id"),
          c.req.valid("json").version,
        ),
      ),
  )
  .post(
    "/listings/:id/pause",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    validate("json", pauseSchema),
    async (c) =>
      c.json(
        await setListingPaused(
          c.var.user.id,
          c.req.param("id"),
          c.req.valid("json"),
        ),
      ),
  )
  .delete(
    "/listings/:id",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    async (c) =>
      c.json(await deleteDraftListing(c.var.user.id, c.req.param("id"))),
  )
  .get(
    "/slots",
    requireUser,
    requireRole("HOST"),
    validate("query", listSlotsQuerySchema),
    async (c) =>
      c.json(await listHostSlots(c.var.user.id, c.req.valid("query"))),
  )
  .post(
    "/slots",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    validate("json", createSlotsSchema),
    async (c) =>
      c.json(await createSlots(c.var.user.id, c.req.valid("json")), 201),
  )
  .patch(
    "/slots/:id",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    validate("json", updateSlotSchema),
    async (c) =>
      c.json(
        await updateSlotCapacity(
          c.var.user.id,
          c.req.param("id"),
          c.req.valid("json").capacity,
        ),
      ),
  )
  .put(
    "/slots/:id/price",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    validate("json", updateSlotPriceSchema),
    async (c) =>
      c.json(
        await updateSlotPrice(
          c.var.user.id,
          c.req.param("id"),
          c.req.valid("json").priceHalalas,
        ),
      ),
  )
  .post(
    "/slots/:id/cancel",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    validate("json", reasonSchema),
    async (c) =>
      c.json(
        await cancelHostSlot({
          actor: await actorOf(c),
          slotId: c.req.param("id"),
          reason: c.req.valid("json").reason,
        }),
      ),
  )
  .get(
    "/bookings",
    requireUser,
    requireRole("HOST"),
    validate("query", listBookingsQuerySchema),
    async (c) =>
      c.json(
        await listBookingsForHost(c.var.user.id, c.req.valid("query").tab),
      ),
  )
  .get("/bookings/:id", requireUser, requireRole("HOST"), async (c) =>
    c.json(
      await getBookingForHost(await actorOf(c), c.req.param("id"), localeOf(c)),
    ),
  )
  .post(
    "/bookings/:id/complete",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    async (c) =>
      c.json(await completeBookingForHost(await actorOf(c), c.req.param("id"))),
  )
  .post(
    "/bookings/:id/cancel",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    validate("json", reasonSchema),
    async (c) =>
      c.json(
        await cancelBookingForHost(
          await actorOf(c),
          c.req.param("id"),
          c.req.valid("json").reason,
        ),
      ),
  );
