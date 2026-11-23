import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError, BookingError, rateLimit, centsToDollars } from "@/lib/api-helpers"; // [B17] hoisted class
import { requireUser } from "@/lib/auth";
import { serializeBooking, HOST_SELECT } from "@/lib/serializers";
import { HOST_SHARE_RATE } from "@/lib/constants";
import { formatSlotTimeUTC } from "@/lib/time-format";

// ---------- POST /api/bookings/:id/complete (B-7 host check-in / no-show) ----------
// [B-7] bookings only reached COMPLETED through the auto-complete jobs tick
// (src/lib/jobs.ts autoCompleteBookings) once startAt + durationMins had passed.
// The host had no way to close a session themselves — a check-in at the venue,
// or a guest who never showed, waited out the tick. This route gives the host
// (and, symmetric with the cancel route, an admin) a manual mark-completed
// action with the SAME transition semantics the job uses, so money, reviews
// and notifications behave identically whichever path fires:
//
// Window — the exact complement of the cancel route's [A-F8] started-slot
// guard: cancellations close and check-in opens at startAt. There is no upper
// bound: after the slot ends a still-CONFIRMED booking is exactly the state
// the tick would close, so closing it early by hand is legitimate (a tick
// delayed behind a backlog must not lock the host out). A no-show is closed
// the same way — "no-show ≡ completed today": VYBE has no separate no-show
// state by design, the host simply marks the booking completed on the day.
//
// Concurrency — the job and this route race on the SAME conditional
// updateMany({ where: { id, status: "CONFIRMED" } }): whoever wins flips the
// row, the loser sees count === 0 and refuses with 409, so notifications fire
// exactly once either way (the job's own count === 0 branch returns silently).
//
// Bookkeeping — completion releases no seats, refunds nothing and decrements
// no counters (cancel-only concerns): the tx is the conditional status flip
// plus the job's notification pair (guest review prompt + host earnings note).
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await params;
    // [B-7] same throttle shape as the cancel (bkg-cancel) and amend
    // (bkg-amend) routes: manual retries must not burn SQLite write locks
    const rl = rateLimit(`bkg-complete:${user.id}`, 10, 60_000);
    if (!rl.allowed)
      return fail(`Too many requests. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });

    const booking = await db.booking.findUnique({
      where: { id },
      include: { experience: true, slot: true, payment: true },
    });
    if (!booking) return fail("Booking not found", 404);

    const isHost = booking.hostId === user.id;
    const isAdmin = user.role === "ADMIN";
    // host-side check-in by design: the guest cannot close their own booking
    // (an unstarted session is cancelled, not completed) — actor split mirrors
    // the cancel route minus the guest leg
    if (!isHost && !isAdmin) return fail("Not allowed", 403);
    if (booking.status !== "CONFIRMED")
      return fail(
        booking.status === "CANCELLED"
          ? "This booking is already cancelled"
          : "This booking is already completed",
        409
      );
    // legacy rows can predate the slot linkage — there is no session to check
    // in against (booking.slot is non-null per schema, pure runtime defense,
    // mirrors the amend route)
    if (!booking.slot)
      return fail("This booking has no scheduled date; it can no longer be completed by hand", 409);
    // [B-7] the window opens at slot start — check-in before the session
    // begins is not a completion, it is a cancellation (route above)
    if (booking.slot.startAt.getTime() > Date.now())
      return fail("This experience hasn't started yet; check-in opens when the session begins", 409);

    await db.$transaction(async (tx) => {
      // ---------- re-read inside the tx [R39-W1 pattern] ----------
      // The snapshot above was read outside the tx: a concurrent
      // cancellation or completion keeps its own transition guarded below,
      // but SQLite serializes writers inside the tx, so this re-read makes
      // the guard exact instead of advisory.
      const fresh = await tx.booking.findUnique({
        where: { id },
        include: { experience: true, slot: true, payment: true },
      });
      if (!fresh || fresh.status !== "CONFIRMED")
        throw new BookingError("This booking was just cancelled or completed", 409);

      // ---------- only one completion can win (job vs manual race) ----------
      const done = await tx.booking.updateMany({
        where: { id, status: "CONFIRMED" },
        data: { status: "COMPLETED" },
      });
      if (done.count === 0)
        throw new BookingError("This booking was just cancelled or completed", 409);

      // ---------- the job's notification pair, verbatim semantics ----------
      // [A-F6/T2] the host leg announces the PER-BOOKING rounded share
      // (Math.round(totalCents × rate)) while the payout balance aggregates
      // Σ(totalCents) × rate and rounds once — the "≈" keeps the wording
      // honest without changing the balance math.
      // [R40-W3] hostShare reads the IN-TX re-read (fresh), not the outer
      // snapshot — the re-read is the whole point of the [R39-W1] pattern: a
      // long-queued amendment landing in the read→tx window would otherwise
      // drift the announced share against the settled total
      const hostShare = Math.round(fresh.totalCents * HOST_SHARE_RATE);
      await tx.notification.createMany({
        data: [
          {
            userId: booking.guestId,
            type: "COMPLETION",
            title: "How was it?",
            body: `"${booking.experience.title}" (${formatSlotTimeUTC(booking.slot.startAt)}) is complete. Leave a review for the host and other explorers.`,
            link: `/trips?review=${booking.id}`,
          },
          {
            userId: booking.hostId,
            type: "COMPLETION",
            title: "Experience completed",
            body: `"${booking.experience.title}" completed (${formatSlotTimeUTC(booking.slot.startAt)}). ≈$${centsToDollars(hostShare).toFixed(2)} added to your balance.`,
            // [R30-4] the host leg deep-links into /host, not a dead end
            link: "/host",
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
