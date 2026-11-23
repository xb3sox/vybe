import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";
import { serializeHost, HOST_SELECT } from "@/lib/serializers";

// ---------- GET reviews for an experience ----------
// [R62-A/8] keyset pagination: `?before=<ISO>|<reviewId>` (composite cursor,
// R62-RV-M5 — createdAt alone skips same-millisecond rows at the page
// boundary, the exact bug class the conversations route fixed) returns the
// next OLDER page (createdAt desc, id desc, fixed 50/page) so the listing
// page can page past the first 50 without offset reshuffles (a review posted
// mid-browse never shifts the boundary). The bare-ISO form still parses for
// legacy callers. `total` rides the envelope — additive only: the array shape
// and `breakdown` are untouched, so existing consumers see no change.
const beforeSchema = z
  .string()
  .refine(
    (s) => {
      const [ts] = s.split("|");
      // composite "<ISO>|<cuid>" or a bare ISO timestamp
      return !Number.isNaN(Date.parse(ts));
    },
    { message: "Invalid ISO datetime" }
  )
  .optional();

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    // C-L2: the query param is zod-parsed, never hand-rolled
    const rawBefore = beforeSchema.parse(req.nextUrl.searchParams.get("before") ?? undefined);
    // [R62-RV-M5] composite cursor "<createdAt>|<id>" (id half optional):
    // strictly-older OR same-instant-with-smaller-id — mirrors the
    // conversations thread keyset so same-ms rows page without skips
    let beforeWhere: Prisma.ReviewWhereInput | undefined;
    if (rawBefore) {
      const [ts, rid] = rawBefore.split("|");
      const at = new Date(ts);
      beforeWhere = rid
        ? { OR: [{ createdAt: { lt: at } }, { createdAt: { equals: at }, id: { lt: rid } }] }
        : { createdAt: { lt: at } };
    }
    // [A1-16] mirror the detail route's visibility mask: non-approved listings
    // are only visible to their host or an admin (same 404, same message) —
    // including the [B-19/R42] booking-holder carve-out for SELF-paused
    // listings, so the paused listing's past reviews still render for the
    // guest who booked it (moderation-paused rows stay 404, same as detail).
    const experience = await db.experience.findUnique({
      where: { id },
      select: { id: true, hostId: true, status: true, suspendedByAdmin: true, pausedBySuspension: true },
    });
    if (!experience) return fail("Experience not found", 404);
    if (experience.status !== "APPROVED") {
      const { getSessionUser } = await import("@/lib/auth");
      const viewer = await getSessionUser();
      const privileged = !!viewer && (viewer.id === experience.hostId || viewer.role === "ADMIN");
      if (!privileged) {
        let bookingHolder = false;
        if (
          viewer &&
          experience.status === "PAUSED" &&
          !experience.suspendedByAdmin &&
          !experience.pausedBySuspension
        ) {
          bookingHolder =
            (await db.booking.count({ where: { experienceId: id, guestId: viewer.id } })) > 0;
        }
        if (!bookingHolder) return fail("Experience not found", 404);
      }
    }

    const [reviews, total] = await Promise.all([
      db.review.findMany({
        where: {
          experienceId: id,
          ...(beforeWhere ?? {}),
        },
        include: { author: { select: HOST_SELECT } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
      }),
      // [R62-A/8] the exact match count (same experienceId where, before any
      // pagination) — the reviews section's "Load more" gate and "Show all N"
      // label read this, never the capped slice length
      db.review.count({ where: { experienceId: id } }),
    ]);
    // [B3][TP1-6] exact rating breakdown via SQL GROUP BY — the displayed list
    // is capped at 50 rows, so counting stars from that slice undercounted
    const ratingGroups = await db.review.groupBy({
      by: ["rating"],
      where: { experienceId: id },
      _count: true,
    });
    const countByRating = new Map(ratingGroups.map((g) => [g.rating, g._count]));
    const breakdown = [5, 4, 3, 2, 1].map((star) => ({
      star,
      count: countByRating.get(star) ?? 0,
    }));
    return ok({
      reviews: reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt.toISOString(),
        author: serializeHost(r.author),
      })),
      breakdown,
      total,
      // [R62-RV-M5] composite keyset cursor for the next older page (absent
      // on the last page — `total` gates the button before it's ever used)
      nextBefore: reviews.length > 0 ? `${reviews[reviews.length - 1].createdAt.toISOString()}|${reviews[reviews.length - 1].id}` : undefined,
    });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- POST a review (guest, completed booking) ----------
