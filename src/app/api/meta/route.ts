import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api-helpers";

// ---------- GET /api/meta — global stats + trending data ----------
// 60s in-memory TTL cache: the homepage hammers this endpoint on every mount.
// [B27][A1-5] Single-process in-memory coordination — move to a shared store
// before horizontal scale-out (audit A1-5).
let metaCache: { at: number; payload: unknown } | null = null;
const META_TTL_MS = 60_000;

// [B16][TP1-16] meta is global and non-personalized — let browsers/CDNs cache
// the response for a short window instead of re-fetching on every navigation
const META_CACHE_CONTROL = "public, max-age=30, stale-while-revalidate=30";

export async function GET() {
  try {
    if (metaCache && Date.now() - metaCache.at < META_TTL_MS) {
      return ok(metaCache.payload, 200, { "Cache-Control": META_CACHE_CONTROL });
    }

    const [experienceCount, hostCount, bookingCount, communityCount, cityAgg, categoryAgg] =
      await Promise.all([
        db.experience.count({ where: { status: "APPROVED" } }),
        db.user.count({ where: { isHost: true, status: "ACTIVE" } }),
        db.booking.count({ where: { status: { in: ["CONFIRMED", "COMPLETED"] } } }),
        db.community.count(),
        db.experience.groupBy({
          by: ["city"],
          where: { status: "APPROVED" },
          _count: true,
        }),
        db.experience.groupBy({
          by: ["category"],
          where: { status: "APPROVED" },
          _count: true,
        }),
      ]);

    const topCities = cityAgg
      .sort((a, b) => b._count - a._count)
      .slice(0, 8)
      .map((c) => ({ city: c.city, count: c._count }));

    const categoryCounts = Object.fromEntries(
      categoryAgg.map((c) => [c.category, c._count])
    );

    const payload = {
      experienceCount,
      hostCount,
      bookingCount,
      communityCount,
      topCities,
      categoryCounts,
    };
    metaCache = { at: Date.now(), payload };
    return ok(payload, 200, { "Cache-Control": META_CACHE_CONTROL });
  } catch (e) {
    return handleError(e);
  }
}
