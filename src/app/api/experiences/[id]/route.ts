import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit, clientIp, dollarsToCents, isDollars2dp } from "@/lib/api-helpers";
import { requireUser, isHostRole } from "@/lib/auth";
import { serializeExperience, HOST_SELECT } from "@/lib/serializers";
import { notifyReportersOfOutcome } from "@/lib/moderation";
import { CATEGORIES } from "@/lib/constants";

// ---------- view-tracking dedupe (in-memory, per process) ----------
// Same viewer (user id, or ip when anonymous) only counts once per hour per listing.
// [B27][A1-5] Single-process in-memory coordination — move to a shared store
// before horizontal scale-out (audit A1-5).
const viewLog = new Map<string, number>();
const VIEW_TTL_MS = 3600_000;

function shouldCountView(viewerKey: string, experienceId: string): boolean {
  const key = `${viewerKey}|${experienceId}`;
  const now = Date.now();
  const last = viewLog.get(key);
  if (last !== undefined && now - last <= VIEW_TTL_MS) return false;
  viewLog.set(key, now);
  if (viewLog.size > 5000) {
    // prune stale entries so the map stays bounded
    for (const [k, ts] of viewLog) if (now - ts > VIEW_TTL_MS) viewLog.delete(k);
  }
  return true;
}

// ---------- GET /api/experiences/:id ----------
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const track = req.nextUrl.searchParams.get("track") === "1";

    const experience = await db.experience.findUnique({
      where: { id },
      include: { host: { select: HOST_SELECT } },
    });
    if (!experience) return fail("Experience not found", 404);

    // Non-approved listings only visible to their host or an admin — with one
    // [B-19/R42] carve-out: a caller holding ANY booking (any status) on a
    // SELF-paused listing keeps read access, so the Trips deep-link renders the
    // live row with a paused banner instead of dead-ending in the "no longer
    // exists" state. Moderation-paused rows (suspendedByAdmin / pausedBySuspension)
    // and PENDING/REJECTED stay 404 — a booking holder must not learn a
    // listing was removed by moderation from a rendered page. Same 404 message
    // either way, so the mask leaks no listing-state information.
    if (experience.status !== "APPROVED") {
      const { getSessionUser } = await import("@/lib/auth");
      const user = await getSessionUser();
      const privileged = !!user && (user.id === experience.hostId || user.role === "ADMIN");
      if (!privileged) {
        let bookingHolder = false;
        if (
          user &&
          experience.status === "PAUSED" &&
          !experience.suspendedByAdmin &&
          !experience.pausedBySuspension
        ) {
          // any-status oracle (the R30-9 self-pause guard means only past or
          // cancelled bookings remain on self-paused listings)
          bookingHolder =
            (await db.booking.count({ where: { experienceId: id, guestId: user.id } })) > 0;
        }
        if (!bookingHolder) return fail("Experience not found", 404);
      }
    }

    if (track) {
      const { getSessionUser } = await import("@/lib/auth");
      const sessionUser = await getSessionUser();
      const viewerKey = sessionUser?.id ?? clientIp(req);
      // [B6][S1-6] bound view-count writes: 60 track pings per IP per minute
      // (anonymous is fine — the dedupe log already collapses repeat views)
      const rl = rateLimit(`track:${clientIp(req)}`, 60, 60_000);
      if (rl.allowed && shouldCountView(viewerKey, id)) {
        await db.experience.update({
          where: { id },
          data: { viewCount: { increment: 1 } },
        });
      }
    }

    const slots = await db.availability.findMany({
      where: {
        experienceId: id,
        status: "OPEN",
        startAt: { gte: new Date() },
      },
      orderBy: { startAt: "asc" },
      take: 30,
    });

    const dto = serializeExperience({
      ...experience,
      availability: slots.map((s) => ({
        startAt: s.startAt,
        spotsLeft: s.spotsLeft,
        status: s.status,
      })),
    });
    return ok(dto);
  } catch (e) {
    return handleError(e);
  }
}

