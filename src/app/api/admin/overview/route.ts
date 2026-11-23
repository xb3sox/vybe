import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ok, fail, handleError, parseJsonArray, centsToDollars, rateLimit, intParam } from "@/lib/api-helpers";
import { requireRole } from "@/lib/auth";

// ---------- GET /api/admin/overview — full admin data + [R64-A] ?tab= pages ----------

// [R62-C/6] triage-priority queue fetches. The lists below used to be
// newest-first across ALL statuses, so an actionable row (OPEN report,
// PENDING payout, PENDING listing) older than the newest N rows of ANY
// status was invisible in its queue while the KPI counts stayed exact.
// No single orderBy direction fronts the actionable status in any set
// (alphabetically DISMISSED < OPEN < RESOLVED, PAID < PENDING < REJECTED,
// APPROVED < PAUSED < PENDING < REJECTED), so each queue is fetched in
// two tiers: the actionable tier spends the original take budget first
// (newest-first within the tier), and the settled tail fills whatever
// budget remains — merged lists never exceed the original caps, so the
// response shape and the admin UI's at-cap disclosures are unchanged.
// One page helper per queue keeps both tiers on the identical
// select/order (shape-identical merged rows); the status-tiered orderings
// carry the mandated priorities with newest-first inside each block:
// reports OPEN > RESOLVED > DISMISSED, payouts PENDING > PAID > REJECTED.
// [R64-A] the helpers are hoisted to module scope (verbatim, widened to
// Prisma.WhereInput so the tab-mode continuation clauses below fit) so the
// full payload AND the ?tab= pages run the SAME select/order per tier —
// row shapes and sequences can never diverge between the two modes. The
// orderBy lists append the unique `id` as the final tiebreaker ([R5-B-2]
// house pattern, see api/experiences/route.ts): equal-createdAt groups were
// arbitrarily ordered before, and keyset pagination must not reshuffle
// rows with equal sort keys across a page boundary.
const reportPage = (where: Prisma.ReportWhereInput, take: number) =>
  db.report.findMany({
    where,
    // [A3-12] reporter reduced to the projected columns
    include: { reporter: { select: { id: true, name: true, avatarColor: true } } },
    orderBy: [{ status: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take,
  });
const payoutPage = (where: Prisma.PayoutWhereInput, take: number) =>
  db.payout.findMany({
    where,
    select: {
      id: true,
      amountCents: true,
      method: true,
      status: true,
      createdAt: true,
      hostId: true,
      // [R60-C] rejection note ships to the admin table — parity with the
      // host payout rows, which already serialize it (additive, null = none)
      note: true,
      // [A2-M4/R63] masked destination snapshot (maskDestination output)
      destinationLabel: true,
      // [A3-12] host reduced to the projected column
      host: { select: { name: true } },
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }, { id: "desc" }],
    take,
  });
const experiencePage = (where: Prisma.ExperienceWhereInput, take: number) =>
  db.experience.findMany({
    where,
    select: {
      id: true,
      title: true,
      status: true,
      category: true,
      city: true,
      priceCents: true,
      rating: true,
      featured: true,
      createdAt: true,
      hostId: true,
      images: true,
      // [B-6/R51-N1/R54] ship the stored reject reason to the admin UI
      rejectionNote: true,
      // [A3-12] host reduced to the projected columns
      host: { select: { id: true, name: true } },
      // [F-1/C-5] cap upcoming slots fetched per listing (avoid N×all-slots payloads)
      availability: { where: { startAt: { gte: new Date() } }, orderBy: { startAt: "asc" }, take: 4 },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
// [R64-A] the users/bookings lists were inline in the GET body — hoisted into
// the same module-scope helper family (select verbatim, id tiebreak appended)
const userPage = (where: Prisma.UserWhereInput, take: number) =>
  db.user.findMany({
    where,
    // [A3-12] explicit column whitelist on User — never select passwordHash.
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      accountType: true,
      status: true,
      avatarColor: true,
      isHost: true,
      rating: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
const bookingPage = (where: Prisma.BookingWhereInput, take: number) =>
  db.booking.findMany({
    where,
    select: {
      id: true,
      code: true,
      status: true,
      guests: true,
      totalCents: true,
      createdAt: true,
      slot: { select: { startAt: true } },
      experience: { select: { title: true } },
      // [A3-12] guest/host reduced to the projected columns
      guest: { select: { name: true } },
      host: { select: { name: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });

// ---------- shared row serializers (full payload AND tab pages use the SAME
// mappers so the row shapes can never diverge — [R64-A] hoisted verbatim) ----------

// user rows (safe fields)
function serializeUserRows(
  users: Awaited<ReturnType<typeof userPage>>,
  bookingCountByGuest: Map<string, number>
) {
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    accountType: u.accountType,
    status: u.status,
    avatarColor: u.avatarColor,
    isHost: u.isHost,
    rating: u.rating,
    createdAt: u.createdAt.toISOString(),
    bookingCount: bookingCountByGuest.get(u.id) ?? 0,
  }));
}

// experience rows
function serializeExperienceRows(experiences: Awaited<ReturnType<typeof experiencePage>>) {
  return experiences.map((e) => ({
    id: e.id,
    title: e.title,
    status: e.status,
    category: e.category,
    city: e.city,
    price: centsToDollars(e.priceCents),
    rating: e.rating,
    featured: e.featured,
    createdAt: e.createdAt.toISOString(),
    hostName: e.host.name,
    hostId: e.hostId,
    upcomingSlots: e.availability.length,
    images: parseJsonArray(e.images).slice(0, 1),
    // [B-6/R51-N1/R54] current reject reason for admin-UI prefill (null = none)
    rejectionNote: e.rejectionNote ?? null,
  }));
}

// report rows with target preview
// [R5-B-9] resolve report targets in dedicated batched lookups — the
// take-capped display arrays (users/experiences above) silently miss
// older-but-existing rows, mislabeling them "Unknown user" / "Deleted
// experience" in the moderation queue. POST/REVIEW targets also gain real
// content previews instead of opaque placeholders.
// [R64-A] extracted verbatim so the full payload and ?tab=reports pages
// resolve previews through the SAME batched lookups (shape parity).
async function serializeReportRows(reports: Awaited<ReturnType<typeof reportPage>>) {
  const byType = (t: string) =>
    reports.filter((r) => r.targetType === t).map((r) => r.targetId);
  const [expTargets, userTargets, postTargets, reviewTargets, communityTargets] = await Promise.all([
    db.experience.findMany({
      where: { id: { in: byType("EXPERIENCE") } },
      select: { id: true, title: true, host: { select: { name: true } } },
    }),
    db.user.findMany({
      where: { id: { in: byType("USER") } },
      select: { id: true, name: true, email: true },
    }),
    db.communityPost.findMany({
      where: { id: { in: byType("POST") } },
      // [F21] communityId powers the queue's community deep-link
      select: { id: true, body: true, communityId: true, author: { select: { name: true } } },
    }),
    db.review.findMany({
      where: { id: { in: byType("REVIEW") } },
      // [F21] experienceId powers the queue's experience navigation
      select: { id: true, comment: true, experienceId: true, author: { select: { name: true } } },
    }),
    // [A3-M4/R63] communities are reportable — batched target lookup
    db.community.findMany({
      where: { id: { in: byType("COMMUNITY") } },
      select: { id: true, name: true, memberCount: true },
    }),
  ]);
  const clip = (s: string) => (s.length > 80 ? `${s.slice(0, 80)}…` : s);

  return reports.map((r) => {
    let preview: string | null = null;
    // [F21] navigable target ids alongside the preview: REVIEW -> the
    // review's experienceId, POST -> the post's communityId, EXPERIENCE ->
    // targetId itself. Null when the related row is gone (deleted review/
    // post/listing) so the queue hides navigation for vanished targets.
    // USER rows navigate via targetId to the public profile (R14); the
    // dashboard hides the affordance when the preview is "Unknown user".
    // [A3-M4/R63] COMMUNITY reports navigate to the community itself
    // (communityId = targetId — the same F21 carrier POST reports use).
    let experienceId: string | null = null;
    let communityId: string | null = null;
    if (r.targetType === "EXPERIENCE") {
      const t = expTargets.find((e) => e.id === r.targetId);
      preview = t ? `${t.title} (host: ${t.host.name})` : "Deleted experience";
      if (t) experienceId = r.targetId;
    } else if (r.targetType === "USER") {
      const t = userTargets.find((u) => u.id === r.targetId);
      preview = t ? `${t.name} (${t.email})` : "Unknown user";
    } else if (r.targetType === "POST") {
      const t = postTargets.find((p) => p.id === r.targetId);
      preview = t ? `Post by ${t.author.name}: ${clip(t.body)}` : "Deleted post";
      if (t) communityId = t.communityId;
    } else if (r.targetType === "REVIEW") {
      const t = reviewTargets.find((v) => v.id === r.targetId);
      preview = t ? `Review by ${t.author.name}: ${clip(t.comment)}` : "Deleted review";
      if (t) experienceId = t.experienceId;
    } else if (r.targetType === "COMMUNITY") {
      // [A3-M4/R63] community preview + nav: the report's target IS the
      // community (unlike POST reports, whose communityId is the post's)
      const t = communityTargets.find((c) => c.id === r.targetId);
      preview = t ? `${t.name} — community (${t.memberCount} members)` : "Deleted community";
      if (t) communityId = r.targetId;
    }
    return {
      id: r.id,
      targetType: r.targetType,
      targetId: r.targetId,
      reason: r.reason,
      details: r.details,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      reporter: { id: r.reporter.id, name: r.reporter.name, avatarColor: r.reporter.avatarColor },
      targetPreview: preview,
      // [F21] additive navigable ids (null = no surface / deleted target)
      experienceId,
      communityId,
      // [A3-M5/R63] resolution audit trail (null = still OPEN / legacy rows)
      resolvedById: r.resolvedById ?? null,
      resolvedByName: r.resolvedByName ?? null,
      resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
    };
  });
}

function serializePayoutRows(payouts: Awaited<ReturnType<typeof payoutPage>>) {
  return payouts.map((p) => ({
    id: p.id,
    amount: centsToDollars(p.amountCents),
    method: p.method,
    status: p.status,
    createdAt: p.createdAt.toISOString(),
    hostName: p.host.name,
    hostId: p.hostId,
    // [R60-C] additive: stored rejection note, null stays null (never "")
    note: p.note ?? null,
    // [A2-M4/R63] masked destination snapshot, null = none captured
    destinationLabel: p.destinationLabel ?? null,
  }));
}

// [R64-A] the full payload slices its take:200 booking fetch to 80 rows at
// the call site — the serializer itself maps whatever rows it is given (the
// tab mode passes its own page directly)
function serializeBookingRows(bookings: Awaited<ReturnType<typeof bookingPage>>) {
  return bookings.map((b) => ({
    id: b.id,
    code: b.code,
    status: b.status,
    guests: b.guests,
    totalAmount: centsToDollars(b.totalCents),
    createdAt: b.createdAt.toISOString(),
    startAt: b.slot.startAt.toISOString(),
    experienceTitle: b.experience.title,
    guestName: b.guest.name,
    hostName: b.host?.name ?? null,
  }));
}

// ---------- [R64-A] ?tab= — server-side search / status / keyset pagination ----------
// The full payload caps every list (users 200, experiences 200, reports 100,
// payouts 100, bookings 80), so rows beyond the caps were unreachable from
// the admin console and the client-side search only ever saw the loaded
// slice. With ?tab=<users|experiences|reports|payouts|bookings> the route
// returns ONLY that tab's page — { tab, rows, nextCursor, total } where
// total is the EXACT filtered count (db.count on the same where, mirrored
// in the X-Total-Count response header per the [R23-A7] house pattern) —
// and skips stats/aggregates/other lists/charts entirely (one lean query
// set). The serializers above are reused verbatim, so the row shapes are
// byte-identical to the full payload's arrays.

const ADMIN_TABS = ["users", "experiences", "reports", "payouts", "bookings"] as const;
type AdminTab = (typeof ADMIN_TABS)[number];

// [R64-A] per-tab status enums — the app-layer enum strings straight out of
// prisma/schema.prisma (SQLite keeps enums as validated strings). Users
// exclude DELETED: the anonymized tombstones are kept out of the list and
// every users KPI ([R62-RV]), and the base where below keeps
// `status != DELETED` on every users query, so DELETED is not a filterable
// status here — requesting it would silently return an empty page forever.
const TAB_STATUSES: Record<AdminTab, readonly string[]> = {
  users: ["ACTIVE", "SUSPENDED"],
  experiences: ["PENDING", "APPROVED", "REJECTED", "PAUSED"],
  reports: ["OPEN", "RESOLVED", "DISMISSED"],
  payouts: ["PENDING", "PAID", "REJECTED"],
  bookings: ["CONFIRMED", "CANCELLED", "COMPLETED"],
};

// [R64-A] ORDERING RULING (the "simplest correct option", documented once):
// every tiered tab keeps the merged-tier order the full payload ships
// (TAB_TIERS below), expressed as ordered status sets, and the cursor is the
// last row's composite "<status>|<createdAtIso>|<id>" with a hand-written
// continuation that mirrors the merged sequence lexicographically —
// statuses in LATER tiers (a rank ABOVE the cursor's tier) all come after
// the cursor, the cursor's own tier continues by (createdAt desc, id desc)
// keyset, and earlier tiers are exhausted. reports/payouts decompose into
// single-status tiers (OPEN|RESOLVED|DISMISSED, PENDING|PAID|REJECTED) —
// a byte-identical sequence to the existing two-tier merge (actionable tier
// first, then the tail's status-ordered blocks). experiences keep the real
// two tiers ([R62-C/6] PENDING queue first, then the status-mixed settled
// tail newest-first). users/bookings are flat createdAt-desc lists (null) —
// their cursor is the two-part "<createdAtIso>|<id>". With an explicit
// status filter every row shares the status, so the merged order degenerates
// to a single flat (createdAt desc, id desc) query — the brief's sanctioned
// simplification — and the cursor's status part is validated but otherwise
// ignored (the keyset lives on createdAt+id inside the filtered set).
const TAB_TIERS: Record<AdminTab, string[][] | null> = {
  users: null,
  experiences: [["PENDING"], ["APPROVED", "REJECTED", "PAUSED"]],
  reports: [["OPEN"], ["RESOLVED"], ["DISMISSED"]],
  payouts: [["PENDING"], ["PAID"], ["REJECTED"]],
  bookings: null,
};

// [R64-A] the flat continuation clause — rows strictly AFTER (createdAt, id)
// in the [createdAt desc, id desc] order. Written once; each tab branch
// embeds it in its model's where literal (Prisma types the clause at the
// call site — the shape is structurally identical for all five models).
function keysetAfter(keyset: { createdAt: Date; id: string }) {
  return {
    OR: [
      { createdAt: { lt: keyset.createdAt } },
      { AND: [{ createdAt: keyset.createdAt }, { id: { lt: keyset.id } }] },
    ],
  };
}

// [R64-A] tiered-tab page fetch: walk the tiers in merged order spending the
// remaining budget tier by tier (the same budget-fill the full payload's
// two-tier merge uses — an early tier that fills the page hides the later
// ones). A cursor marks where the previous page stopped: tiers BEFORE the
// cursor's tier are exhausted (skipped), the cursor's own tier continues by
// keyset, later tiers start from the top. `fetchTier` receives the tier
// index and, only for the cursor's own tier, the parsed keyset — the where
// building (with the tab's q/status filters) lives at the call site so each
// model's WhereInput is typed by its own literal there.
async function fetchTieredPage<Row>(
  fetchTier: (
    tier: number,
    keyset: { createdAt: Date; id: string } | null,
    take: number
  ) => Promise<Row[]>,
  tierCount: number,
  cursorTier: number,
  cursorKeyset: { createdAt: Date; id: string } | null,
  limit: number
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let tier = 0; tier < tierCount; tier++) {
    if (rows.length >= limit) break;
    if (cursorTier > tier) continue; // exhausted by the cursor's page
    rows.push(
      ...(await fetchTier(tier, cursorTier === tier ? cursorKeyset : null, limit - rows.length))
    );
  }
  return rows;
}

// [R64-A] optimistic nextCursor: the last row's composite key when the page
// filled the budget (a final exactly-full page yields a cursor whose NEXT
// page is empty — the standard cursor-pagination tradeoff, the client
// id-dedupes and hides the button then); null when the page came up short
// (every tier exhausted its remainder — this IS the last page).
function tabCursor(
  tab: AdminTab,
  rows: { id: string; status: string; createdAt: Date }[],
  limit: number
): string | null {
  if (rows.length < limit) return null;
  const last = rows[rows.length - 1];
  return TAB_TIERS[tab]
    ? `${last.status}|${last.createdAt.toISOString()}|${last.id}`
    : `${last.createdAt.toISOString()}|${last.id}`;
}

export async function GET(req: NextRequest) {
  try {
    const admin = await requireRole("ADMIN");
    // [R64-A] light admin-scoped throttle for the list read — the GET was
    // unthrottled while the console auto-refreshes every 30s, and the tab
    // pages add debounced search fetches on top; 120/min keyed on the admin
    // id matches the conversations-GET budget (sibling house pattern).
    const rl = rateLimit(`admin-overview:${admin.id}`, 120, 60_000);
    if (!rl.allowed)
      return fail(`Too many requests. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn), // [B18]
      });

    const sp = req.nextUrl.searchParams;

    // [R64-A] tab mode — q/status/cursor/limit only apply WITH a tab; with
    // none of them the full payload below is returned exactly as before
    // (byte-shape-compatible: same keys, same caps, same two-tier orderings).
    const tabParam = sp.get("tab");
    if (tabParam) {
      if (!(ADMIN_TABS as readonly string[]).includes(tabParam))
        return fail("Unknown tab", 400);
      const tab = tabParam as AdminTab;

      // q — server-side search, trimmed, capped at 100 chars. SQLite
      // `contains` is ASCII case-insensitive by default, matching the
      // lowercase client-side search this replaces (and finally reaching
      // rows beyond the old take caps).
      const q = (sp.get("q") ?? "").trim().slice(0, 100);

      // status — single value validated against the tab's schema enum;
      // absent/empty = all statuses
      const statusRaw = sp.get("status");
      if (statusRaw && !TAB_STATUSES[tab].includes(statusRaw))
        return fail(`Invalid status filter for the ${tab} tab`, 400);
      const status = statusRaw || null;

      // limit — clamp 20..100, default 50 (intParam is the house sanitizer)
      const limit = intParam(sp, "limit", 50, 20, 100);

      // cursor — the opaque continuation token (see TAB_TIERS ruling for the
      // encoding). Malformed values 400 rather than silently resetting to
      // page 1: a silent reset would duplicate rows in an appending client.
      const cursorRaw = sp.get("cursor");
      let cursorTier = -1;
      let cursorKeyset: { createdAt: Date; id: string } | null = null;
      if (cursorRaw) {
        const parts = cursorRaw.split("|");
        const tiers = TAB_TIERS[tab];
        if (tiers ? parts.length !== 3 : parts.length !== 2)
          return fail("Invalid cursor", 400);
        const cStatus = tiers ? parts[0] : null;
        const cIso = tiers ? parts[1] : parts[0];
        const cId = tiers ? parts[2] : parts[1];
        const cDate = new Date(cIso);
        if (!cId || Number.isNaN(cDate.getTime())) return fail("Invalid cursor", 400);
        if (cStatus && tiers) {
          if (!TAB_STATUSES[tab].includes(cStatus)) return fail("Invalid cursor", 400);
          cursorTier = tiers.findIndex((t) => t.includes(cStatus));
        }
        cursorKeyset = { createdAt: cDate, id: cId };
      }

      switch (tab) {
        // [R64-A] users tab — flat createdAt-desc keyset over the
        // [R62-RV] DELETED-excluded base; q searches name+email (the exact
        // fields the client-side search used to filter).
        case "users": {
          const and: Prisma.UserWhereInput[] = [{ status: { not: "DELETED" } }];
          if (q)
            and.push({ OR: [{ name: { contains: q } }, { email: { contains: q } }] });
          if (status) and.push({ status });
          // [R64-A/RV-F2] the total/X-Total-Count contract is the EXACT
          // filtered count — the keyset continuation is appended ONLY to the
          // page's where, never the count's (the count previously included
          // keysetAfter, so a Load-more page served the remaining-rows count
          // and "Showing X of Y" read e.g. 87 of 37 — the tiered tabs already
          // counted on the cursor-free base). 
          const countWhere: Prisma.UserWhereInput = { AND: and };
          if (cursorKeyset) and.push(keysetAfter(cursorKeyset));
          const where: Prisma.UserWhereInput = { AND: and };
          const [total, users] = await Promise.all([
            db.user.count({ where: countWhere }),
            userPage(where, limit),
          ]);
          // [R64-A] bookingCount for the page — groupBy bounded to the
          // page's guest ids (the full payload keeps its whole-table groupBy
          // because every loaded row needs its count)
          const counts = await db.booking.groupBy({
            by: ["guestId"],
            where: { guestId: { in: users.map((u) => u.id) } },
            _count: true,
          });
          const bookingCountByGuest = new Map(counts.map((r) => [r.guestId, r._count]));
          const rows = serializeUserRows(users, bookingCountByGuest);
          return ok(
            { tab, rows, nextCursor: tabCursor(tab, users, limit), total },
            200,
            { "X-Total-Count": String(total) }
          );
        }

        // [R64-A] experiences tab — q searches title/city/category + the
        // host relation's name; no status filter walks the [R62-C/6]
        // PENDING-first merged tiers, a status filter runs the flat
        // single-tier page.
        case "experiences": {
          const and: Prisma.ExperienceWhereInput[] = [];
          if (q)
            and.push({
              OR: [
                { title: { contains: q } },
                { city: { contains: q } },
                { category: { contains: q } },
                { host: { name: { contains: q } } },
              ],
            });
          if (status) and.push({ status });
          const baseWhere: Prisma.ExperienceWhereInput = { AND: and };
          const total = await db.experience.count({ where: baseWhere });
          const tiers = TAB_TIERS.experiences!;
          let experiences: Awaited<ReturnType<typeof experiencePage>>;
          if (status) {
            experiences = await experiencePage(
              cursorKeyset ? { AND: [...and, keysetAfter(cursorKeyset)] } : baseWhere,
              limit
            );
          } else {
            experiences = await fetchTieredPage(
              (tier, keyset, take) =>
                experiencePage(
                  {
                    AND: [
                      ...and,
                      { status: { in: tiers[tier] } },
                      ...(keyset ? [keysetAfter(keyset)] : []),
                    ],
                  },
                  take
                ),
              tiers.length,
              cursorTier,
              cursorKeyset,
              limit
            );
          }
          const rows = serializeExperienceRows(experiences);
          return ok(
            { tab, rows, nextCursor: tabCursor(tab, experiences, limit), total },
            200,
            { "X-Total-Count": String(total) }
          );
        }

        // [R64-A] reports tab — q searches reason/details/targetId/
        // resolvedByName; tier walk = OPEN > RESOLVED > DISMISSED (the
        // full payload's merged order) with newest-first inside each.
        case "reports": {
          const and: Prisma.ReportWhereInput[] = [];
          if (q)
            and.push({
              OR: [
                { reason: { contains: q } },
                { details: { contains: q } },
                { targetId: { contains: q } },
                { resolvedByName: { contains: q } },
              ],
            });
          if (status) and.push({ status });
          const baseWhere: Prisma.ReportWhereInput = { AND: and };
          const total = await db.report.count({ where: baseWhere });
          const tiers = TAB_TIERS.reports!;
          let reports: Awaited<ReturnType<typeof reportPage>>;
          if (status) {
            reports = await reportPage(
              cursorKeyset ? { AND: [...and, keysetAfter(cursorKeyset)] } : baseWhere,
              limit
            );
          } else {
            reports = await fetchTieredPage(
              (tier, keyset, take) =>
                reportPage(
                  {
                    AND: [
                      ...and,
                      { status: { in: tiers[tier] } },
                      ...(keyset ? [keysetAfter(keyset)] : []),
                    ],
                  },
                  take
                ),
              tiers.length,
              cursorTier,
              cursorKeyset,
              limit
            );
          }
          const rows = await serializeReportRows(reports);
          return ok(
            { tab, rows, nextCursor: tabCursor(tab, reports, limit), total },
            200,
            { "X-Total-Count": String(total) }
          );
        }

        // [R64-A] payouts tab — q searches the host relation's name, method,
        // note, destinationLabel; tier walk = PENDING > PAID > REJECTED
        // (the full payload's merged order) with newest-first inside each.
        case "payouts": {
          const and: Prisma.PayoutWhereInput[] = [];
          if (q)
            and.push({
              OR: [
                { method: { contains: q } },
                { note: { contains: q } },
                { destinationLabel: { contains: q } },
                { host: { name: { contains: q } } },
              ],
            });
          if (status) and.push({ status });
          const baseWhere: Prisma.PayoutWhereInput = { AND: and };
          const total = await db.payout.count({ where: baseWhere });
          const tiers = TAB_TIERS.payouts!;
          let payouts: Awaited<ReturnType<typeof payoutPage>>;
          if (status) {
            payouts = await payoutPage(
              cursorKeyset ? { AND: [...and, keysetAfter(cursorKeyset)] } : baseWhere,
              limit
            );
          } else {
            payouts = await fetchTieredPage(
              (tier, keyset, take) =>
                payoutPage(
                  {
                    AND: [
                      ...and,
                      { status: { in: tiers[tier] } },
                      ...(keyset ? [keysetAfter(keyset)] : []),
                    ],
                  },
                  take
                ),
              tiers.length,
              cursorTier,
              cursorKeyset,
              limit
            );
          }
          const rows = serializePayoutRows(payouts);
          return ok(
            { tab, rows, nextCursor: tabCursor(tab, payouts, limit), total },
            200,
            { "X-Total-Count": String(total) }
          );
        }

        // [R64-A] bookings tab — flat createdAt-desc keyset; q searches
        // code + the guest/host/experience relation names/titles.
        case "bookings": {
          const and: Prisma.BookingWhereInput[] = [];
          if (q)
            and.push({
              OR: [
                { code: { contains: q } },
                { guest: { name: { contains: q } } },
                { host: { name: { contains: q } } },
                { experience: { title: { contains: q } } },
              ],
            });
          if (status) and.push({ status });
          // [R64-A/RV-F2] same as the users tab — the count keeps the
          // cursor-free base so X-Total-Count stays the exact filtered total
          // on continuation pages (header-only surface here, but the
          // contract is the contract)
          const countWhere: Prisma.BookingWhereInput = { AND: and };
          if (cursorKeyset) and.push(keysetAfter(cursorKeyset));
          const where: Prisma.BookingWhereInput = { AND: and };
          const [total, bookings] = await Promise.all([
            db.booking.count({ where: countWhere }),
            bookingPage(where, limit),
          ]);
          const rows = serializeBookingRows(bookings);
          return ok(
            { tab, rows, nextCursor: tabCursor(tab, bookings, limit), total },
            200,
            { "X-Total-Count": String(total) }
          );
        }
      }
    }

    const now = new Date();

    const [
      users,
      experiences,
      bookings,
      reports,
      payouts,
      paidAgg,
      refundAgg,
      serviceFeeAgg,
      bookingCountsByGuest,
      // [B3][A1-3] exact entity counts — never derived from the truncated
      // take:200/100 display lists below
      usersTotal,
      hostsTotal,
      businessesTotal,
      suspendedUsersTotal,
      approvedExperiencesTotal,
      pendingExperiencesTotal,
      activeBookingsTotal,
      openReportsTotal,
    ] = await Promise.all([
      // [A3-12] explicit column whitelist on User — never select passwordHash.
      // [R62-RV] DELETED tombstones are anonymized and un-actionable — they
      // stay out of the users list and every users KPI (ALL/HOSTS/BUSINESS/
      // SUSPENDED pills would otherwise count corpses the admin cannot act on).
      userPage({ status: { not: "DELETED" } }, 200),
      // [R62-C/6] PENDING listings front the approval queue, then the rest
      // newest-first — a pending review older than the newest 200 settled
      // listings can no longer be invisible.
      experiencePage({ status: "PENDING" }, 200).then(async (pendingRows) => {
        if (pendingRows.length >= 200) return pendingRows;
        const tail = await experiencePage(
          { status: { in: ["APPROVED", "REJECTED", "PAUSED"] } },
          200 - pendingRows.length
        );
        return [...pendingRows, ...tail];
      }),
      bookingPage({}, 200),
      // [R62-C/6] OPEN reports first (newest-first), then the RESOLVED >
      // DISMISSED tail — an older OPEN report can no longer hide behind
      // newer closed rows while the open-reports KPI counts it.
      reportPage({ status: "OPEN" }, 100).then(async (openRows) => {
        if (openRows.length >= 100) return openRows;
        const tail = await reportPage(
          { status: { in: ["RESOLVED", "DISMISSED"] } },
          100 - openRows.length
        );
        return [...openRows, ...tail];
      }),
      // [R62-C/6] PENDING payouts before the settled PAID/REJECTED tail —
      // the transfer queue can no longer be pushed out of the window by
      // history.
      payoutPage({ status: "PENDING" }, 100).then(async (pendingRows) => {
        if (pendingRows.length >= 100) return pendingRows;
        const tail = await payoutPage(
          { status: { in: ["PAID", "REJECTED"] } },
          100 - pendingRows.length
        );
        return [...pendingRows, ...tail];
      }),
      // [F-1/C-5] aggregates instead of loading 500 payment rows into memory.
      // Round-4 audit [A-F5]: GMV must include fully-refunded payments — the
      // old filter excluded them while `refunds` still summed their
      // refundAmount, making gmv − refunds under-count net cash by exactly
      // each fully-refunded amount. Classic gross-of-refunds GMV (any captured
      // payment) keeps net = gmv − refunds exact and matches the monthly chart,
      // which counts booked totalAmount before refunds. FAILED payments never
      // captured cash and stay excluded (serviceRevenue keeps excluding
      // REFUNDED — full refunds return the service fee too).
      db.payment.aggregate({
        where: { status: { in: ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"] } },
        _sum: { amountCents: true },
      }),
      db.payment.aggregate({ _sum: { refundCents: true } }),
      // [C-7] service revenue = actual Booking.serviceFee collected (the old
      // payments.amount * 0.12 estimate overstated revenue by 12%)
      // [T2] the payment relation-filter semantics are preserved verbatim —
      // only the summed column moved to integer cents.
      db.booking.aggregate({
        where: { payment: { status: { in: ["PAID", "PARTIALLY_REFUNDED"] } } },
        _sum: { serviceFeeCents: true },
      }),
      // [B-16] booking counts per guest via SQL GROUP BY instead of per-user JS loops
      db.booking.groupBy({ by: ["guestId"], _count: true }),
      // [B3] exact counts behind the stats card (the findMany lists above are
      // display-only and capped, so filter().length would undercount)
      db.user.count({ where: { status: { not: "DELETED" } } }),
      db.user.count({ where: { isHost: true, accountType: "INDIVIDUAL", status: { not: "DELETED" } } }),
      db.user.count({ where: { accountType: "BUSINESS", status: { not: "DELETED" } } }),
      db.user.count({ where: { status: "SUSPENDED" } }),
      db.experience.count({ where: { status: "APPROVED" } }),
      db.experience.count({ where: { status: "PENDING" } }),
      db.booking.count({ where: { status: { not: "CANCELLED" } } }),
      db.report.count({ where: { status: "OPEN" } }),
    ]);

    // stats — [T2] int sums converted to wire dollars once at the boundary
    const gmv = centsToDollars(paidAgg._sum.amountCents ?? 0);
    const refunds = centsToDollars(refundAgg._sum.refundCents ?? 0);
    const serviceRevenue = centsToDollars(serviceFeeAgg._sum.serviceFeeCents ?? 0);
    const bookingCountByGuest = new Map(
      bookingCountsByGuest.map((r) => [r.guestId, r._count])
    );

    const signupsByMonth: { month: string; count: number }[] = [];
    const bookingsByMonth: { month: string; bookings: number; gmv: number }[] = [];
    // [B3][B12] chart buckets come from exact count/aggregate queries over UTC
    // month windows (previously they were filtered out of the take:200 arrays,
    // which silently dropped older rows AND used server-local month boundaries)
    // [A3-10] the 12 queries used to run sequentially (await-per-month inside
    // a for loop); they are independent, so all 12 now run in one Promise.all
    // with identical result shapes.
    const utcYear = now.getUTCFullYear();
    const utcMonth = now.getUTCMonth();
    const monthBuckets = Array.from({ length: 6 }, (_, idx) => {
      const i = 5 - idx; // oldest first, same ordering as the previous loop
      const monthStart = new Date(Date.UTC(utcYear, utcMonth - i, 1));
      const monthEnd = new Date(Date.UTC(utcYear, utcMonth - i + 1, 1));
      const label = monthStart.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
      return { monthStart, monthEnd, label };
    });
    const monthRows = await Promise.all(
      monthBuckets.map(({ monthStart, monthEnd }) =>
        Promise.all([
          db.user.count({ where: { createdAt: { gte: monthStart, lt: monthEnd } } }),
          db.booking.aggregate({
            where: { createdAt: { gte: monthStart, lt: monthEnd }, status: { not: "CANCELLED" } },
            _count: true,
            _sum: { totalCents: true },
          }),
        ])
      )
    );
    monthBuckets.forEach(({ label }, idx) => {
      const [signupCount, bookingAgg] = monthRows[idx];
      signupsByMonth.push({ month: label, count: signupCount });
      bookingsByMonth.push({
        month: label,
        bookings: bookingAgg._count,
        gmv: centsToDollars(bookingAgg._sum.totalCents ?? 0),
      });
    });

    const stats = {
      users: usersTotal, // [B3] exact count, not users.length from the capped list
      hosts: hostsTotal,
      businesses: businessesTotal,
      suspendedUsers: suspendedUsersTotal,
      experiences: approvedExperiencesTotal,
      pendingExperiences: pendingExperiencesTotal,
      bookings: activeBookingsTotal,
      gmv: Math.round(gmv * 100) / 100,
      revenue: Math.round(serviceRevenue * 100) / 100,
      refunds: Math.round(refunds * 100) / 100,
      openReports: openReportsTotal,
      signupsByMonth,
      bookingsByMonth,
    };

    const userRows = serializeUserRows(users, bookingCountByGuest);
    const expRows = serializeExperienceRows(experiences);
    const reportRows = await serializeReportRows(reports);
    const payoutRows = serializePayoutRows(payouts);
    const bookingRows = serializeBookingRows(bookings.slice(0, 80));

    return ok({ stats, users: userRows, experiences: expRows, reports: reportRows, payouts: payoutRows, bookings: bookingRows });
  } catch (e) {
    return handleError(e);
  }
}
