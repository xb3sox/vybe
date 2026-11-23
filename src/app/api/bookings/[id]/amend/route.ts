import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ok, fail, handleError, BookingError, rateLimit, centsToDollars } from "@/lib/api-helpers"; // [B17] hoisted class
import { requireUser } from "@/lib/auth";
import { serializeBooking, HOST_SELECT } from "@/lib/serializers";
import { serviceFeeCents } from "@/lib/constants";

// ---------- POST /api/bookings/:id/amend (B-9 guest-count amendment) ----------
// [B-9] bookings were immutable post-booking (PATCH = cancel only). This route
// amends the party size of a CONFIRMED, not-yet-started booking and settles the
// money delta in the same transaction:
//   increase → charge the difference (payment.amountCents += delta, stays PAID)
//   decrease → refund the difference (payment + booking refundCents accumulate,
//              payment flips PARTIALLY_REFUNDED)
// Target-state semantics ("set the party to N", not "add N") make repeats
// naturally idempotent: a replay converges on the same state with a zero delta,
// so no idempotency-key column is needed here.
// Who may amend: the guest (their party, their card) and an admin (support
// desk). Hosts cannot resize a guest's party — they express capacity through
// slot management instead (actor split mirrors the cancel route minus host).
const amendSchema = z.object({ guests: z.number().int().min(1) });

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await params;
    // [B-9] same throttle shape as the cancel route (bkg-cancel): amendment
    // retries and stepper taps must not burn SQLite write locks at wire speed
    const rl = rateLimit(`bkg-amend:${user.id}`, 10, 60_000);
    if (!rl.allowed)
      return fail(`Too many amendments. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });

    const body = await req.json().catch(() => ({}));
    const parsed = amendSchema.safeParse(body);
    if (!parsed.success)
      return fail("guests must be a whole number of at least 1", 422);
    const newGuests = parsed.data.guests;

    const booking = await db.booking.findUnique({
      where: { id },
      include: { experience: true, slot: true, payment: true },
    });
    if (!booking) return fail("Booking not found", 404);

    const isGuest = booking.guestId === user.id;
    const isAdmin = user.role === "ADMIN";
    if (!isGuest && !isAdmin) return fail("Not allowed", 403);
    if (booking.status !== "CONFIRMED")
      return fail(
        booking.status === "CANCELLED"
          ? "This booking is already cancelled"
          : "Completed bookings cannot be amended",
        409
      );
    // legacy rows can predate the slot linkage — there is no date to amend
    // against and no seats to move (booking.slot is non-null per schema, so
    // this is a pure runtime defense)
    if (!booking.slot)
      return fail("This booking has no scheduled date; the party size can no longer be changed", 409);
    // [A-F8 parity] post-start lifecycle belongs to the auto-complete job and
    // moderation only — same cutoff as the cancel route
    if (booking.slot.startAt.getTime() <= Date.now())
      return fail("This experience has already started; the party size can no longer be changed", 409);
    // a host-cancelled slot freezes its counters (cancel route skips
    // resurrection for them); guard the auto-cancel backlog window too
    if (booking.slot.status === "CANCELLED")
      return fail("This date was cancelled by the host; the party size can no longer be changed", 409);

    if (newGuests < booking.experience.minGuests)
      return fail(`This experience requires at least ${booking.experience.minGuests} guests`, 422);
    if (newGuests > booking.experience.maxGuests)
      return fail(`This experience is capped at ${booking.experience.maxGuests} guests`, 422);

    const deltaGuests = newGuests - booking.guests;

    // no-op replay (same party size): converge on the current state with zero
    // movement — the natural-idempotency property described above
    if (deltaGuests === 0) {
      const current = await db.booking.findUnique({
        where: { id },
        include: { experience: true, slot: true, host: { select: HOST_SELECT }, payment: true, review: true },
      });
      if (!current) return fail("Booking not found", 404);
      return ok(serializeBooking(current));
    }

    // [T2] integer-cents delta math — identical rounding to the create path:
    // subtotal exact, fee = round(subtotal × rate), total = subtotal + fee
    const newSubtotalCents = booking.unitPriceCents * newGuests;
    const newFeeCents = serviceFeeCents(newSubtotalCents);
    const newTotalCents = newSubtotalCents + newFeeCents;
    const deltaCents = newTotalCents - booking.totalCents;

    if (!booking.payment)
      throw new BookingError("Payment record missing for this booking", 409);
    // hoisted so the non-null narrowing survives into the tx closure
    const payment = booking.payment;
    const slot = booking.slot;

    await db.$transaction(async (tx) => {
      // ---------- 0. re-read inside the tx [R39-W1] ----------
      // The snapshot above was read outside the tx: a concurrent amendment
      // (second tab/device) keeps status CONFIRMED, so a status-only guard
      // cannot detect it and the delta math below would double-settle against
      // a stale total. SQLite serializes writers inside the tx, so this
      // re-read is exact: any drift between the snapshot and now → refuse with
      // a 409 telling the actor to review the current state.
      const fresh = await tx.booking.findUnique({
        where: { id },
        include: { experience: true, slot: true, payment: true },
      });
      if (!fresh || fresh.status !== "CONFIRMED")
        throw new BookingError("This booking was just cancelled or completed", 409);
      if (fresh.guests !== booking.guests || fresh.totalCents !== booking.totalCents)
        throw new BookingError("This booking was just amended in another tab; review the current state and try again", 409);

      // ---------- 1. seats first: fail fast on capacity (increase path) ----------
      // conditional decrement closes the same oversell race as booking creation:
      // it only fires while the slot genuinely still has the seats (the
      // booking's own seats are already decremented, so the shared counter is
      // what an increase draws from)
      if (deltaGuests > 0) {
        const seats = await tx.availability.updateMany({
          where: {
            id: slot.id,
            status: "OPEN",
            spotsLeft: { gte: deltaGuests },
          },
          data: { spotsLeft: { decrement: deltaGuests } },
        });
        if (seats.count === 0)
          throw new BookingError(
            `Only ${slot.spotsLeft} spot${slot.spotsLeft === 1 ? "" : "s"} left on this date; try a smaller party or another date`,
            409
          );
        // [R39-W2] FULL parity with the create path (bookings/route.ts): an
        // increase can empty the slot — flip it so it stops being listed as
        // "0 spots left" and vanishes from the picker instead
        const maybeFull = await tx.availability.findUnique({ where: { id: slot.id } });
        if (maybeFull && maybeFull.status === "OPEN" && maybeFull.spotsLeft === 0)
          await tx.availability.update({ where: { id: slot.id }, data: { status: "FULL" } });
      }

      // ---------- 2. booking row: only one amendment (or concurrent cancel) wins ----------
      const amended = await tx.booking.updateMany({
        where: { id, status: "CONFIRMED" },
        data: {
          guests: newGuests,
          subtotalCents: newSubtotalCents,
          serviceFeeCents: newFeeCents,
          totalCents: newTotalCents,
        },
      });
      if (amended.count === 0)
        throw new BookingError("This booking was just cancelled or completed", 409);

      // ---------- 3. money delta on the same payment record ----------
      if (deltaCents > 0) {
        // increase: the guest pays the difference (sandbox PSP — the charge
        // lands on the same payment row; status stays PAID)
        await tx.payment.update({
          where: { id: payment.id },
          data: { amountCents: { increment: deltaCents } },
        });
      } else {
        // decrease: the difference goes back; refundCents accumulates so a
        // later cancellation refunds on top of it (see the cancel route)
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            refundCents: { increment: -deltaCents },
            status: "PARTIALLY_REFUNDED",
          },
        });
        await tx.booking.update({
          where: { id },
          data: { refundCents: { increment: -deltaCents } },
        });
      }

      // ---------- 4. release the freed seats (decrease path) ----------
      // clamped restore + FULL→OPEN reopen, mirroring the cancel route:
      // SQLite serializes writers inside the tx, so the blind clamped update
      // is exact here
      if (deltaGuests < 0) {
        const freshSlot = await tx.availability.findUnique({ where: { id: slot.id } });
        if (freshSlot && freshSlot.status !== "CANCELLED") {
          await tx.availability.update({
            where: { id: freshSlot.id },
            data: {
              spotsLeft: Math.min(freshSlot.spotsTotal, freshSlot.spotsLeft - deltaGuests),
              ...(freshSlot.status === "FULL" ? { status: "OPEN" } : {}),
            },
          });
        }
      }

      // ---------- 5. notify both parties (amounts in wire dollars) ----------
      // [R39-W5] UTC-pinned like the reminder copy: the body must not flip a
      // day depending on the server's TZ
      const dateStr = slot.startAt.toLocaleDateString("en-US", {
        timeZone: "UTC",
        month: "long",
        day: "numeric",
        year: "numeric",
      });
      const newTotalDollars = centsToDollars(newTotalCents).toFixed(2);
      const guestBody =
        deltaCents > 0
          ? `Your party for "${booking.experience.title}" on ${dateStr} is now ${newGuests} ${newGuests === 1 ? "guest" : "guests"}; an additional $${centsToDollars(deltaCents).toFixed(2)} was charged to your card. New total: $${newTotalDollars}.`
          : `Your party for "${booking.experience.title}" on ${dateStr} is now ${newGuests} ${newGuests === 1 ? "guest" : "guests"}; a refund of $${centsToDollars(-deltaCents).toFixed(2)} is on its way to your card. New total: $${newTotalDollars}.`;
      const actor = isGuest ? user.name : "A VYBE admin";
      const hostBody = `${actor} changed the party for booking ${booking.code} ("${booking.experience.title}", ${dateStr}) to ${newGuests} ${newGuests === 1 ? "guest" : "guests"}.`;

      await tx.notification.createMany({
        data: [
          {
            userId: booking.guestId,
            type: "BOOKING_AMENDED",
            title: "Booking updated",
            body: guestBody,
            link: "/trips", // [A4-8] guest leg lands on the trips view
          },
          {
            userId: booking.hostId,
            type: "BOOKING_AMENDED",
            title: "Booking updated",
            body: hostBody,
            link: "/host", // [R5-A-3] host leg lands on the host dashboard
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