// ---------- PATCH /api/experiences/:id — host edits own listing ----------
// [R61/⑧-edit-parity] same construction as the create route's CATEGORY_KEYS
const CATEGORY_KEYS = CATEGORIES.map((c) => c.key) as [string, ...string[]];

const patchSchema = z.object({
  title: z.string().trim().min(8).max(80).optional(),
  tagline: z.string().trim().min(10).max(140).optional(),
  description: z.string().trim().min(60).max(4000).optional(),
  // [B9][D1-2] money input hygiene — price input stays DOLLARS on the wire;
  // [T2] isDollars2dp replaces float-division-based multipleOf (false-rejects
  // e.g. 4.35) and the stored value is integer cents
  price: z
    .number()
    .min(0)
    .max(10000)
    .refine(isDollars2dp, "Price supports at most 2 decimal places")
    .optional(),
  maxGuests: z.number().int().min(1).max(50).optional(),
  // [B-17/R51] minGuests becomes editable (the create schema has accepted it
  // since the beginning; the wizard + this PATCH were the only gates). Same
  // 1..50 bound as the create schema so the merged row stays inside it.
  minGuests: z.number().int().min(1).max(50).optional(),
  // [R61/⑧-edit-parity] the six wizard-editable fields the Edit dialog could
  // not touch (audit: "Edit dialog silently can't edit 6 wizard fields"):
  // category, city (+ its geo quad), duration, highlights, included, toBring.
  // Bounds mirror the create schema exactly — the edit path can never write
  // a shape the create path would have rejected:
  category: z.enum(CATEGORY_KEYS).optional(),
  city: z.string().trim().min(2).max(60).optional(),
  country: z.string().trim().min(2).max(60).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  durationMins: z.number().int().min(15).max(1440).optional(),
  highlights: z.array(z.string().max(120)).max(6).optional(),
  included: z.array(z.string().max(120)).max(8).optional(),
  toBring: z.array(z.string().max(120)).max(8).optional(),
  // [B21][A1-11][R25] images: absolute https URLs or first-party uploads
  // (matches the create schema)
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
    .max(8)
    .optional(),
  meetingPoint: z.string().trim().max(200).optional(),
  tags: z.array(z.string().max(30)).max(8).optional(),
  status: z.enum(["PAUSED", "APPROVED"]).optional(), // host can pause/resume approved listings
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await params;
    // [R5-D-4] unthrottled host write — PAUSED↔APPROVED flip loops + 4KB
    // content edits churned the moderation queue and SQLite's write lock
    const rl = rateLimit(`exp-edit:${user.id}`, 15, 60_000);
    if (!rl.allowed)
      return fail(`Too many updates. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const input = patchSchema.parse(await req.json());

    // [R61/⑧-edit-parity] a location edit must carry the FULL quad (city +
    // country + lat + lng — the wizard derives them client-side from the
    // shared CITY_COORDS table and the create schema requires all four).
    // Allowing any partial subset would strand Lisbon coordinates under a
    // Tokyo name (or a Tokyo pin under a Lisbon name — REV-E W1: the guard is
    // now symmetric, ANY-of-four requires ALL-four) and break every map that
    // reads lat/lng; the Edit dialog sends the quad as one unit, so this only
    // rejects out-of-contract partial callers (the A1-4 effective-merge
    // invariant class).
    const geoKeys = ["city", "country", "lat", "lng"] as const;
    const geoPresent = geoKeys.filter((k) => input[k] !== undefined);
    if (geoPresent.length > 0 && geoPresent.length < geoKeys.length)
      return fail("A location edit requires city, country, lat and lng (the full location)", 422);

    const experience = await db.experience.findUnique({ where: { id } });
    if (!experience) return fail("Experience not found", 404);
    if (experience.hostId !== user.id && user.role !== "ADMIN")
      return fail("You can only edit your own listings", 403);

    // [A1-4] combined invariants — PATCH merges into the stored row, so each
    // field must be validated against the effective (merged) values
    const effectiveMaxGuests = input.maxGuests ?? experience.maxGuests;
    const effectiveMinGuests = input.minGuests ?? experience.minGuests; // [B-17/R51] now PATCHable
    if (effectiveMaxGuests < effectiveMinGuests)
      return fail(
        // [B-17/R51] direction-aware message: either field can be the offender
        input.minGuests !== undefined
          ? `Minimum guests cannot exceed the maximum (${effectiveMaxGuests})`
          : `Maximum guests cannot be below the minimum (${effectiveMinGuests})`,
        422
      );
    // [B-17/R51] NOTE: shrinking minGuests (or maxGuests) below an existing
    // booking's party size is deliberately NOT blocked retroactively — bookings
    // store their own `guests` and were validated at create time; the create
    // validation (bookings/route.ts: guests >= exp.minGuests) only guards NEW
    // bookings. Do not weaken it.
    // [T2] compare the effective price in integer cents ($1 minimum → 100)
    const effectivePriceCents = input.price !== undefined ? dollarsToCents(input.price) : experience.priceCents;
    if (effectivePriceCents < 100) return fail("Price must be at least $1", 422);

    // Hosts may only pause/resume; edits to content send it back to review.
    // [R61/⑧-edit-parity] the parity fields join the content list — editing
    // any of them re-queues the listing to PENDING like every other content
    // edit (the dialog's copy already promises exactly that).
    const contentKeys = [
      "title",
      "tagline",
      "description",
      "price",
      "maxGuests",
      "minGuests",
      "images",
      "meetingPoint",
      "tags",
      "category",
      "city",
      "country",
      "lat",
      "lng",
      "durationMins",
      "highlights",
      "included",
      "toBring",
    ] as const;
    // [R61/⑧-edit-parity] SQLite list columns are JSON STRINGS (no scalar
    // arrays — see the Prisma schema's `tags String @default("[]")` family).
    // The create route JSON.stringify()s these; this PATCH loop used to pass
    // the parsed arrays straight into prisma.experience.update(), which threw
    // PrismaClientValidationError → 500 on every tags/images edit — i.e. on
    // EVERY Edit-dialog save (it always sends both). Serialize the list keys
    // exactly like the create route; scalar keys pass through unchanged.
    const JSON_LIST_KEYS = new Set(["images", "tags", "highlights", "included", "toBring"]);
    const hasContentEdit = contentKeys.some((k) => input[k] !== undefined);
    const data: Record<string, unknown> = {};
    for (const k of contentKeys) {
      if (input[k] === undefined) continue;
      // [T2] the wire field `price` persists as the integer-cents column
      if (k === "price") data.priceCents = dollarsToCents(input.price!);
      else if (JSON_LIST_KEYS.has(k)) data[k] = JSON.stringify(input[k]);
      else data[k] = input[k];
    }
    // A rejected listing edited by its host goes back to the review queue too
    if (
      hasContentEdit &&
      (experience.status === "APPROVED" ||
        experience.status === "PAUSED" ||
        experience.status === "REJECTED")
    )
      data.status = "PENDING"; // edited content must be re-reviewed — no self-approval path
    // pause/resume is only allowed for listings already approved (PENDING/REJECTED require admin review)
    if (input.status && !hasContentEdit) {
      if (experience.status !== "APPROVED" && experience.status !== "PAUSED")
        return fail("Only approved listings can be paused or resumed", 422);
      // [A1-1 follow-up] a demoted ex-host must not be able to self-approve
      // their paused listings via the resume path (admins use the admin route)
      if (!isHostRole(user.role) && user.role !== "ADMIN")
        return fail("Host access is required to manage listing status", 403);
      // [R30-9] a host self-pause must not strand guests: unlike the admin
      // pause (which auto-cancels future bookings with full refunds), the
      // self-pause path cancelled nothing and hid the listing from its booked
      // guests (detail 404) — silent dead-ends. Block the pause until the
      // host clears their future booked dates (Booking actions or the
      // cancel-date tool) so every guest keeps a bookable, informed state.
      if (input.status === "PAUSED" && experience.status === "APPROVED") {
        const futureBookings = await db.booking.count({
          where: {
            experienceId: id,
            status: "CONFIRMED",
            slot: { startAt: { gte: new Date() } },
          },
        });
        if (futureBookings > 0)
          return fail(
            `This listing has ${futureBookings} upcoming confirmed booking${futureBookings === 1 ? "" : "s"}. Cancel them (full refunds) from your dashboard first, then pause.`,
            422
          );
      }
      data.status = input.status === "APPROVED" ? "APPROVED" : "PAUSED";
    }

    // Admin-locked listings cannot be self-approved back to APPROVED
    if (experience.suspendedByAdmin && data.status === "APPROVED")
      return fail("This listing is locked by admin review", 403);

    const updated = await db.experience.update({ where: { id }, data });
    return ok({ id: updated.id, status: updated.status });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- DELETE /api/experiences/:id — host-owner or admin ----------
// [R62-B] no DELETE existed anywhere, so rejected/stale listings accumulated
// forever. Hard-delete is GATED: any booking on record (any status —
// cancelled and completed history is still the guests' trip record) would be
// cascade-deleted with the row, wiping their history, so those listings must
// be completed/cleared first or retired through support.
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();

    // [B6][S1-6] destructive write — same throttle family as the PATCH edit
    // path (posts/[id] DELETE budget: 10/min)
    const rl = rateLimit(`exp-delete:${user.id}`, 10, 60_000);
    if (!rl.allowed)
      return fail(`Too many delete actions. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });

    const { id } = await params;
    const experience = await db.experience.findUnique({ where: { id } });
    if (!experience) return fail("Experience not found", 404);
    // same authority as PATCH: the host-owner OR an admin
    if (experience.hostId !== user.id && user.role !== "ADMIN")
      return fail("You can only delete your own listings", 403);

    // the gate: count ALL bookings referencing this experience (any status)
    const bookingCount = await db.booking.count({ where: { experienceId: id } });
    if (bookingCount > 0)
      return fail(
        "This listing has bookings on record. Complete or cancel them first — or contact support to retire it.",
        409
      );

    // Dependents WITHOUT a schema cascade must go explicitly: moderation
    // Reports target experiences by loose (targetType, targetId) columns with
    // no FK, so a hard delete would strand dangling report rows. Everything
    // else rides the schema relations — availability/favorites/reviews are
    // onDelete: Cascade, conversations/community posts are SetNull — and
    // with zero bookings there are no booking/payment/review rows left to
    // cascade away. One $transaction keeps the trio atomic.
    //
    // [R62-RV-M2] the admin DELETE convention (admin/posts/[id]) applies here
    // too: OPEN reports on the listing are actioned as RESOLVED (outcome
    // "REMOVED") and every DISTINCT reporter is notified inside the same
    // transaction — a host deleting their listing must never silently erase
    // the under-review report trail the way a bare deleteMany would.
    await db.$transaction(async (tx) => {
      const pending = await tx.report.findMany({
        where: { targetType: "EXPERIENCE", targetId: id, status: "OPEN" },
        select: { reporterId: true },
      });
      if (pending.length > 0) {
        await notifyReportersOfOutcome(
          {
            targetType: "EXPERIENCE",
            targetId: id,
            outcome: "REMOVED",
            extraReporterIds: pending.map((r) => r.reporterId),
          },
          tx
        );
        await tx.report.updateMany({
          where: { targetType: "EXPERIENCE", targetId: id, status: "OPEN" },
          data: { status: "RESOLVED" },
        });
      }
      // non-OPEN (already resolved/dismissed) report rows have no reporter
      // awaiting an outcome — they are pure history and can go with the row
      await tx.report.deleteMany({
        where: { targetType: "EXPERIENCE", targetId: id },
      });
      await tx.experience.delete({ where: { id } });
    });

    return ok({ deleted: true });
  } catch (e) {
    return handleError(e);
  }
}
