import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError, parseJsonArray } from "@/lib/api-helpers";
import { getSessionUser } from "@/lib/auth";
import { serializeExperience, HOST_SELECT } from "@/lib/serializers";

// ---------- GET /api/users/:id — public profile ----------
// PII-free by construction: the User select below is an explicit whitelist
// (same discipline as HOST_SELECT) — email, passwordHash, tokenVersion and
// hostRevokedByAdmin are never fetched at all, and `status` exists only for
// the Active-only gate and is dropped from the DTO, so none of them can leak.
// Suspended accounts read as nonexistent on the public surface (404) — except
// for an ADMIN caller [R62-C], who may read any existing profile so the
// moderation journeys (report "Open target", users-tab "View profile") don't
// dead-end on a suspended account.
//
// No `export const dynamic` — no sibling API route declares it (verified shared
// convention); Next 16 route handlers are uncached by default and the awaited
// `params` keeps this handler dynamic regardless.
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    // [R62-C] admin carve-out on the Active-only gate: ADMIN callers read
    // suspended profiles through this route. getSessionUser (not requireUser)
    // so anonymous callers keep the plain public read — a missing cookie
    // returns null without touching the DB, and no sign-in is demanded.
    // User.status is ACTIVE | SUSPENDED | DELETED (the R62-E tombstone): the
    // DELETED row is anonymized, so "any existing row" needs no further
    // status whitelist; the serialized payload is byte-identical either way
    // (status never ships on the DTO).
    const caller = await getSessionUser();
    const adminCaller = caller?.role === "ADMIN";

    const user = await db.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        avatarColor: true,
        role: true,
        isHost: true,
        accountType: true,
        bio: true,
        city: true,
        country: true,
        interests: true,
        languages: true,
        rating: true,
        reviewCount: true,
        responseRate: true,
        status: true, // Active-only gate — never serialized (DTO below omits it)
        createdAt: true,
      },
    });
    if (!user || (user.status !== "ACTIVE" && !adminCaller))
      return fail("User not found", 404);

    const profile = {
      id: user.id,
      name: user.name,
      avatarColor: user.avatarColor,
      role: user.role,
      isHost: user.isHost,
      accountType: user.accountType,
      bio: user.bio,
      city: user.city,
      country: user.country,
      // stored as JSON strings — parseJsonArray is the shared safe parser
      // (try/catch → [] on malformed/absent values)
      interests: parseJsonArray(user.interests),
      languages: parseJsonArray(user.languages),
      rating: user.rating,
      reviewCount: user.reviewCount,
      responseRate: user.responseRate,
      createdAt: user.createdAt.toISOString(),
    };

    if (user.isHost) {
      // Newest published listings for this host (max 12), serialized by the
      // SHARED serializer so profile cards are byte-compatible with
      // /api/experiences items (same trimmed card select, same wire money
      // field converted from integer-cents storage).
      const listings = await db.experience.findMany({
        where: { hostId: user.id, status: "APPROVED" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], // [R5-B-2] id tiebreaker
        take: 12,
        select: {
          // trimmed card payload — mirrors the list route select [B14][TP1-4]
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
          bookingCount: true,
          createdAt: true,
          host: { select: HOST_SELECT },
          availability: {
            where: { status: "OPEN", spotsLeft: { gt: 0 }, startAt: { gte: new Date() } },
            orderBy: { startAt: "asc" },
            take: 1,
          },
        },
      });
      return ok({ user: profile, listings: listings.map(serializeExperience) });
    }

    // Non-hosts omit `listings` entirely (the key is absent from the JSON body)
    return ok({ user: profile });
  } catch (e) {
    return handleError(e);
  }
}
