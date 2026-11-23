import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api-helpers";
import { requireRole } from "@/lib/auth";
import { autoCancelFutureBookingsForExperience } from "@/lib/moderation";

// ---------- PATCH /api/admin/experiences/:id (approve / reject / feature / pause) ----------
const schema = z.object({
  action: z.enum(["approve", "reject", "feature", "unfeature", "pause"]),
  note: z.string().max(300).optional(),
});

// [A1-19] reject/pause must not leave guests holding CONFIRMED bookings on a
// hidden listing: auto-cancel future confirmed bookings with a full refund.
// [B1] logic lives in src/lib/moderation.ts so user-level moderation
// (suspend / demote_host) reuses the identical per-booking behavior.

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireRole("ADMIN");
    // [R5-D-4] shared admin-op budget (mirrors admin/users)
    const rl = rateLimit(`admin-op:${admin.id}`, 60, 60_000);
    if (!rl.allowed)
      return fail(`Too many admin operations. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const { id } = await params;
    const { action, note } = schema.parse(await req.json());
    // [B-6/R51] sanitize the reject note BEFORE it lands on the row — trim
    // and null when empty (never fabricate a reason, never persist whitespace
    // junk for the host dashboard card to render). [W5/R51-review] the zod
    // schema's max(300) is the real bound; slice(300) below is the redundant
    // belt-and-braces so the two caps can never disagree silently.
    const rejectionNote = (note ?? "").trim().slice(0, 300) || null;

    const exp = await db.experience.findUnique({
      where: { id },
      include: { host: { select: { status: true, isHost: true } } },
    });
    if (!exp) return fail("Experience not found", 404);

    // [R62-C/self-dealing] parity with the users route's own-account block
    // (`id === admin.id` there): an admin must not moderate their own listing
    // — approve/reject/pause/feature/unfeature are all self-dealing surfaces
    // on a listing they host.
    if (exp.hostId === admin.id)
      return fail("You can't moderate your own listing.", 403);

    // Round-4 audit [A-F1]: suspend/demote only pause APPROVED listings, so a
    // PENDING listing from a since-suspended (or since-demoted) host can sit in
    // the queue. Approving it would mint a bookable listing nobody can honour:
    // the host cannot fulfil bookings and no mitigation would fire (moderation
    // only auto-cancels at suspend/pause/reject time). Refuse the approval.
    // [R62-RV-M1] "not ACTIVE" also covers DELETED tombstone hosts (account
    // deletion anonymizes the row and pauses listings — never re-approvable).
    if (action === "approve" && (exp.host.status !== "ACTIVE" || !exp.host.isHost))
      return fail(
        "The host's account is suspended or no longer a host, so approve is not available",
        409
      );

    if (action === "approve")
      await db.experience.update({
        where: { id },
        data: { status: "APPROVED", suspendedByAdmin: false, rejectionNote: null }, // [A1-3] approval clears the admin lock; [B-6/R51] and any stale reject reason
      });
    else if (action === "reject")
      await db.experience.update({
        where: { id },
        data: { status: "REJECTED", suspendedByAdmin: true, rejectionNote }, // [A1-3] host cannot self-re-approve a rejected listing; [B-6/R51] reason survives on the row
      });
    else if (action === "pause")
      await db.experience.update({
        where: { id },
        data: { status: "PAUSED", suspendedByAdmin: true, rejectionNote: null }, // [A1-3] host cannot self-resume an admin-paused listing; [B-6/R51] no stale reason on a non-rejected row
      });
    else if (action === "feature")
      await db.experience.update({ where: { id }, data: { featured: true, rejectionNote: null } }); // [B-6/R51] defensive: a stale reason must not survive any admin path
    else if (action === "unfeature")
      await db.experience.update({ where: { id }, data: { featured: false, rejectionNote: null } });

    // [A1-19] hidden listings must not keep bookable future bookings
    if (action === "reject" || action === "pause")
      await autoCancelFutureBookingsForExperience(id);

    const titles: Record<string, string> = {
      approve: "Listing approved",
      reject: "Listing rejected",
      pause: "Listing paused",
      feature: "Your listing is featured",
      unfeature: "Listing unfeatured",
    };
    await db.notification.create({
      data: {
        userId: exp.hostId,
        type: "ADMIN",
        title: titles[action],
        body: note || `"${exp.title}" status: ${action}.`,
        link: "/host", // [A4-8] deep-link into the host dashboard
      },
    });

    return ok({ done: true });
  } catch (e) {
    return handleError(e);
  }
}
