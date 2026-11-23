import { NextRequest, NextResponse } from "next/server";
import { Prisma, Booking } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  ok,
  fail,
  handleError,
  rateLimit,
  bookingCode,
  transactionId,
  intParam,
  BookingError, // [B17][A1-9] hoisted into lib/api-helpers
} from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";
import { serializeBooking, HOST_SELECT } from "@/lib/serializers";
import { formatSlotTimeUTC } from "@/lib/time-format";
import { serviceFeeCents } from "@/lib/constants";

// ---------- GET my bookings (as guest) ----------
// [B-15/R51] keyset pagination: the optional `cursor` param ("<createdAtISO>|<id>"
// of the last row the client holds — exactly the orderBy pair below, so pages
// stay gapless across concurrent inserts) appends the next 100 older rows; the
// response gains `nextCursor` (null when exhausted) ADDITIVELY. `data`/`total`/
// `hasMore` and the default no-cursor page-1 call are byte-identical, so the
// page-param tests and every existing consumer keep passing.
export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const sp = req.nextUrl.searchParams;
    const filter = sp.get("filter"); // upcoming | completed | cancelled (validated below)
    const page = intParam(sp, "page", 1, 1, 1000); // [A1-10] optional pagination
    const cursorRaw = sp.get("cursor"); // [B-15/R51] keyset cursor

    if (filter && !["upcoming", "completed", "cancelled", "all"].includes(filter))
      return fail("filter must be one of: upcoming, completed, cancelled, all", 422);

    // [R35-F6] typed filter bag (was Record<string, unknown>): a typo in a
    // filter key is now a compile error, not a silent no-op.
    const where: Prisma.BookingWhereInput = { guestId: user.id };
    if (filter === "upcoming")
      where.status = "CONFIRMED";
    else if (filter === "completed")
      where.status = "COMPLETED";
    else if (filter === "cancelled") where.status = "CANCELLED";

    // [B-15/R51] decode + validate the opaque cursor; garbage → 422 like any
    // other malformed param (never a silent empty page)
    let cursor: { createdAt: Date; id: string } | null = null;
    if (cursorRaw) {
      const sep = cursorRaw.indexOf("|");
      const createdAt = sep > 0 ? new Date(cursorRaw.slice(0, sep)) : null;
      const id = sep > 0 ? cursorRaw.slice(sep + 1) : "";
      if (!id || !createdAt || Number.isNaN(createdAt.getTime()))
        return fail("Invalid cursor", 422);
      cursor = { createdAt, id };
    }

    const bookings = await db.booking.findMany({
      // [B-15/R51] strict keyset where: older than the cursor row, or tied on
      // createdAt with a lower id — mirrors the orderBy pair below exactly
      where: cursor
        ? {
            ...where,
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }
        : where,
      include: {
        experience: true,
        slot: true,
        host: { select: HOST_SELECT },
        review: true,
        payment: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], // [R5-B-2] unique tiebreaker for stable skip-pagination
      // cursor pages fetch take+1 so one peek row flags "more exist" without
      // a second query (conversations [B2] pattern); page requests keep the
      // exact take:100/skip arithmetic the tests pin
      take: cursor ? 101 : 100,
      skip: cursor ? undefined : (page - 1) * 100,
    });

    // [B15][A1-14] exact total for the current filter: the page above is
    // capped at 100 rows, so the client can only infer "has more" from this
    const total = await db.booking.count({ where });

    // [B15][A1-10] Round-4 audit [B-F4]: the previous in-memory CONFIRMED-first
    // re-sort ran AFTER skip/take pagination, so ordering was only valid within
    // a page (a CONFIRMED booking on page 2 could rank above page 1 rows).
    // The client (TripsView) already groups rows into status tabs, and
    // createdAt:desc IS the pagination key, so the DB order is used as-is.
    const hasMoreByPeek = bookings.length > 100;
    const list = hasMoreByPeek ? bookings.slice(0, 100) : bookings;

    // [B15] ADDITIVE pagination metadata: `data` remains the booking array the
    // client and tests already read; `total`/`hasMore` travel beside it in the
    // envelope root so no existing consumer can break — page requests keep the
    // offset arithmetic (tests pin it), cursor pages derive it from the peek row.
    const hasMore = cursor ? hasMoreByPeek : page * 100 < total;
    const last = list.length > 0 ? list[list.length - 1] : null;
    return NextResponse.json({
      ok: true,
      data: list.map(serializeBooking),
      total,
      hasMore,
      // [B-15/R51] echo back for the next ?cursor= call; null when exhausted
      nextCursor: hasMore && last ? `${last.createdAt.toISOString()}|${last.id}` : null,
    });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- POST create booking (transactional, idempotent) ----------
