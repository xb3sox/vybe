import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";
import { cancelAvailabilitySlot } from "@/lib/moderation";

// [R35-F5] REST-semantics note: the [id] path param means EXPERIENCE id in
// GET/POST (list/create slots for the experience) but SLOT id in DELETE/PATCH
// (cancel/edit a slot). The client contract matches (HostDashboard passes
// slotId for the mutations); documented so a future consumer doesn't guess
// wrong. A route split is the long-term fix (deferred — non-minimal).

function slotDto(s: { id: string; startAt: Date; spotsTotal: number; spotsLeft: number; status: string }) {
  return {
    id: s.id,
    startAt: s.startAt.toISOString(),
    spotsTotal: s.spotsTotal,
    spotsLeft: s.spotsLeft,
    status: s.status,
  };
}

// ---------- GET slots for an experience ----------
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    // [B5][S1-5/A1-8] mirror the detail route's visibility mask [A1-16]:
    // non-APPROVED listings are only visible to their host or an admin
    // (same 404, same message) — otherwise availability leaks hidden listings
    const experience = await db.experience.findUnique({
      where: { id },
      select: { id: true, hostId: true, status: true },
    });
    if (!experience) return fail("Experience not found", 404);
    const { getSessionUser } = await import("@/lib/auth");
    const viewer = await getSessionUser();
    if (experience.status !== "APPROVED") {
      if (!viewer || (viewer.id !== experience.hostId && viewer.role !== "ADMIN"))
        return fail("Experience not found", 404);
    }

    // [R30-11] host/admin viewers (the HostDashboard schedule panel consumers)
    // keep their exact previous 40-slot window; [R62-A/6] the guest-facing
    // window (listing aside + checkout slot pickers) widens from 40 to 120 —
    // the old cap silently hid every upcoming slot past the first 40 on the
    // guest money path while the host could still see and sell the rest.
    const privileged = !!viewer && (viewer.id === experience.hostId || viewer.role === "ADMIN");
    const slots = await db.availability.findMany({
      where: {
        experienceId: id,
        status: "OPEN",
        startAt: { gte: new Date() },
      },
      orderBy: { startAt: "asc" },
      take: privileged ? 40 : 120,
    });

    // [R30-11] host/admin viewers get live booking counts per slot so the
    // schedule panel can offer "cancel date (refunds guests)" instead of a
    // delete that 409s. Public checkout consumers ignore the extra field.
    let bookingCounts: Map<string, number> | null = null;
    if (privileged) {
      const groups = await db.booking.groupBy({
        by: ["availabilityId"],
        where: {
          availabilityId: { in: slots.map((s) => s.id) },
          status: { not: "CANCELLED" },
        },
        _count: true,
      });
      bookingCounts = new Map(groups.map((g) => [g.availabilityId, g._count]));
    }
    return ok(
      slots.map((s) => ({
        ...slotDto(s),
        bookings: bookingCounts?.get(s.id) ?? 0,
      }))
    );
  } catch (e) {
    return handleError(e);
  }
}

