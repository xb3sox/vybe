import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, handleError, parseJsonArray, rateLimit, clientIp, fail } from "@/lib/api-helpers";
import { getSessionUser } from "@/lib/auth";
import { serializeExperience, HOST_SELECT } from "@/lib/serializers";

// ---------- GET /api/recommendations — personalized for the viewer ----------
export async function GET(req: NextRequest) {
  try {
    // [B7][A1-6] generous per-IP throttle for this public GET (the homepage
    // fires ~4 GETs on mount — 120/min per IP is deliberately generous)
    const rl = rateLimit(`pub:${clientIp(req)}`, 120, 60_000);
    if (!rl.allowed)
      return fail("Too many requests. Try again shortly", 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const user = await getSessionUser();

    const pool = await db.experience.findMany({
      where: { status: "APPROVED" },
      select: {
        // [B14][TP1-4] same trimmed card payload as the list route — the
        // scoring columns below (rating/popularity/reviewCount/featured/tags/
        // city) MUST stay because the ranking math reads them
        id: true,
        hostId: true,
        title: true,
        tagline: true,
        category: true,
        tags: true,
        city: true,
        country: true,
        lat: true,
        lng: true,
        priceCents: true,
        durationMins: true,
        maxGuests: true,
        minGuests: true,
        images: true,
        status: true,
        featured: true,
        rating: true,
        reviewCount: true,
        popularity: true,
        bookingCount: true,
        createdAt: true,
        host: { select: HOST_SELECT },
        availability: {
          where: { status: "OPEN", spotsLeft: { gt: 0 }, startAt: { gte: new Date() } },
          orderBy: { startAt: "asc" },
          take: 1,
        },
      },
      orderBy: [{ rating: "desc" }, { popularity: "desc" }],
      take: 40,
    });

    const interests = user ? parseJsonArray(user.interests) : [];
    const userCity = user?.city || "";

    const scored = pool.map((e) => {
      const tags = parseJsonArray(e.tags);
      let score = e.rating * 10 + Math.min(e.popularity / 20, 15) + Math.min(e.reviewCount, 30) / 3;
      if (e.featured) score += 8;
      const overlap = tags.filter((t) => interests.includes(t)).length;
      score += overlap * 14;
      if (userCity && e.city === userCity) score += 10;
      const hasSlots = (e.availability?.length || 0) > 0;
      if (!hasSlots) score -= 12;
      return { e, score, overlap };
    });

    scored.sort((a, b) => b.score - a.score);

    const forYou = scored
      .filter((s) => s.overlap > 0 || (!user && s.e.featured))
      .slice(0, 4)
      .map((s) => serializeExperience(s.e));
    const trending = scored.slice(0, 8).map((s) => serializeExperience(s.e));
    const becauseCity = userCity
      ? scored.filter((s) => s.e.city === userCity).slice(0, 4).map((s) => serializeExperience(s.e))
      : [];

    return ok({
      forYou,
      trending,
      becauseCity,
      isPersonalized: interests.length > 0,
    });
  } catch (e) {
    return handleError(e);
  }
}
