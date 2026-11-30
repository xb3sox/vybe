import { Hono } from "hono";

import { and, eq, inArray } from "@workspace/db";
import { booking, bookingCharge } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  BookingChargeStatus,
  BookingStatus,
} from "@workspace/shared/constants";

import { bookingActorOf } from "../../lib/admin-security";
import {
  requireRole,
  requireUser,
  requireVerified,
  validate,
} from "../../middleware";
import { amendBooking, AmendOutcome } from "./amend";
import { cancelBooking, cancelSlot, retryCancelledSlots } from "./cancel";
import { createCheckout, getCheckoutQuote } from "./checkout";
import { ensureProviderPayment } from "./checkout-payment";
import { completeDueBookings } from "./complete";
import { requireCronSecret } from "./cron";
import { bookingError } from "./errors";
import { expireHolds, reconcileExpiredCharges } from "./holds";
import { localePath } from "./provider";
import { getTrip, listHostBookings, listTrips } from "./queries";
import { resolvePendingRefunds } from "./refunds";
import {
  amendSchema,
  cancelSchema,
  checkoutSchema,
  hostBookingsQuerySchema,
  quoteQuerySchema,
} from "./schema";
import { settleCharge } from "./settle";

const localeOf = (c: { var: { locale?: string } }) =>
  c.var.locale === "en" ? "en" : "ar";

/** Settles every pending charge of a booking the caller owns (fetch-to-confirm). */
const syncBooking = async (bookingId: string, userId: string) => {
  const charges = await db
    .select({ id: bookingCharge.id })
    .from(bookingCharge)
    .innerJoin(booking, eq(booking.id, bookingCharge.bookingId))
    .where(
      and(
        eq(bookingCharge.bookingId, bookingId),
        eq(booking.guestId, userId),
        eq(bookingCharge.status, BookingChargeStatus.PENDING),
      ),
    );
  for (const charge of charges) {
    await settleCharge({ id: charge.id });
  }
};

/**
 * bookings API — mounted at `/api/bookings`.
 * Money writes: requireUser → requireVerified. Ownership is checked in the
 * services (someone else's booking → 404).
 */
export const bookingsRouter = new Hono<{ Variables: { locale: string } }>()
  .get("/", requireUser, async (c) => c.json(await listTrips(c.var.user.id)))
  .get(
    "/quote",
    requireUser,
    validate("query", quoteQuerySchema),
    async (c) => {
      const query = c.req.valid("query");
      const { slot, experience, quote } = await getCheckoutQuote({
        slotId: query.slot,
        guests: query.guests,
        userId: c.var.user.id,
      });
      return c.json({
        quote,
        slot: {
          id: slot.id,
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          seatsLeft: slot.seatsLeft,
        },
        experience: {
          id: experience.id,
          slug: experience.slug,
          titleAr: experience.titleAr,
          titleEn: experience.titleEn,
          city: experience.city,
          timezone: experience.timezone,
          minGuests: experience.minGuests,
          maxGuests: experience.maxGuests,
          cancellationPolicy: experience.cancellationPolicy,
          /* Women/men only: checkout asks the guest to confirm (#82). */
          audience: experience.audience,
          image: experience.images[0] ?? null,
        },
      });
    },
  )
  .post(
    "/checkout",
    requireUser,
    requireVerified,
    validate("json", checkoutSchema),
    async (c) => {
      const { expectedTotalHalalas, currency, ...body } = c.req.valid("json");
      const result = await createCheckout({
        ...body,
        expected: { totalHalalas: expectedTotalHalalas, currency },
        userId: c.var.user.id,
      });
      /* A free booking is confirmed already: straight to the confirmation page. */
      const redirectUrl = result.chargeId
        ? (
            await ensureProviderPayment({
              chargeId: result.chargeId,
              locale: localeOf(c),
            })
          ).redirectUrl
        : localePath(
            localeOf(c),
            `/checkout/return?booking=${result.bookingId}`,
          );
      return c.json({ ...result, redirectUrl }, 201);
    },
  )
  .get(
    "/host",
    requireUser,
    requireRole("HOST"),
    validate("query", hostBookingsQuerySchema),
    async (c) => {
      const query = c.req.valid("query");
      return c.json(
        await listHostBookings({
          hostId: c.var.user.id,
          from: query.from ? new Date(query.from) : undefined,
          to: query.to ? new Date(query.to) : undefined,
        }),
      );
    },
  )
  .post(
    "/slots/:slotId/cancel",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    async (c) =>
      c.json(
        await cancelSlot({
          slotId: c.req.param("slotId"),
          actor: await bookingActorOf(c),
        }),
      ),
  )
  .post("/cron/expire-holds", requireCronSecret, async (c) =>
    c.json(await expireHolds()),
  )
  .post("/cron/sweep", requireCronSecret, async (c) =>
    c.json({
      holds: await expireHolds(),
      expiredCharges: await reconcileExpiredCharges(),
      refunds: await resolvePendingRefunds(),
      cancelledSlots: (await retryCancelledSlots()).length,
      completion: await completeDueBookings(),
    }),
  )
  .get("/:id", requireUser, async (c) =>
    c.json(
      await getTrip(await bookingActorOf(c), c.req.param("id"), localeOf(c)),
    ),
  )
  .post("/:id/sync", requireUser, async (c) => {
    const id = c.req.param("id");
    await syncBooking(id, c.var.user.id);
    const trip = await getTrip({ id: c.var.user.id, role: "" }, id);
    return c.json({
      status: trip.booking.status,
      version: trip.booking.version,
      hasPendingCharge: trip.pendingCharge !== null,
    });
  })
  .post("/:id/pay", requireUser, requireVerified, async (c) => {
    const id = c.req.param("id");
    const [pending] = await db
      .select({ id: bookingCharge.id })
      .from(bookingCharge)
      .innerJoin(booking, eq(booking.id, bookingCharge.bookingId))
      .where(
        and(
          eq(bookingCharge.bookingId, id),
          eq(booking.guestId, c.var.user.id),
          eq(bookingCharge.status, BookingChargeStatus.PENDING),
          inArray(booking.status, [
            BookingStatus.PENDING_PAYMENT,
            BookingStatus.CONFIRMED,
          ]),
        ),
      );
    if (!pending) throw bookingError("notFound");
    return c.json(
      await ensureProviderPayment({
        chargeId: pending.id,
        locale: localeOf(c),
      }),
    );
  })
  .post(
    "/:id/cancel",
    requireUser,
    requireVerified,
    validate("json", cancelSchema),
    async (c) =>
      c.json(
        await cancelBooking({
          bookingId: c.req.param("id"),
          actor: await bookingActorOf(c),
          reason: c.req.valid("json").reason,
        }),
      ),
  )
  .post(
    "/:id/amend",
    requireUser,
    requireVerified,
    validate("json", amendSchema),
    async (c) => {
      const body = c.req.valid("json");
      const result = await amendBooking({
        bookingId: c.req.param("id"),
        actor: await bookingActorOf(c),
        guests: body.guests,
        version: body.version,
      });
      let redirectUrl: string | null = null;
      if (result.outcome === AmendOutcome.PAYMENT_REQUIRED && result.chargeId) {
        ({ redirectUrl } = await ensureProviderPayment({
          chargeId: result.chargeId,
          locale: localeOf(c),
        }));
      }
      return c.json({ ...result, redirectUrl });
    },
  );
