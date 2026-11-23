import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ok, fail, handleError, parseJsonArray, rateLimit, centsToDollars } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";

// ---------- GET favorites ----------
export async function GET() {
  try {
    const user = await requireUser();
    // [A3-12] the wishlist card (WishlistView -> ExperienceCard) consumes
    // exactly these fields, so the query projects them instead of nesting a
    // full-row experience include (the old include pulled description,
    // highlights, included, toBring and the full HOST_SELECT host into every
    // row). The APPROVED mask moved into the WHERE clause (same output as the
    // previous JS filter) and the list is capped at 100 (was 500).
    const favs = await db.favorite.findMany({
      where: { userId: user.id, experience: { status: "APPROVED" } },
      select: {
        experience: {
          select: {
            id: true,
            title: true,
            tagline: true,
            category: true,
            city: true,
            country: true,
            priceCents: true,
            rating: true,
            reviewCount: true,
            images: true,
            durationMins: true,
            maxGuests: true,
            host: {
              select: { id: true, name: true, avatarColor: true, accountType: true },
            },
            availability: {
              where: { status: "OPEN", spotsLeft: { gt: 0 }, startAt: { gte: new Date() } },
              orderBy: { startAt: "asc" },
              take: 1,
              select: { startAt: true, spotsLeft: true },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const items = favs.map(({ experience: e }) => ({
      id: e.id,
      title: e.title,
      tagline: e.tagline,
      category: e.category,
      city: e.city,
      country: e.country,
      price: centsToDollars(e.priceCents),
      rating: e.rating,
      reviewCount: e.reviewCount,
      images: parseJsonArray(e.images),
      durationMins: e.durationMins,
      maxGuests: e.maxGuests,
      host: { id: e.host.id, name: e.host.name, avatarColor: e.host.avatarColor, accountType: e.host.accountType },
      nextSlotAt: e.availability[0]?.startAt.toISOString() ?? null,
      spotsLeftNext: e.availability[0]?.spotsLeft ?? null,
    }));
    return ok(items);
  } catch (e) {
    return handleError(e);
  }
}

// ---------- POST toggle favorite ----------
const postSchema = z.object({ experienceId: z.string().min(1) });

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();

    // [A1-23/A3-2] cap favorite-toggle spam: 60 toggles per user per minute
    const rl = rateLimit(`fav:${user.id}`, 60, 60_000);
    if (!rl.allowed)
      return fail(`Too many favorite updates. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const { experienceId } = postSchema.parse(await req.json());

    const experience = await db.experience.findUnique({
      where: { id: experienceId },
      select: { id: true, status: true },
    });
    if (!experience || experience.status !== "APPROVED")
      return fail("Experience not available", 404);

    const key = { userId_experienceId: { userId: user.id, experienceId } };

    const existing = await db.favorite.findUnique({ where: key });
    if (existing) {
      // deleteMany never throws when the row vanished concurrently
      await db.favorite.deleteMany({
        where: { userId: user.id, experienceId },
      });
      return ok({ favorited: false });
    }
    try {
      await db.favorite.create({ data: { userId: user.id, experienceId } });
    } catch (err) {
      // concurrent toggle — the row now exists, treat as favorited
      if (!((err as { code?: string })?.code === "P2002")) throw err;
    }
    return ok({ favorited: true });
  } catch (e) {
    return handleError(e);
  }
}
