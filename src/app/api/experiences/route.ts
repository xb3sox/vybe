import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit, clientIp, intParam, dollarsToCents, isDollars2dp } from "@/lib/api-helpers";
import { requireUser, getSessionUser, isHostRole } from "@/lib/auth";
import { serializeExperience, HOST_SELECT } from "@/lib/serializers";
import { CATEGORIES } from "@/lib/constants";

// floatParam is local to this route (only search filtering uses it) —
// the byte-identical intParam lives in lib/api-helpers [B17]
function floatParam(sp: URLSearchParams, name: string, def: number): number {
  const raw = sp.get(name);
  if (raw === null || raw.trim() === "") return def;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return def;
  return n;
}

// ---------- GET /api/experiences — search & filter ----------
export async function GET(req: NextRequest) {
  try {
    // [B7][A1-6] generous per-IP throttle for this public GET (the homepage
    // fires ~4 GETs on mount — 120/min per IP is deliberately generous)
    const pubRl = rateLimit(`pub:${clientIp(req)}`, 120, 60_000);
    if (!pubRl.allowed)
      return fail("Too many requests. Try again shortly", 429, {
        "Retry-After": String(pubRl.retryIn), // [B18]
      });

    const sp = req.nextUrl.searchParams;
    const q = sp.get("q")?.trim() || "";
    const city = sp.get("city") || "";
    const category = sp.get("category") || "";
    // [T2] price filters stay DOLLARS on the wire — convert once to cents here
    const minPrice = floatParam(sp, "minPrice", 0);
    const maxPrice = floatParam(sp, "maxPrice", 0);
    const minPriceCents = minPrice > 0 ? dollarsToCents(minPrice) : 0;
    const maxPriceCents = maxPrice > 0 ? dollarsToCents(maxPrice) : 0;
    const maxDuration = floatParam(sp, "maxDuration", 0);
    const minRating = floatParam(sp, "minRating", 0);
    const date = sp.get("date") || "";
    const dateFrom = sp.get("dateFrom") || "";
    const dateTo = sp.get("dateTo") || "";
    const sort = sp.get("sort") || "trending";
    const featured = sp.get("featured") === "1";
    const hostId = sp.get("hostId") || "";
    const limit = intParam(sp, "limit", 60, 1, 100);
    const page = intParam(sp, "page", 1, 1, 1000);
    // [R48-a] hero "Who" stepper: minimum party size (0 = any). Capped at 16 —
    // the POST schema's maxGuests ceiling is 50, but a hero search party above
    // 16 is a group booking, not a search filter.
    const guests = intParam(sp, "guests", 0, 0, 16);

    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
      return fail("Invalid date", 422);

    // [A4-14] optional explicit ISO datetime range — overrides the legacy
    // `date` UTC-day filter when present (backward compatible)
    let range: { gte?: Date; lte?: Date } | null = null;
    if (dateFrom || dateTo) {
      const from = dateFrom ? new Date(dateFrom) : null;
      const to = dateTo ? new Date(dateTo) : null;
      const fromOk = !from || Number.isFinite(from.getTime());
      const toOk = !to || Number.isFinite(to.getTime());
      if (!fromOk || !toOk || (from && to && from.getTime() > to.getTime()))
        return fail("Invalid date range", 422);
      range = {};
      if (from) range.gte = from;
      if (to) range.lte = to;
    }

    // Listings of the signed-in host (or any host for admins) include all statuses;
    // everyone else only sees APPROVED listings.
    const sessionUser = await getSessionUser();
    const ownListings = !!hostId && !!sessionUser && (sessionUser.id === hostId || sessionUser.role === "ADMIN");
    // [R35-F6] typed filter bag (was Record<string, unknown>): a typo in a
    // filter key is now a compile error, not a silent no-op.
    const where: Prisma.ExperienceWhereInput = ownListings ? {} : { status: "APPROVED" };

    if (q) {
      where.OR = [
        { title: { contains: q } },
        { tagline: { contains: q } },
        { description: { contains: q } },
        { city: { contains: q } },
        { tags: { contains: q } },
        { category: { contains: q } },
      ];
    }
    if (city) where.city = city;
    if (category) where.category = category;
    if (featured) where.featured = true;
    if (hostId) where.hostId = hostId;
    if (minPriceCents > 0 || maxPriceCents > 0) {
      where.priceCents = {
        ...(minPriceCents > 0 ? { gte: minPriceCents } : {}),
        ...(maxPriceCents > 0 ? { lte: maxPriceCents } : {}),
      };
    }
    if (minRating > 0) where.rating = { gte: minRating };
    if (maxDuration > 0) where.durationMins = { lte: maxDuration };
    // [R48-a] "Who" filter: only listings that can host at least this many
    // guests (maxGuests, schema line 90) — min stays out of it: a listing with
    // minGuests 4 still shows for a 2-guest search (the host runs mixed parties).
    if (guests > 0) where.maxGuests = { gte: guests };
    if (range) {
      where.availability = {
        some: {
          status: "OPEN",
          spotsLeft: { gt: 0 },
          startAt: range,
        },
      };
    } else if (date) {
      // Round-4 audit [B-F2]: the regex validates shape only — "2025-13-45"
      // yields Invalid Date on every engine (500 in Prisma before the guard),
      // but "2025-02-30" is sneakier: V8 returns Invalid Date while JSC/Bun
      // silently ROLLS it over to March 2. Round-trip the UTC components so
      // calendar-invalid dates are rejected identically on every runtime.
      const [y, mo, da] = date.split("-").map(Number);
      const dayStart = new Date(`${date}T00:00:00.000Z`);
      const dayEnd = new Date(`${date}T23:59:59.999Z`);
      const calendarValid =
        !Number.isNaN(dayStart.getTime()) &&
        !Number.isNaN(dayEnd.getTime()) &&
        dayStart.getUTCFullYear() === y &&
        dayStart.getUTCMonth() === mo - 1 &&
        dayStart.getUTCDate() === da;
      if (!calendarValid) return fail("Invalid date", 422);
      where.availability = {
        some: {
          status: "OPEN",
          spotsLeft: { gt: 0 },
          startAt: { gte: dayStart, lte: dayEnd },
        },
      };
    }

    // [R5-B-2] every sort appends the unique `id` as final tiebreaker so skip-
    // pagination cannot reshuffle rows with equal sort keys across pages
    const orderByMap: Record<string, Prisma.ExperienceOrderByWithRelationInput[]> = {
      trending: [{ featured: "desc" }, { popularity: "desc" }, { rating: "desc" }, { id: "desc" }],
      price_asc: [{ priceCents: "asc" }, { id: "desc" }],
      price_desc: [{ priceCents: "desc" }, { id: "desc" }],
      rating: [{ rating: "desc" }, { reviewCount: "desc" }, { id: "desc" }],
      newest: [{ createdAt: "desc" }, { id: "desc" }],
    };

    // [R23-A7] honest totals: the response body stays a backward-compatible
    // array, but the true match count (same `where`, before pagination) rides
    // in an X-Total-Count header so the UI never shows loaded-size as total.
    const total = await db.experience.count({ where });
    const experiences = await db.experience.findMany({
      where,
      select: {
        // [B14][TP1-4] trimmed card payload — description, highlights, included,
        // toBring, meetingPoint, viewCount and popularity are dropped from the
        // LIST select (cards never read them; the detail route still returns
        // them). lat/lng MUST stay — the map uses them. serializeExperience
        // tolerates the missing fields and JSON.stringify omits undefined keys.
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
      orderBy: orderByMap[sort] || orderByMap.trending,
      take: limit,
      skip: (page - 1) * limit,
    });

    // [A5-M8/R65] branch-split cache posture. WITHOUT hostId this search is
    // provably anonymous: ownListings above is hostId-gated, so `where` is
    // unconditionally {status:"APPROVED"} for signed-in and anonymous viewers
    // alike, and neither the select nor serializeExperience embeds any per-user
    // field (HOST_SELECT whitelist; serializers.ts takes no viewer input) —
    // the 200 body and X-Total-Count are byte-identical across users, so the
    // browser HTTP cache may replay them for 60s (api.ts allowlists this path
    // and carves ?hostId= out; QA4-2 Discover remount churn hits this branch).
    // WITH hostId the SAME URL personalizes (own/admin see non-APPROVED
    // statuses) — explicit private/no-store so neither browser nor shared
    // proxy can ever replay it.
    return ok(experiences.map(serializeExperience), 200, {
      "X-Total-Count": String(total),
      ...(hostId
        ? { "Cache-Control": "private, no-store" }
        : { "Cache-Control": "public, max-age=60" }),
    });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- POST /api/experiences — create listing (host) ----------
const CATEGORY_KEYS = CATEGORIES.map((c) => c.key) as [string, ...string[]];

const createSchema = z.object({
  title: z.string().trim().min(8).max(80),
  tagline: z.string().trim().min(10).max(140),
  description: z.string().trim().min(60).max(4000),
  category: z.enum(CATEGORY_KEYS),
  tags: z.array(z.string().max(30)).max(8),
  city: z.string().trim().min(2).max(60),
  country: z.string().trim().min(2).max(60),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  meetingPoint: z.string().trim().max(200).optional(),
  // [B9][D1-2] money input hygiene — the price input stays DOLLARS on the
  // wire and is bounded to cent precision at the schema level; [T2] it is
  // stored as integer cents via dollarsToCents() (isDollars2dp replaces
  // float-division-based multipleOf, which false-rejects e.g. 4.35)
  price: z
    .number()
    .min(1, "Price must be at least $1")
    .max(10000)
    .refine(isDollars2dp, "Price supports at most 2 decimal places"),
  durationMins: z.number().int().min(15).max(1440),
  maxGuests: z.number().int().min(1).max(50),
  minGuests: z.number().int().min(1).max(50).default(1),
  // [B21][A1-11][R25] images: absolute https URLs (CDN presets, pasted links)
  // or first-party uploads — the relative /api/uploads/<uuid> shape returned
  // by POST /api/uploads. Mixed-content http stays rejected.
  images: z
    .array(
      z
        .string()
        .refine(
          (v) =>
            /^https:\/\/\S+/i.test(v) ||
            /^\/api\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ||
            /^\/img\/experiences\/[a-z0-9][a-z0-9-]*\.jpg$/.test(v), // first-party seeded photos in public/img/experiences
          "Image must be an https URL or a VYBE upload"
        )
    )
    .min(1)
    .max(8),
  highlights: z.array(z.string().max(120)).max(6),
  included: z.array(z.string().max(120)).max(8),
  toBring: z.array(z.string().max(120)).max(8),
  slots: z
    .array(
      z.object({
        startAt: z.string().datetime(),
        spotsTotal: z.number().int().min(1).max(50),
      })
    )
    .min(1)
    .max(60)
    .refine(
      (slots) => slots.every((s) => new Date(s.startAt).getTime() > Date.now() + 60_000),
      { message: "All time slots must be in the future" }
    )
    .refine(
      (slots) => new Set(slots.map((s) => s.startAt)).size === slots.length,
      { message: "Duplicate start times" }
    ),
})
.refine((d) => d.maxGuests >= d.minGuests, {
  message: "maxGuests must be ≥ minGuests",
  path: ["maxGuests"],
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    if (!isHostRole(user.role) && user.role !== "ADMIN")
      return fail("Only host accounts can create listings", 403);

    // [B6][S1-6] listing-creation is expensive (slots + notification): capped per host
    // [R42] 15→30/min drift repair: the suite held 17 hostA creations by R42 (the
    // "suite-safe" margin was calibrated when it was smaller), so an unloaded
    // sandbox's faster run packed them into one rolling window and 429'd mid-suite
    // (measured: tests/api.test.ts has 16 createApprovedListing(hostA) + 1 direct
    // POST). 30/min restores the design property — still a hard flood cap (a real
    // flood is hundreds/min; 30/min is one listing every 2s sustained).
    const rl = rateLimit(`exp-create:${user.id}`, 30, 60_000) // [S1-6] generous enough for legit bulk creation (suite-safe), still caps flood;
    if (!rl.allowed)
      return fail(`Too many listings created. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const input = createSchema.parse(await req.json());

    let experience;
    try {
      experience = await db.experience.create({
        data: {
          hostId: user.id,
          title: input.title,
          tagline: input.tagline,
          description: input.description,
          category: input.category,
          tags: JSON.stringify(input.tags),
          city: input.city,
          country: input.country,
          lat: input.lat,
          lng: input.lng,
          meetingPoint: input.meetingPoint || null,
          priceCents: dollarsToCents(input.price),
          durationMins: input.durationMins,
          maxGuests: input.maxGuests,
          minGuests: input.minGuests,
          images: JSON.stringify(input.images),
          highlights: JSON.stringify(input.highlights),
          included: JSON.stringify(input.included),
          toBring: JSON.stringify(input.toBring),
          status: "PENDING",
          availability: {
            create: input.slots.map((s) => ({
              startAt: new Date(s.startAt),
              spotsTotal: s.spotsTotal,
              spotsLeft: s.spotsTotal,
            })),
          },
        },
      });
    } catch (err) {
      // duplicate slot time (unique [experienceId, startAt]) or other unique clash
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
        return fail("A slot time conflicts with an existing one", 422);
      throw err;
    }

    // notify admins is implicit (they see the queue); confirm to host
    await db.notification.create({
      data: {
        userId: user.id,
        type: "ADMIN",
        title: "Listing submitted for review",
        body: `"${experience.title}" is now in the approval queue. We usually review within 24 hours.`,
        link: "/host", // [A4-8]
      },
    });

    return ok({ id: experience.id, status: experience.status }, 201);
  } catch (e) {
    return handleError(e);
  }
}
