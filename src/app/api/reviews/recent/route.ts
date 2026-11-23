import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit, clientIp, intParam } from "@/lib/api-helpers";

// ---------- GET /api/reviews/recent — homepage social-proof feed ----------
// Public (no auth): the homepage renders REAL recent reviews and must never
// have to invent them. PII policy matches the public-profile whitelist
// precedent (GET /api/users/:id, R14): the author select below is an explicit
// whitelist of name + avatarColor ONLY — email, passwordHash and every other
// User column are never fetched, so they cannot leak even by accident.
// Only reviews on APPROVED listings are surfaced (same public mask as
// /api/experiences), newest first, comment trimmed to 280 chars at the wire.

// floatParam is local to this route (only minRating uses it) — same shape as
// the one in experiences/route.ts [B17]: non-finite input falls back to the
// default, valid numbers are clamped into the accepted band (never a 500).
function floatParam(sp: URLSearchParams, name: string, def: number, min: number, max: number): number {
  const raw = sp.get(name);
  if (raw === null || raw.trim() === "") return def;
  const n = Number(raw);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

export async function GET(req: NextRequest) {
  try {
    // generous per-IP throttle, identical to the public experiences GET —
    // the homepage fires several GETs on mount (120/min per IP)
    const pubRl = rateLimit(`pub:${clientIp(req)}`, 120, 60_000);
    if (!pubRl.allowed)
      return fail("Too many requests. Try again shortly", 429, {
        "Retry-After": String(pubRl.retryIn), // [B18]
      });

    const sp = req.nextUrl.searchParams;
    const limit = intParam(sp, "limit", 6, 1, 12);
    const minRating = floatParam(sp, "minRating", 4, 1, 5);

    const reviews = await db.review.findMany({
      where: {
        rating: { gte: minRating },
        experience: { status: "APPROVED" }, // public surface shows published listings only
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], // [R5-B-2] id tiebreaker
      take: limit,
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        author: { select: { name: true, avatarColor: true } }, // PII whitelist — nothing else
        experience: { select: { id: true, title: true, city: true, category: true } },
      },
    });

    // [A5-M8/R65] provably anonymous 200: this route performs zero session
    // reads (no auth import above), the author select is the PII whitelist,
    // and limit/minRating are URL params — the body is byte-identical for
    // every viewer, so the browser HTTP cache may replay it for 60s
    // (api.ts allowlists this path; serves the Discover remount churn).
    return ok({
      reviews: reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment.slice(0, 280), // plain slice — homepage cards never need more
        createdAt: r.createdAt.toISOString(),
        author: { name: r.author.name, avatarColor: r.author.avatarColor },
        experience: {
          id: r.experience.id,
          title: r.experience.title,
          city: r.experience.city,
          category: r.experience.category,
        },
      })),
    }, 200, { "Cache-Control": "public, max-age=60" });
  } catch (e) {
    return handleError(e);
  }
}