const postSchema = z.object({
  bookingId: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(10, "Tell us a bit more (10+ chars)").max(1000),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();

    // [A1-23/A3-2] cap review spam: 10 submissions per user per minute
    const rl = rateLimit(`review:${user.id}`, 10, 60_000);
    if (!rl.allowed)
      return fail(`Too many reviews. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const { id } = await params;
    const input = postSchema.parse(await req.json());

    const booking = await db.booking.findUnique({
      where: { id: input.bookingId },
      include: { experience: true, slot: true },
    });
    if (!booking || booking.experienceId !== id)
      return fail("Booking not found", 404);
    if (booking.guestId !== user.id)
      return fail("You can only review your own bookings", 403);
    // [R30-7] the auto-complete job (60s tick, take:200 per pass) flips
    // CONFIRMED→COMPLETED on slot end; while it lags, a genuinely-ended
    // booking is still reviewable — the exact boundary the job itself uses
    // (startAt + durationMins). CANCELLED stays ineligible either way.
    const slotEnded =
      booking.status === "CONFIRMED" &&
      booking.slot.startAt.getTime() + booking.experience.durationMins * 60_000 <= Date.now();
    if (booking.status !== "COMPLETED" && !slotEnded)
      return fail("You can review after the experience is completed", 409);

    const existing = await db.review.findUnique({ where: { bookingId: booking.id } });
    if (existing) return fail("You already reviewed this experience", 409);

    const [review] = await db.$transaction(async (tx) => {
      const r = await tx.review.create({
        data: {
          bookingId: booking.id,
          experienceId: id,
          authorId: user.id,
          rating: input.rating,
          comment: input.comment,
        },
      });
      const agg = await tx.review.aggregate({
        where: { experienceId: id },
        _avg: { rating: true },
        _count: true,
      });
      await tx.experience.update({
        where: { id },
        data: {
          rating: Math.round((agg._avg.rating || 0) * 10) / 10,
          reviewCount: agg._count,
        },
      });
      // single aggregate instead of fetching every host review into memory
      const hostAgg = await tx.review.aggregate({
        where: { experience: { hostId: booking.hostId } },
        _avg: { rating: true },
        _count: true,
      });
      await tx.user.update({
        where: { id: booking.hostId },
        data: {
          rating: Math.round((hostAgg._avg.rating || 0) * 10) / 10,
          reviewCount: hostAgg._count,
        },
      });
      await tx.notification.create({
        data: {
          userId: booking.hostId,
          type: "REVIEW_RECEIVED",
          title: `New ${input.rating}-star review`,
          body: `${user.name} reviewed "${booking.experience.title}": "${input.comment.slice(0, 80)}${input.comment.length > 80 ? "…" : ""}"`,
          // [B25][A1-16/J1-7] host-facing deep-link goes to THEIR dashboard —
          // /trips is a guest-only view and dead-ended hosts
          link: "/host",
        },
      });
      return [r];
    });

    return ok({ id: review.id }, 201);
  } catch (e) {
    // concurrent duplicate review — the unique bookingId index wins
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === "P2002" &&
      String(e.meta?.target ?? "").includes("bookingId")
    )
      return fail("You already reviewed this experience", 409);
    return handleError(e);
  }
}