const cardSchema = z.object({
  // [D-F7] bound the raw (pre-transform) string: without .max, a chunked request
  // could allocate an arbitrarily large string before the Luhn regex rejects it.
  number: z.string().max(32).transform((s) => s.replace(/\s+/g, "")),
  name: z.string().trim().min(2).max(80),
  expiry: z.string().regex(/^(0[1-9]|1[0-2])\/\d{2}$/, "Use MM/YY"),
  cvc: z.string().regex(/^\d{3,4}$/, "Invalid CVC"),
});

const bookSchema = z.object({
  experienceId: z.string().min(1),
  slotId: z.string().min(1),
  guests: z.number().int().min(1).max(50),
  card: cardSchema,
  idempotencyKey: z.string().min(8).max(64),
});

function luhnValid(num: string): boolean {
  if (!/^\d{13,19}$/.test(num)) return false;
  let sum = 0;
  let alt = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = parseInt(num[i], 10);
    if (alt) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function cardBrand(num: string): string {
  if (/^4/.test(num)) return "Visa";
  if (/^5[1-5]/.test(num) || /^2[2-7]/.test(num)) return "Mastercard";
  if (/^3[47]/.test(num)) return "Amex";
  if (/^6/.test(num)) return "Discover";
  return "Card";
}

export async function POST(req: NextRequest) {
  // captured for the idempotency-race handler in the catch block below
  let idemKey = "";
  let bookerId = "";
  let replayInput: { slotId: string; guests: number } | null = null;
  try {
    const user = await requireUser();
    bookerId = user.id;
    const rl = rateLimit(`book:${user.id}`, 12, 60_000);
    if (!rl.allowed)
      return fail(`Too many booking attempts. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const input = bookSchema.parse(await req.json());
    idemKey = input.idempotencyKey;
    replayInput = { slotId: input.slotId, guests: input.guests };

    // ---- idempotency: same key returns the same booking (scoped to this user) ----
    const existing = await db.booking.findFirst({
      where: { idempotencyKey: input.idempotencyKey, guestId: user.id },
      include: {
        experience: true,
        slot: true,
        host: { select: HOST_SELECT },
        payment: true,
        review: true,
      },
    });
    if (existing) {
      // replay must match the original slot + party size, otherwise surface a conflict
      if (existing.availabilityId !== input.slotId || existing.guests !== input.guests)
        return fail("This idempotency key was already used with different booking details", 409);
      return ok(serializeBooking(existing), 200);
    }

    // ---- validate card (VYBE Pay sandbox processor) ----
    if (!luhnValid(input.card.number))
      return fail("Card number failed validation. Try 4242 4242 4242 4242", 402);
    const [mm, yy] = input.card.expiry.split("/").map(Number);
    // [B12] UTC month end, compared in epoch-ms: the old
    // new Date(2000+yy, mm, 0) used the server's LOCAL midnight, so hosts in
    // non-UTC timezones rejected still-valid cards near month edges.
    // mm is 1-based → Date.UTC(year, mm, 1) is the first ms of the NEXT month;
    // minus 1ms is the last instant of the expiry month.
    const utcMonthEnd = Date.UTC(2000 + yy, mm, 1) - 1;
    if (utcMonthEnd < new Date().setUTCHours(0, 0, 0, 0))
      return fail("This card has expired", 402);

    // ---- atomic booking transaction ----
    const result = await db.$transaction(
      async (tx) => {
        const exp = await tx.experience.findUnique({
          where: { id: input.experienceId },
        });
        if (!exp || exp.status !== "APPROVED")
          throw new BookingError("This experience is no longer available", 404);
        if (exp.hostId === user.id)
          throw new BookingError("You can't book your own experience", 403);
        if (input.guests < exp.minGuests)
          throw new BookingError(
            `This experience requires at least ${exp.minGuests} guests`,
            422
          );

        const slot = await tx.availability.findUnique({
          where: { id: input.slotId },
        });
        if (!slot || slot.experienceId !== exp.id)
          throw new BookingError("This time slot is no longer available", 404);
        if (slot.status !== "OPEN")
          throw new BookingError("This time slot is sold out", 409);
        if (slot.startAt.getTime() < Date.now())
          throw new BookingError("This time slot has already started", 409);
        if (slot.spotsLeft < input.guests)
          throw new BookingError(
            `Only ${slot.spotsLeft} spot${slot.spotsLeft === 1 ? "" : "s"} left`,
            409
          );
        if (input.guests > exp.maxGuests)
          throw new BookingError(`Max ${exp.maxGuests} guests per booking`, 409);

        // [R30-8] duplicate-booking guard: the per-mount idempotency key only
        // covers retries inside one checkout; a user who reopens the modal (or
        // re-books after an abandoned attempt) gets a FRESH key and could
        // mint a second CONFIRMED booking on the same slot. A live CONFIRMED
        // booking on the same slot + guest means this is a re-buy, not an
        // accident of the network — point them at their existing booking.
        const dupe = await tx.booking.findFirst({
          where: {
            guestId: user.id,
            availabilityId: slot.id,
            status: "CONFIRMED",
          },
          select: { code: true },
        });
        if (dupe)
          throw new BookingError(
            `You already have a confirmed booking for this time (code ${dupe.code}). Open My trips to manage it.`,
            409
          );

        // ---------- concurrency guard: conditional decrement ----------
        const decremented = await tx.availability.updateMany({
          where: { id: slot.id, spotsLeft: { gte: input.guests }, status: "OPEN" },
          data: { spotsLeft: { decrement: input.guests } },
        });
        if (decremented.count === 0)
          throw new BookingError("Someone just booked the last spots; try another slot", 409);

        // flip to FULL only if the post-decrement counter really hit zero
        // (re-reads the fresh counter instead of the stale pre-transaction snapshot)
        await tx.availability.updateMany({
          where: { id: slot.id, spotsLeft: { lte: 0 } },
          data: { status: "FULL" },
        });

        // ---------- pricing ----------
        // [T2] integer-cents math, per-term rounding preserved exactly:
        // steps 1 and 3 are exact in cents; only the fee rounds (once).
        const unitPriceCents = exp.priceCents;               // snapshot
        const subtotalCents = unitPriceCents * input.guests; // exact
        const serviceFee = serviceFeeCents(subtotalCents);   // Math.round(subtotalCents * 0.12)
        const total = subtotalCents + serviceFee;            // exact

        // ---------- payment (VYBE Pay sandbox) ----------
        // booking codes are unique: retry a rare collision with a fresh code
        let booking: Booking | undefined;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            booking = await tx.booking.create({
              data: {
                code: bookingCode(),
                guestId: user.id,
                hostId: exp.hostId,
                experienceId: exp.id,
                availabilityId: slot.id,
                guests: input.guests,
                unitPriceCents,
                subtotalCents,
                serviceFeeCents: serviceFee,
                totalCents: total,
                status: "CONFIRMED",
                idempotencyKey: input.idempotencyKey,
              },
            });
            break;
          } catch (err) {
            const isCodeCollision =
              err instanceof Prisma.PrismaClientKnownRequestError &&
              err.code === "P2002" &&
              String(err.meta?.target ?? "").includes("code");
            if (!isCodeCollision || attempt === 2) throw err;
            // else: retry with a fresh code
          }
        }
        if (!booking)
          throw new BookingError("Could not allocate a booking code", 500);

        await tx.payment.create({
          data: {
            bookingId: booking.id,
            userId: user.id,
            amountCents: total,
            method: "CARD",
            cardBrand: cardBrand(input.card.number),
            cardLast4: input.card.number.slice(-4),
            transactionId: transactionId(),
            status: "PAID",
          },
        });

        await tx.experience.update({
          where: { id: exp.id },
          data: { bookingCount: { increment: 1 }, popularity: { increment: 5 } },
        });

        await tx.notification.createMany({
          data: [
            {
              userId: user.id,
              type: "BOOKING_CONFIRMED",
              title: "You're going!",
              body: `Booking ${booking.code} confirmed for "${exp.title}" on ${formatSlotTimeUTC(slot.startAt)}`,
              link: "/trips", // [A4-8]
            },
            {
              userId: exp.hostId,
              type: "NEW_BOOKING",
              title: "New booking received",
              body: `${user.name} booked ${input.guests} spot${input.guests > 1 ? "s" : ""} for "${exp.title}" on ${formatSlotTimeUTC(slot.startAt)}`,
              link: "/host", // [A4-8]
            },
          ],
        });

        return booking;
      },
      { timeout: 15000 }
    );

    const full = await db.booking.findUnique({
      where: { id: result.id },
      include: { experience: true, slot: true, host: { select: HOST_SELECT }, payment: true, review: true },
    });
    if (!full) return fail("Booking not found", 404);
    return ok(serializeBooking(full), 201);
  } catch (e) {
    // race: two identical requests created the booking concurrently → return the winner's booking
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === "P2002" &&
      String(e.meta?.target ?? "").includes("idempotencyKey") &&
      idemKey && bookerId
    ) {
      const replay = await db.booking.findFirst({
        where: { idempotencyKey: idemKey },
        include: { experience: true, slot: true, host: { select: HOST_SELECT }, payment: true, review: true },
      });
      // winner belongs to this user AND matches the retried payload → safe replay
      if (replay && replay.guestId === bookerId && replay.availabilityId === replayInput?.slotId && replay.guests === replayInput?.guests)
        return ok(serializeBooking(replay), 200);
      // key owned by someone else, or replay payload differs → explicit conflict (not a 500)
      return fail("This idempotency key is already in use with different booking details", 409);
    }
    if (e instanceof BookingError) return fail(e.message, e.status);
    return handleError(e);
  }
}
