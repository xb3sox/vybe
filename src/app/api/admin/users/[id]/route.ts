import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireRole } from "@/lib/auth";
import { autoCancelFutureBookingsForExperience } from "@/lib/moderation";

// ---------- PATCH /api/admin/users/:id (suspend / activate / change role) ----------
const schema = z.object({
  action: z.enum(["suspend", "activate", "promote_host", "demote_host"]),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireRole("ADMIN");
    // [R5-D-4] admin mutations were the last unthrottled writes: a runaway
    // dashboard loop could hammer SQLite's single-writer lock indefinitely.
    const rl = rateLimit(`admin-op:${admin.id}`, 60, 60_000);
    if (!rl.allowed)
      return fail(`Too many admin operations. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const { id } = await params;
    const { action } = schema.parse(await req.json());

    if (id === admin.id) return fail("You cannot moderate your own account", 400);

    const target = await db.user.findUnique({ where: { id } });
    if (!target) return fail("User not found", 404);
    if (target.role === "ADMIN")
      return fail("Admin accounts cannot be moderated here", 400);

    if (action === "suspend") {
      // [B1][A1-1] capture the affected listing ids BEFORE pausing so each one
      // gets the same auto-cancel treatment as the admin experiences route.
      // [R35-F4] bounded like the jobs-tick scans (take caps).
      const affected = await db.experience.findMany({
        where: { hostId: id, status: "APPROVED" },
        select: { id: true },
        take: 200,
      });
      await db.$transaction(async (tx) => {
        // [B1] bump tokenVersion so every previously-issued JWT dies instantly:
        // a suspended user must not keep valid tokens / live sockets until their
        // next request happens to re-check status (same pattern as logout)
        await tx.user.update({
          where: { id },
          data: { status: "SUSPENDED", tokenVersion: { increment: 1 } },
        });
        // hide their listings, flagged as admin-suspended [A-11/C-8] so that
        // `activate` can restore exactly these (host-self-paused listings stay PAUSED)
        await tx.experience.updateMany({
          where: { hostId: id, status: "APPROVED" },
          data: { status: "PAUSED", suspendedByAdmin: true, pausedBySuspension: true },
        });
      });
      // [B1] auto-cancel future confirmed bookings per affected listing
      // (isolated per-booking transactions, kept outside the pause transaction)
      for (const e of affected)
        await autoCancelFutureBookingsForExperience(
          e.id,
          "Listing removed: host account suspended by platform moderation"
        );
    } else if (action === "activate") {
      // [R62-RV-M1] a deleted account is anonymized and unrecoverable —
      // activating would resurrect a tombstone (see profile DELETE).
      if (target.status === "DELETED")
        return fail("This account was deleted and cannot be restored.", 409);
      await db.user.update({ where: { id }, data: { status: "ACTIVE" } });
      // [R5-A-1] restore ONLY listings that THIS suspension paused. The
      // pausedBySuspension marker is written exclusively by the suspend action
      // above, so admin-rejected / admin-paused / host-self-paused listings can
      // never be silently resurrected to bookable APPROVED by an activate.
      if (target.isHost) {
        await db.experience.updateMany({
          where: { hostId: id, pausedBySuspension: true, status: "PAUSED" },
          data: { status: "APPROVED", suspendedByAdmin: false, pausedBySuspension: false },
        });
      }
      // clear leftover restore markers (e.g. host re-demoted mid-suspension or
      // rows that moved to another state while the account was suspended)
      await db.experience.updateMany({
        where: { hostId: id, pausedBySuspension: true },
        data: { pausedBySuspension: false },
      });
    } else if (action === "promote_host") {
      // [R62-C/RV-M1] never promote a locked or deleted account: the
      // "You're now a host" notification would land in an inbox the user
      // cannot sign in to read, and a suspended host would mint listings
      // nobody can honour (their approval path is separately blocked by
      // [A-F1]). Restore first.
      if (target.status !== "ACTIVE")
        return fail("Restore this account first.", 409);
      await db.user.update({
        where: { id },
        data: {
          isHost: true,
          role: target.accountType === "BUSINESS" ? "BUSINESS" : "HOST",
          hostRevokedByAdmin: false, // [R5-D-3] explicit admin re-approval lifts the demotion gate
        },
      });
    } else if (action === "demote_host") {
      // [R62-RV-M1] demoting a deleted tombstone is a no-op that would still
      // mint an auto-cancel scan over an anonymized host — reject instead.
      if (target.status === "DELETED")
        return fail("This account was deleted and cannot be modified.", 409);
      // [B1][C-7/B-16] an ex-host must not keep bookable listings: pause live ones.
      // [R35-F4] bounded like the suspend scan above; beyond-cap rows would be
      // left visible until a retry tick — not expected at product scale.
      const affected = await db.experience.findMany({
        where: { hostId: id, status: "APPROVED" },
        select: { id: true },
        take: 200,
      });
      await db.$transaction(async (tx) => {
        // [B1] NOTE: demote does NOT bump tokenVersion: the user remains a valid
        // GUEST with an intact session; only their HOST access is revoked here.
        // Session revocation is reserved for suspension (above).
        await tx.user.update({
          where: { id },
          data: { isHost: false, role: "GUEST", hostRevokedByAdmin: true },
        });
        await tx.experience.updateMany({
          where: { hostId: id, status: "APPROVED" },
          // [R5-A-1] demote-paused rows must NOT restore on a later activate:
          // only the suspend action writes the restore marker
          data: { status: "PAUSED", suspendedByAdmin: true, pausedBySuspension: false },
        });
      });
      for (const e of affected)
        await autoCancelFutureBookingsForExperience(
          e.id,
          "Listing removed: host status revoked by platform moderation"
        );
    }

    await db.notification.create({
      data: {
        userId: id,
        type: "ADMIN",
        title:
          action === "suspend"
            ? "Account suspended"
            : action === "activate"
              ? "Account restored"
              : action === "promote_host"
                ? "You're now a host"
                : "Host access removed",
        body:
          action === "suspend"
            ? "Your account has been suspended by our trust & safety team."
            : action === "activate"
              ? "Welcome back, your account is active again."
              : action === "promote_host"
                ? "You can now create and manage experiences on VYBE."
                : "Contact support if you believe this is a mistake.",
      },
    });

    return ok({ done: true });
  } catch (e) {
    return handleError(e);
  }
}