// ---------- POST new slots (host) ----------
const postSchema = z.object({
  slots: z
    .array(
      z.object({
        startAt: z.string().datetime(),
        spotsTotal: z.number().int().min(1).max(50),
      })
    )
    .min(1)
    .max(30),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    // Round-4 audit [B-F7]: unthrottled slot writes let a host loop this
    // endpoint and grow the availability table without bound.
    const rl = rateLimit(`slots:${user.id}`, 30, 60_000);
    if (!rl.allowed)
      return fail(`Too many slot updates. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const { id } = await params;
    const { slots } = postSchema.parse(await req.json());

    const experience = await db.experience.findUnique({ where: { id } });
    if (!experience) return fail("Experience not found", 404);
    if (experience.hostId !== user.id && user.role !== "ADMIN")
      return fail("You can only manage your own listings", 403);

    // Round-4 audit [B-F7]: hard cap on total future slots per listing —
    // 500 is far above any legitimate calendar while keeping the table bounded.
    const futureSlotCount = await db.availability.count({
      where: { experienceId: id, startAt: { gte: new Date() }, status: { not: "CANCELLED" } },
    });
    if (futureSlotCount >= 500)
      return fail("This listing already has the maximum number of upcoming slots", 422);

    // dedupe payload by startAt (last occurrence wins), skip past times
    const byStartAt = new Map<string, { startAt: Date; spotsTotal: number }>();
    for (const s of slots) {
      const startAt = new Date(s.startAt);
      if (startAt.getTime() < Date.now()) continue;
      byStartAt.set(startAt.toISOString(), { startAt, spotsTotal: s.spotsTotal });
    }

    // every submitted slot was in the past → explicit 422 instead of a silent no-op
    if (byStartAt.size === 0) {
      return fail("All time slots must be in the future", 422);
    }

    let created = 0;
    if (byStartAt.size > 0) {
      // SQLite's createMany does not support skipDuplicates, so dedupe against
      // the existing rows first, then batch-insert what's left
      const starts = [...byStartAt.keys()];
      const existingRows = await db.availability.findMany({
        where: { experienceId: id, startAt: { in: starts.map((s) => new Date(s)) } },
        select: { startAt: true },
      });
      const existingKeys = new Set(existingRows.map((r) => r.startAt.toISOString()));
      const fresh = [...byStartAt.values()].filter(
        (s) => !existingKeys.has(s.startAt.toISOString())
      );
      if (fresh.length > 0) {
        try {
          const res = await db.availability.createMany({
            data: fresh.map((s) => ({
              experienceId: id,
              startAt: s.startAt,
              spotsTotal: s.spotsTotal,
              spotsLeft: s.spotsTotal,
            })),
          });
          created = res.count;
        } catch (err) {
          // a concurrent insert raced us on the same (experienceId, startAt)
          if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"))
            throw err;
        }
      }
    }

    // re-fetch the experience's upcoming slot list (same DTO shape as GET)
    const slotList = await db.availability.findMany({
      where: { experienceId: id, status: "OPEN", startAt: { gte: new Date() } },
      orderBy: { startAt: "asc" },
      take: 40,
    });
    return ok({ created, slots: slotList.map(slotDto) });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- DELETE a slot (host, only if no booking history) ----------
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    // [A3-11] the last ownership write on this resource without a budget:
    // sibling POST (~77) and PATCH (~207) share the slots:${user.id} limiter,
    // slot deletes now share it too. The E2E suite issues at most 4 slot
    // writes per host inside any 60s window, well under the 30/min budget.
    const rl = rateLimit(`slots:${user.id}`, 30, 60_000);
    if (!rl.allowed)
      return fail(`Too many slot updates. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const { id } = await params; // slot id
    const slot = await db.availability.findUnique({
      where: { id },
      include: { experience: true },
    });
    if (!slot) return fail("Slot not found", 404);
    if (slot.experience.hostId !== user.id && user.role !== "ADMIN")
      return fail("Not allowed", 403);

    // ANY booking on this slot (any status) blocks deletion — the booking row
    // would otherwise dangle without its slot.
    const bookings = await db.booking.count({
      where: { availabilityId: id },
    });
    if (bookings > 0)
      return fail("Slot has booking history and cannot be deleted", 409);

    try {
      await db.availability.delete({ where: { id } });
    } catch (err) {
      // foreign-key constraint race (a booking appeared between check and delete)
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003")
        return fail("Slot has booking history and cannot be deleted", 409);
      throw err;
    }
    return ok({ deleted: true });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- PATCH — host cancels an entire future slot (Round-4 [A-F7]) ----------
// DELETE is reserved for slots with zero booking history; a slot WITH bookings
// must transition to CANCELLED so every CONFIRMED booking is auto-cancelled
// with a full refund instead of dangling. Body: { action: "cancel" }.
const patchSchema = z.object({ action: z.enum(["cancel"]) });

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    // Round-4 quality gate: sibling POST is limited; slot-cancel transitions
    // are guarded but the write path still deserves a budget.
    const rl = rateLimit(`slots:${user.id}`, 30, 60_000);
    if (!rl.allowed)
      return fail(`Too many slot updates. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const { id } = await params; // slot id
    // validate the action shape (only "cancel" exists today)
    await patchSchema.parse(await req.json().catch(() => null));

    const slot = await db.availability.findUnique({
      where: { id },
      include: { experience: { select: { hostId: true } } },
    });
    if (!slot) return fail("Slot not found", 404);
    if (slot.experience.hostId !== user.id && user.role !== "ADMIN")
      return fail("Not allowed", 403);

    const cancelledBookings = await cancelAvailabilitySlot(id);
    if (cancelledBookings === null)
      return fail(
        "Only future, active slots can be cancelled; past slots and ones already cancelled cannot change",
        409
      );
    return ok({ cancelled: true, bookingsCancelled: cancelledBookings });
  } catch (e) {
    return handleError(e);
  }
}
