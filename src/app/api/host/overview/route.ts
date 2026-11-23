import { db } from "@/lib/db";
import { ok, fail, handleError, parseJsonArray, centsToDollars } from "@/lib/api-helpers";
import { requireUser, isHostRole } from "@/lib/auth";
import { serializeHost, HOST_SELECT } from "@/lib/serializers";
import { hostShareCents } from "@/lib/constants";
import { payoutSums } from "@/lib/payouts";

// [B-18/R51] median first-reply latency in minutes (even count → mean of the
// two middle values); callers pass only non-null latencies
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// ---------- GET /api/host/overview — everything the host dashboard needs ----------
export async function GET() {
  try {
    const user = await requireUser();
    // [B-8] host dashboard data is host-only (admins keep read passthrough)
    if (!isHostRole(user.role) && user.role !== "ADMIN")
      return fail("Host account required", 403);
    const now = new Date();

    const [
      listings,
      bookings,
      payouts,
      // [R30-14] dedicated 30-day occupancy window (the stat's label says
      // "next 30 days"; previously it divided over ALL future slots, diluting
      // the rate for long-horizon calendars).
      // [B-12/R51] exact SUM aggregate replaces the take:2000 row slice — a
      // prolific calendar silently fell off the cap and mis-stated occupancy.
      occupancySums,
      // [B-12/R51] exact per-status listing counts — activeListings /
      // pendingListings used to filter the take:200 display slice, so a host
      // with more than 200 listings saw understated counts. Grouped query, no
      // per-row JS loop.
      listingStatusCounts,
      // [B-20/R51] Σ viewCount / Σ bookingCount across ALL the host's listings
      // (counters, not row loads) — the conversion denominator/numerator pair.
      listingCounters,
      // [B-18/R51] recent conversation window for the responsiveness metric
      replyConvs,
    ] = await Promise.all([
      db.experience.findMany({
        where: { hostId: user.id },
        include: {
          availability: {
            where: { status: "OPEN", startAt: { gte: now } },
            orderBy: { startAt: "asc" },
            take: 50, // [B10][D1-9] cap nested slots per listing (nextSlots display)
          },
        },
        orderBy: { createdAt: "desc" },
        take: 200, // [B10][D1-9] bound the listings DISPLAY list only
      }),
      db.booking.findMany({
        where: { hostId: user.id },
        include: {
          experience: true,
          slot: true,
          // [A3-12] guest reduced to the DTO's explicit column whitelist
          guest: { select: HOST_SELECT },
          payment: true,
          review: true,
        },
        orderBy: { createdAt: "desc" },
        take: 150,
      }),
      db.payout.findMany({
        where: { hostId: user.id },
        orderBy: { createdAt: "desc" },
        take: 200, // [B10][D1-9] bound the payouts query
      }),
      db.availability.aggregate({
        where: {
          status: "OPEN",
          startAt: { gte: now, lte: new Date(now.getTime() + 30 * 86_400_000) },
          experience: { hostId: user.id },
        },
        _sum: { spotsTotal: true, spotsLeft: true },
      }),
      db.experience.groupBy({
        by: ["status"],
        where: { hostId: user.id },
        _count: { _all: true },
      }),
      db.experience.aggregate({
        where: { hostId: user.id },
        _sum: { viewCount: true, bookingCount: true },
      }),
      db.conversation.findMany({
        where: { OR: [{ userAId: user.id }, { userBId: user.id }] },
        orderBy: { lastMessageAt: "desc" },
        take: 100, // [B-18/R51] bounded window: the 100 most recent threads only
        select: { id: true, userAId: true, userBId: true },
      }),
    ]);

    // ---- stats ----
    // [R5-A-2][R5-B-1] money stats MUST come from exact aggregates over the
    // full ledger — the findMany slices above (take:150 / take:200) stay only
    // for the display LISTS, exactly like the Round-4 [A-F2] contract in
    // lib/payouts.ts that this surface previously violated.
    // [B12] UTC month boundaries (not server-local)
    const utcYear = now.getUTCFullYear();
    const utcMonth = now.getUTCMonth();
    const monthWindows = Array.from({ length: 6 }, (_, i) => {
      const monthStart = new Date(Date.UTC(utcYear, utcMonth - (5 - i), 1));
      const monthEnd = new Date(Date.UTC(utcYear, utcMonth - (5 - i) + 1, 1));
      return { monthStart, monthEnd };
    });
    const [
      completedAgg,
      confirmedAgg,
      totalBookingCount,
      sums,
      ...monthAggs
    ] = await Promise.all([
      db.booking.aggregate({
        where: { hostId: user.id, status: "COMPLETED" },
        _sum: { totalCents: true },
      }),
      db.booking.aggregate({
        where: { hostId: user.id, status: "CONFIRMED" },
        _sum: { guests: true },
        _count: true,
      }),
      db.booking.count({ where: { hostId: user.id } }),
      payoutSums(db, user.id),
      ...monthWindows.map((w) =>
        db.booking.aggregate({
          where: {
            hostId: user.id,
            status: "COMPLETED",
            slot: { startAt: { gte: w.monthStart, lt: w.monthEnd } },
          },
          _sum: { totalCents: true },
          _count: true,
        })
      ),
    ]);

    // [T2] integer cents: one rounding at the 88% share boundary, exact int
    // subtraction afterwards, clamp only after the full subtraction (as before)
    const grossCents = hostShareCents(completedAgg._sum.totalCents ?? 0);
    const paidOutCents = sums.paidCents;
    const pendingOutCents = sums.pendingCents;
    const balanceCents = Math.max(grossCents - paidOutCents - pendingOutCents, 0);

    const upcomingGuests = confirmedAgg._sum.guests ?? 0;

    // revenue by month (last 6 months) — exact aggregates [R5-A-2]
    // [B12] UTC month boundaries — previously new Date(y, m, 1) used the
    // server's LOCAL timezone, which shifted bucket edges by the UTC offset
    const revenueByMonth: { month: string; revenue: number; bookings: number }[] = monthWindows.map(
      (w, i) => ({
        month: w.monthStart.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
        revenue: centsToDollars(hostShareCents(monthAggs[i]._sum.totalCents ?? 0)),
        bookings: monthAggs[i]._count,
      })
    );

    // occupancy: booked spots / open spots over next 30 days [R30-14]
    // via the exact SUM aggregate above (note: like the old computation,
    // only OPEN slots count — a sold-out (FULL) slot drops from both numerator
    // and denominator, so the rate reads low when a host sells out; pre-existing
    // semantics, kept deliberately for this round).
    // The listing-availability slice stays display-only (nextSlots chips).
    const totalSpots = occupancySums._sum.spotsTotal ?? 0;
    const bookedSpots = totalSpots - (occupancySums._sum.spotsLeft ?? 0);
    const occupancyRate =
      totalSpots > 0 ? Math.round((bookedSpots / totalSpots) * 100) : 0;

    // [B-12/R51] exact per-status listing counts from the grouped query
    const statusCount = (s: string) =>
      listingStatusCounts.find((g) => g.status === s)?._count._all ?? 0;

    // [B-20/R51] views → bookings conversion: net bookings (the Experience
    // bookingCount counter decrements on cancel) over lifetime views, guarded
    // against div-by-zero — null means "no views yet", never a fabricated %.
    // [R56/R55-N2] clamped [0,100] server-side: a cancel-decremented counter
    // can in principle drive the ratio negative, and the legacy client-side
    // display clamp (HostDashboard) is now parity, not the only guard.
    const totalViews = listingCounters._sum.viewCount ?? 0;
    const netBookings = listingCounters._sum.bookingCount ?? 0;
    const bookingConversion =
      totalViews > 0
        ? Math.min(100, Math.max(0, Math.round((netBookings / totalViews) * 1000) / 10)) // 1dp, e.g. 3.2
        : null;

    // [B-18/R51] REAL responsiveness, computed from message pairs (guest
    // message → the host's first reply after it). Replaces surfacing the
    // fictional User.responseRate schema default (96). Two indexed
    // findFirst queries per conversation inside the bounded 100-thread
    // window; a thread with no inbound message is not an inquiry and does
    // not count. Zero history → explicit null (UI shows "New host"), never
    // an invented number.
    const replyInquiries = await Promise.all(
      replyConvs.map(async (c): Promise<{ replyMins: number | null } | null> => {
        // [W2/R51-review] anchor on the thread's overall FIRST message: if the
        // host spoke first, the partner's reply is outreach-response, not an
        // inquiry — counting it would inflate "answers N% of inquiries". When
        // the partner spoke first, that message IS the first inbound, so one
        // query serves both checks.
        const firstOverall = await db.message.findFirst({
          where: { conversationId: c.id },
          orderBy: { createdAt: "asc" },
          select: { senderId: true, createdAt: true },
        });
        if (!firstOverall || firstOverall.senderId === user.id) return null; // host-initiated thread
        const firstInbound = firstOverall;
        const firstReply = await db.message.findFirst({
          where: {
            conversationId: c.id,
            senderId: user.id,
            createdAt: { gt: firstInbound.createdAt },
          },
          orderBy: { createdAt: "asc" },
          select: { createdAt: true },
        });
        return {
          replyMins: firstReply
            ? (firstReply.createdAt.getTime() - firstInbound.createdAt.getTime()) / 60_000
            : null, // inquiry exists but was never answered
        };
      })
    );
    const inquiries = replyInquiries.filter((p): p is { replyMins: number | null } => p !== null);
    const answered = inquiries
      .map((p) => p.replyMins)
      .filter((m): m is number => m !== null);
    const responseRate =
      inquiries.length > 0 ? Math.round((answered.length / inquiries.length) * 100) : null;
    const medianReplyMins = answered.length > 0 ? median(answered) : null;

    const stats = {
      // [T2] wire format stays USD dollars — centsToDollars is the single
      // conversion point; the legacy redundant re-rounding block is gone (ints)
      totalEarnings: centsToDollars(grossCents),
      availableBalance: centsToDollars(balanceCents),
      pendingPayout: centsToDollars(pendingOutCents),
      paidPayout: centsToDollars(paidOutCents),
      upcomingBookings: confirmedAgg._count,
      upcomingGuests,
      totalBookings: totalBookingCount,
      avgRating: user.rating,
      reviewCount: user.reviewCount,
      activeListings: statusCount("APPROVED"), // [B-12/R51] exact groupBy count
      pendingListings: statusCount("PENDING"), // [B-12/R51] exact groupBy count
      revenueByMonth,
      occupancyRate,
      // [B-18/R51] real reply stats — null = no history, UI shows "New host"/"—"
      responseRate,
      medianReplyMins,
      // [B-20/R51] conversion pair + raw counters (null when no views yet)
      bookingConversion,
      totalViews,
      netBookings,
    };

    // ---- bookings DTO ----
    // [A-40] build the DTO explicitly instead of shoving the guest record into
    // the `host` field of serializeBooking — the host here is the dashboard
    // owner, and the guest travels in its own `guest` object.
    const hostDto = serializeHost(user);
    const bookingDtos = bookings.map((b) => {
      const g = b.guest;
      return {
        id: b.id,
        code: b.code,
        status: b.status,
        guests: b.guests,
        unitPrice: centsToDollars(b.unitPriceCents),
        subtotal: centsToDollars(b.subtotalCents),
        serviceFee: centsToDollars(b.serviceFeeCents),
        totalAmount: centsToDollars(b.totalCents),
        refundAmount: centsToDollars(b.refundCents),
        createdAt: b.createdAt.toISOString(),
        cancelledAt: b.cancelledAt?.toISOString() ?? null,
        cancelReason: b.cancelReason,
        experience: {
          id: b.experience.id,
          title: b.experience.title,
          images: parseJsonArray(b.experience.images),
          city: b.experience.city,
          country: b.experience.country,
          category: b.experience.category,
          durationMins: b.experience.durationMins,
          lat: b.experience.lat,
          lng: b.experience.lng,
        },
        slot: { id: b.slot.id, startAt: b.slot.startAt.toISOString() },
        host: hostDto,
        review: b.review
          ? { id: b.review.id, rating: b.review.rating, comment: b.review.comment }
          : null,
        payment: b.payment
          ? {
              cardBrand: b.payment.cardBrand,
              cardLast4: b.payment.cardLast4,
              transactionId: b.payment.transactionId,
              status: b.payment.status,
              refundAmount: centsToDollars(b.payment.refundCents),
            }
          : null,
        // guest fields inline (guest DTO, not a mislabeled host)
        guest: {
          id: g.id,
          name: g.name,
          avatarColor: g.avatarColor,
          bio: g.bio,
          city: g.city,
          country: g.country,
          rating: g.rating,
          reviewCount: g.reviewCount,
          isHost: g.isHost,
          accountType: g.accountType,
          languages: parseJsonArray(g.languages),
          responseRate: g.responseRate,
          createdAt: g.createdAt.toISOString(),
        },
      };
    });

    // ---- listings DTO ----
    const listingDtos = listings.map((l) => ({
      id: l.id,
      title: l.title,
      tagline: l.tagline,
      category: l.category,
      city: l.city,
      price: centsToDollars(l.priceCents),
      status: l.status,
      // [B-6/R51] admin reject reason travels to the host dashboard card
      // (null when none was given — the UI never fabricates one)
      rejectionNote: l.rejectionNote,
      // [R62-B] admin-lock flags travel to the host dashboard card: a PAUSED
      // row with suspendedByAdmin=true is moderation-paused and the PATCH
      // resume path 403s ("locked by admin review"), so the card must not
      // offer a Resume button (pausedBySuspension is the user-suspend restore
      // marker, carried for parity with the detail route's flag pair)
      suspendedByAdmin: l.suspendedByAdmin,
      pausedBySuspension: l.pausedBySuspension,
      rating: l.rating,
      reviewCount: l.reviewCount,
      bookingCount: l.bookingCount,
      viewCount: l.viewCount,
      featured: l.featured,
      images: parseJsonArray(l.images),
      createdAt: l.createdAt.toISOString(),
      nextSlots: l.availability.slice(0, 4).map((s) => ({
        id: s.id,
        startAt: s.startAt.toISOString(),
        spotsTotal: s.spotsTotal,
        spotsLeft: s.spotsLeft,
      })),
    }));

    // ---- payouts DTO ----
    const payoutDtos = payouts.map((p) => ({
      id: p.id,
      amount: centsToDollars(p.amountCents),
      method: p.method,
      status: p.status,
      note: p.note,
      // [A2-M4/R63] masked destination snapshot, null = none captured
      destinationLabel: p.destinationLabel ?? null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));

    // [A2-M4/R63] remembered destination defaults (User columns, masked)
    const payoutDefaults = {
      method: user.payoutMethod ?? null,
      destinationLabel: user.payoutDestination ?? null,
    };

    return ok({ stats, bookings: bookingDtos, listings: listingDtos, payouts: payoutDtos, payoutDefaults });
  } catch (e) {
    return handleError(e);
  }
}
