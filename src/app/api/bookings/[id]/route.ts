import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError, BookingError, rateLimit, centsToDollars } from "@/lib/api-helpers"; // [B17] hoisted class
import { requireUser } from "@/lib/auth";
import { serializeBooking, HOST_SELECT } from "@/lib/serializers";
import { refundForCents } from "@/lib/constants";

// ---------- PATCH /api/bookings/:id (cancel with policy-based refund) ----------
// Three actors may cancel: the guest (policy-based refund), the host of the
// experience, and an admin. Host/admin cancellations always refund in full.
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await params;
    // [R5-D-4] last unthrottled guest write: cancel/retry loops burned SQLite
    // write locks and re-ran refund math at wire speed
    const rl = rateLimit(`bkg-cancel:${user.id}`, 10, 60_000);
    if (!rl.allowed)
      return fail(`Too many cancellations. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const body = await req.json().catch(() => ({}));
    const reason = typeof body?.reason === "string" ? body.reason.slice(0, 300) : null;

    const booking = await db.booking.findUnique({
      where: { id },
      include: { experience: true, slot: true, payment: true },
    });
    if (!booking) return fail("Booking not found", 404);

    const isGuest = booking.guestId === user.id;
    const isHost = booking.hostId === user.id;
    const isAdmin = user.role === "ADMIN";
    if (!isGuest && !isHost && !isAdmin)
      return fail("Not allowed", 403);
    if (booking.status !== "CONFIRMED")
      return fail(
        booking.status === "CANCELLED" ? "This booking is already cancelled" : "Completed bookings cannot be cancelled",
        409
      );
    // Round-4 audit [A-F8]: the started-slot guard previously applied to guests
    // only: with the auto-complete job delayed (runner down or a large
    // backlog), a host/admin could cancel an already-delivered, still-CONFIRMED
    // booking for a full refund, restore spots on a past slot, and never
    // accrue earnings. Post-start lifecycle now belongs exclusively to the
    // auto-complete job and the moderation paths (which target future slots).
    if (booking.slot.startAt.getTime() <= Date.now())
      return fail("This experience has already started; cancellations are no longer possible", 409);

    // refund policy: guest → time-based policy; host/admin → always full refund
    // [T2] integer cents; refundForCents mirrors the legacy dollar rounding
    const refundCents = isGuest
      ? refundForCents(booking.totalCents, booking.serviceFeeCents, booking.slot.startAt)
      : booking.totalCents;
    // [B-9] a party-size amendment may already have refunded part of the
    // payment (amend route); the refund ledger below ACCUMULATES on top of it
    const priorRefundCents = booking.payment?.refundCents ?? 0;

    let cancelReason: string | null;
    if (isAdmin) cancelReason = reason ?? "Cancelled by admin";
    else if (isHost) cancelReason = reason ?? "Cancelled by host";
    else cancelReason = reason;

    await db.$transaction(async (tx) => {
      // ---------- re-read inside the tx [R39-W1] ----------
      // The snapshot above (guests/totalCents/refund math/priorRefundCents)
      // was read outside the tx: an amendment committing in the read→tx window
      // keeps status CONFIRMED, so a status-only guard cannot detect it and
      // the writes below would use stale seats, stale refund math, and a
      // stale refund ledger. SQLite serializes writers inside the tx, so
      // this re-read is exact: any drift → refuse with a 409.
      const fresh = await tx.booking.findUnique({
        where: { id },
        include: { experience: true, slot: true, payment: true },
      });
      if (!fresh || fresh.status !== "CONFIRMED")
        throw new BookingError("This booking was just cancelled or completed", 409);
      if (
        fresh.guests !== booking.guests ||
        fresh.totalCents !== booking.totalCents ||
        (fresh.payment?.refundCents ?? 0) !== priorRefundCents
      )
        throw new BookingError("This booking was just amended; review the current state and try again", 409);

      // ---------- concurrency guard: only one cancellation can win ----------
      const cancelled = await tx.booking.updateMany({
        where: { id, status: "CONFIRMED" },
        data: {
          status: "CANCELLED",
          // [B-9] accumulate: pre-existing amendment refunds must survive —
          // a booking can only cancel once (guard above), so for legacy flows
          // (refundCents starts at 0) increment is identical to overwrite
          refundCents: { increment: refundCents },
          cancelledAt: new Date(),
          cancelReason,
        },
      });
      if (cancelled.count === 0)
        throw new BookingError("This booking was just cancelled", 409);

      // refund > 0 moves the payment; a zero refund keeps it PAID
      // [T2] refund-vs-total is an exact INTEGER comparison now: the legacy
      // float >= could misclassify on representation error; cents cannot.
      // [B-9] cumulative refunds (amendment + cancellation) decide the status
      if (booking.payment && refundCents > 0) {
        await tx.payment.update({
          where: { id: booking.payment.id },
          data: {
            status: priorRefundCents + refundCents >= booking.totalCents ? "REFUNDED" : "PARTIALLY_REFUNDED",
            refundCents: { increment: refundCents },
          },
        });
      }

      // release spots back (skip slots that were cancelled themselves:
      // their counters are frozen and must not resurrect)
      if (booking.slot.status !== "CANCELLED") {
        // [B11][D1-10][R5-B-3] clamped restore mirroring lib/moderation.ts:
        // a plain clamped write inside the transaction. The previous
        // optimistic-guarded updateMany never checked its count, so a
        // concurrent booking between the read and the write silently no-op'd
        // and permanently lost the released spots. SQLite serializes writers
        // inside the tx, so the blind clamped update is exact here.
        const slot = await tx.availability.findUnique({ where: { id: booking.slot.id } });
        if (slot && slot.status !== "CANCELLED") {
          await tx.availability.update({
            where: { id: slot.id },
            data: {
              spotsLeft: Math.min(slot.spotsTotal, slot.spotsLeft + booking.guests),
              ...(slot.status === "FULL" ? { status: "OPEN" } : {}),
            },
          });
        }
      }

      // [QG-3] gt:0 guard: parity with lib/moderation.ts; decrement only fires
      // once per booking (guarded above by the conditional cancel transition),
      // so this can never double-decrement.
      await tx.experience.update({
        where: { id: booking.experienceId, bookingCount: { gt: 0 } },
        data: { bookingCount: { decrement: 1 } },
      });

      // notify both parties, worded for the acting role (amounts in wire dollars)
      const refundDollars = centsToDollars(refundCents).toFixed(2);
      const guestBody = isAdmin
        ? `Your booking for "${booking.experience.title}" was cancelled by VYBE admin; full refund of $${refundDollars} issued.`
        : isHost
          ? `Your booking for "${booking.experience.title}" was cancelled by the host; full refund of $${refundDollars} issued.`
          : `${booking.experience.title} cancelled. ${refundCents > 0 ? `A refund of $${refundDollars} is on its way to your card.` : "Per policy, this cancellation is non-refundable."}`;
      const hostBody = isAdmin
        ? `Booking ${booking.code} for "${booking.experience.title}" was cancelled by VYBE admin. Full refund issued to the guest.`
        : isHost
          ? `You cancelled booking ${booking.code} for "${booking.experience.title}". Full refund issued to the guest.`
          : `${user.name} cancelled ${booking.guests} spot(s) for "${booking.experience.title}".`;

      await tx.notification.createMany({
        data: [
          {
            userId: booking.guestId,
            type: "BOOKING_CANCELED",
            title: "Booking cancelled",
            body: guestBody,
            link: "/trips", // [A4-8]
          },
          {
            userId: booking.hostId,
            type: "BOOKING_CANCELED",
            title: "Booking cancelled",
            body: hostBody,
            link: "/host", // [R5-A-3] host leg lands on the host dashboard, not the guest /trips view
          },
        ],
      });
    });

    const updated = await db.booking.findUnique({
      where: { id },
      include: { experience: true, slot: true, host: { select: HOST_SELECT }, payment: true, review: true },
    });
    if (!updated) return fail("Booking not found", 404);
    return ok(serializeBooking(updated));
  } catch (e) {
    if (e instanceof BookingError) return fail(e.message, e.status);
    return handleError(e);
  }
}

// ---------- GET single booking ----------
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const booking = await db.booking.findUnique({
      where: { id },
      include: { experience: true, slot: true, host: { select: HOST_SELECT }, payment: true, review: true },
    });
    if (!booking) return fail("Booking not found", 404);
    if (booking.guestId !== user.id && booking.hostId !== user.id && user.role !== "ADMIN")
      return fail("Not allowed", 403);
    return ok(serializeBooking(booking));
  } catch (e) {
    return handleError(e);
  }
}
