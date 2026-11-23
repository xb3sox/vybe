import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";
import { NOTIFICATIONS_PAGE_SIZE } from "@/lib/constants";

// ---------- GET notifications ----------
// [B-16/R51] keyset pagination: the optional `cursor` param ("<createdAtISO>|<id>"
// of the last row the client holds — the orderBy pair, so pages stay gapless)
// appends the next 30 older rows; the response gains `nextCursor` (null when
// exhausted) ADDITIVELY. The default no-cursor call returns the first 30 +
// unread as before, EXCEPT the orderBy gained an `id: "desc"` tiebreaker
// ([W6/R51-review] — createdAt-tied createMany batches could previously
// present in unstable order; not byte-order-identical, but deterministic).
export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const sp = req.nextUrl.searchParams;
    const cursorRaw = sp.get("cursor"); // [B-16/R51] keyset cursor

    // decode + validate; garbage → 422 like any other malformed param
    let cursor: { createdAt: Date; id: string } | null = null;
    if (cursorRaw) {
      const sep = cursorRaw.indexOf("|");
      const createdAt = sep > 0 ? new Date(cursorRaw.slice(0, sep)) : null;
      const id = sep > 0 ? cursorRaw.slice(sep + 1) : "";
      if (!id || !createdAt || Number.isNaN(createdAt.getTime()))
        return fail("Invalid cursor", 422);
      cursor = { createdAt, id };
    }

    const [rows, unread] = await Promise.all([
      db.notification.findMany({
        // strict keyset where: older than the cursor row, or tied on
        // createdAt with a lower id — mirrors the orderBy pair below exactly
        where: cursor
          ? {
              userId: user.id,
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            }
          : { userId: user.id },
        // [B-16/R51] id tiebreaker ([R5-B-2] class fix): createdAt alone is
        // not unique (createMany batches can share a timestamp), so cursor
        // pages stay gapless and ordering deterministic
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        // every page (page-1 included) fetches take+1 so one peek row flags
        // "more exist" (conversations [B2] pattern); page-1 kept take:30 in
        // R51, which made hasMore impossible on page 1 — the Load older
        // footer never rendered for users past 30 notifications
        // ([B-16/R51]/R54 in-cycle fix, found by the R54 bell-guard E2E).
        // [R55/R54-W3] the 30/31 literals are now the shared
        // NOTIFICATIONS_PAGE_SIZE constant (src/lib/constants.ts — neutral
        // module: the Navbar bell reads it client-side for its deep-list
        // guard), so route take and the client keep-test can never drift.
        take: NOTIFICATIONS_PAGE_SIZE + 1,
      }),
      db.notification.count({ where: { userId: user.id, read: false } }),
    ]);

    // [R55/R54-W3] peek-row math on the shared constant (was `> 30` / slice(0, 30))
    const hasMore = rows.length > NOTIFICATIONS_PAGE_SIZE;
    const items = hasMore ? rows.slice(0, NOTIFICATIONS_PAGE_SIZE) : rows;
    const last = items.length > 0 ? items[items.length - 1] : null;

    return ok({
      notifications: items.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        link: n.link,
        read: n.read,
        createdAt: n.createdAt.toISOString(),
      })),
      unread,
      // [B-16/R51] echo back for the next ?cursor= call; null when exhausted
      nextCursor: hasMore && last ? `${last.createdAt.toISOString()}|${last.id}` : null,
    });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- PATCH mark read (by id, by type, or all) ----------
// [B23][A1-15] whitelist `type` to the notification types actually produced by
// the codebase (grep of every notification.create/createMany call) — a garbage
// type string now 422s instead of silently matching nothing.
const NOTIFICATION_TYPES = [
  "ADMIN", // registration + admin moderation notices
  "MESSAGE", // new chat message
  "NEW_BOOKING", // host: booking received
  "BOOKING_CONFIRMED", // guest: booking confirmed
  "BOOKING_CANCELED", // cancellation (guest/host paths)
  "BOOKING_AMENDED", // [B-9] party-size amendment (guest/host paths)
  "COMPLETION", // auto-complete job
  "REVIEW_RECEIVED", // host: new review
  "PAYOUT", // payout requested/sent/rejected
  "REMINDER", // [B-3/R33] pre-event reminder job (24h/2h)
  "COMMUNITY", // [B-4/R41] new-post fanout (muted memberships excluded)
] as const;

const patchSchema = z.object({
  id: z.string().optional(),
  type: z.enum(NOTIFICATION_TYPES).optional(),
  // [R62-D4] optional deep-link filter: notification rows carry their
  // destination link (MESSAGE rows → "/conversations/<id>"), so the chat view
  // can consume exactly ONE thread's rows instead of every conversation's.
  // Additive and combinable with `type`; absent → the previous behavior for
  // every existing caller shape (id / type / {}).
  link: z.string().min(1).max(500).optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireUser();
    // Round-4 audit [D-F6]: unthrottled read-marker writes — a misbehaving
    // client could hammer single-writer SQLite. 60/min is far above any real
    // UI cadence (bell click + per-message mark-read).
    const rl = rateLimit(`notif:${user.id}`, 60, 60_000);
    if (!rl.allowed)
      return fail(`Too many updates. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const raw = await req.json().catch(() => ({}));
    const body = patchSchema.parse(raw); // ZodError → 422 via handleError
    if (body.id) {
      await db.notification.updateMany({
        where: { id: body.id, userId: user.id },
        data: { read: true },
      });
    } else if (body.type !== undefined || body.link !== undefined) {
      // mark every unread notification of a given type — optionally narrowed
      // to one deep-link ([R62-D4] so a MESSAGE sweep cannot consume another
      // conversation's bell rows) — as read
      await db.notification.updateMany({
        where: {
          userId: user.id,
          read: false,
          ...(body.type !== undefined ? { type: body.type } : {}),
          ...(body.link !== undefined ? { link: body.link } : {}),
        },
        data: { read: true },
      });
    } else {
      await db.notification.updateMany({
        where: { userId: user.id, read: false },
        data: { read: true },
      });
    }
    const unread = await db.notification.count({
      where: { userId: user.id, read: false },
    });
    return ok({ unread });
  } catch (e) {
    return handleError(e);
  }
}
