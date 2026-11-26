import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  ok,
  fail,
  handleError,
  rateLimit,
} from "@/lib/api-helpers";
import {
  requireUser,
  verifyPassword,
  hashPassword,
  createSession,
  clearSession,
} from "@/lib/auth";

// ---------- PATCH /api/profile — update own profile ----------
const schema = z.object({
  name: z.string().trim().min(2).max(50).optional(),
  bio: z.string().trim().max(600).optional(),
  city: z.string().trim().max(60).optional(),
  country: z.string().trim().max(60).optional(),
  interests: z.array(z.string().max(30)).max(12).optional(),
  languages: z.array(z.string().max(30)).max(8).optional(),
  avatarColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  becomeHost: z.boolean().optional(),
  // [R67] first-login welcome/personalization step: the client PATCHes
  // { welcomeDone: true } once (register no longer mints a session under the
  // [R67/B1] anti-enumeration wire change, so the old per-browser marker
  // would not survive the register -> sign-in hop; this is account-scoped).
  welcomeDone: z.boolean().optional(),
  // [R62-E] in-app password rotation. Both keys ride the same optional-shape
  // PATCH schema (the profile-field updates above must keep working without
  // them), and the pair check below rejects half-supplied requests before any
  // write happens. New-password policy matches register/reset-password:
  // min 8, max 72.
  currentPassword: z.string().min(1).max(72).optional(),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72)
    .optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireUser();
    // Round-4 audit [D-F6]: this was the only unthrottled authenticated write
    // route — unbounded profile JSON churn contended with SQLite's
    // single-writer booking transactions.
    const rl = rateLimit(`profile:${user.id}`, 30, 60_000);
    if (!rl.allowed)
      return fail(`Too many updates. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const input = schema.parse(await req.json());

    // [R62-E] password rotation: both halves or neither
    const currentPassword = input.currentPassword;
    const newPassword = input.newPassword;
    const wantsPassword = currentPassword !== undefined || newPassword !== undefined;
    if (wantsPassword && (currentPassword === undefined || newPassword === undefined))
      return fail("Provide both your current and a new password to change it", 422);

    if (currentPassword && newPassword) {
      // dedicated, tighter bucket: every attempt runs a cost-12 bcrypt compare
      // (the profile-fields 30/min bucket above covers cosmetic churn)
      const rlPwd = rateLimit(`profile-pwd:${user.id}`, 10, 60_000);
      if (!rlPwd.allowed)
        return fail(`Too many attempts. Try again in ${rlPwd.retryIn}s`, 429, {
          "Retry-After": String(rlPwd.retryIn),
        });
      const valid = await verifyPassword(currentPassword, user.passwordHash);
      // field-level 422: the client pins this under the current-password input
      if (!valid) return fail("Your current password is incorrect", 422);
    }

    const data: Record<string, unknown> = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.bio !== undefined) data.bio = input.bio;
    if (input.city !== undefined) data.city = input.city;
    if (input.country !== undefined) data.country = input.country;
    if (input.interests !== undefined) data.interests = JSON.stringify(input.interests);
    if (input.languages !== undefined) data.languages = JSON.stringify(input.languages);
    if (input.avatarColor !== undefined) data.avatarColor = input.avatarColor;
    if (input.becomeHost) {
      // [R5-D-3] host access removed by moderation (demote_host) cannot be
      // restored self-service — only an explicit admin promote_host lifts it
      if (user.hostRevokedByAdmin)
        return fail(
          "Host access was removed by our trust & safety team. Contact support to reapply.",
          403
        );
      data.isHost = true;
      if (user.role === "GUEST") data.role = "HOST";
    }
    // [R67] welcome-step stamp — composes with the optional-shape PATCH above
    // and works when ONLY welcomeDone is sent (data starts empty; this is the
    // sole key in that case). Stamps once; a later `false` never un-sees it.
    if (input.welcomeDone) data.welcomeSeenAt = new Date();

    // [R62-E] password rotation rides the same single update: new hash + the
    // [B-4] tokenVersion bump that revokes every OTHER session (same pattern
    // as reset-password). No writes happened above this line, so a rejected
    // current-password leaves profile fields untouched too.
    if (currentPassword && newPassword) {
      data.passwordHash = await hashPassword(newPassword);
      data.tokenVersion = { increment: 1 };
    }

    await db.user.update({ where: { id: user.id }, data });

    if (currentPassword && newPassword) {
      // the bump above also revoked THIS session — re-issue a fresh cookie on
      // the new tokenVersion (the exact helper login/register sign with) so
      // the user stays signed in on this device while every other device is
      // signed out
      await createSession(user.id, user.tokenVersion + 1);
    }

    return ok({ updated: true });
  } catch (e) {
    return handleError(e);
  }
}

// ---------- DELETE /api/profile — delete own account ----------
// [R62-E] the Privacy Policy (LegalDialogs) promises account deletion with
// personal data removed within 30 days (PDPL market). A row delete would
// cascade away OTHER users' history through the User relations (their
// bookings, reviews, messages, payments), so the account is anonymized in
// place and locked instead: the user's own ephemera is deleted, everything
// that is someone else's record keeps its row and displays "Deleted user".
const deleteSchema = z.object({
  password: z.string().min(1).max(72),
});

export async function DELETE(req: NextRequest) {
  try {
    const user = await requireUser();
    // bcrypt compare on every attempt (cost 12): keep the bucket as tight as
    // the auth endpoints
    const rl = rateLimit(`profile-delete:${user.id}`, 5, 60_000);
    if (!rl.allowed)
      return fail(`Too many attempts. Try again in ${rl.retryIn}s`, 429, {
        "Retry-After": String(rl.retryIn),
      });
    const input = deleteSchema.parse(await req.json());

    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) return fail("Your password is incorrect", 422);

    // guard: listings that carried other guests' bookings are shared history —
    // those booking rows must survive with their host FK, so refuse instead of
    // anonymizing out from under them
    const conflict = await db.booking.findFirst({
      where: { hostId: user.id, guestId: { not: user.id } },
      select: { id: true },
    });
    if (conflict)
      return fail(
        "You have listings with bookings. Cancel or complete them, or delete those listings first.",
        409
      );

    // ids collected up front for the counter/report fixes below (delete-
    // ordered, so no read-then-write drift inside the transaction)
    const ownPosts = await db.communityPost.findMany({
      where: { authorId: user.id },
      select: { id: true },
    });
    const ownPostIds = ownPosts.map((p) => p.id);

    await db.$transaction(async (tx) => {
      // their posts go — PostLike rows cascade like the author delete route
      // (DELETE /api/posts/:id pattern), and any OPEN report on them closes
      // as RESOLVED, exactly like that route
      if (ownPostIds.length > 0) {
        await tx.communityPost.deleteMany({ where: { id: { in: ownPostIds } } });
        await tx.report.updateMany({
          where: { targetType: "POST", targetId: { in: ownPostIds }, status: "OPEN" },
          data: { status: "RESOLVED" },
        });
      }
      // their likes on other people's surviving posts: rows + stored counters
      // move together (the PATCH /api/posts/:id unlike pattern, batched — one
      // like per post per user, so a single decrement per matched post is
      // exact; the gt: 0 guard keeps counters from ever dipping negative)
      const liked = await tx.postLike.findMany({
        where: { userId: user.id },
        select: { postId: true },
      });
      await tx.postLike.deleteMany({ where: { userId: user.id } });
      if (liked.length > 0) {
        await tx.communityPost.updateMany({
          where: { id: { in: liked.map((l) => l.postId) }, likes: { gt: 0 } },
          data: { likes: { decrement: 1 } },
        });
      }
      await tx.favorite.deleteMany({ where: { userId: user.id } });
      await tx.notification.deleteMany({ where: { userId: user.id } });
      // any live password-reset link dies with the account
      await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });
      // [R67/RV-M2] live email-verification links die with it too — a stale
      // emailed link must never stamp emailVerifiedAt onto a tombstone
      await tx.emailVerificationToken.deleteMany({ where: { userId: user.id } });
      // live listings stop being bookable (admin-suspend pause pattern, minus
      // the pausedBySuspension restore marker: nothing may ever resurrect a
      // deleted account's listings). Reviews, messages, conversations and
      // bookings survive — their display paths read the host/guest name, which
      // now reads "Deleted user".
      await tx.experience.updateMany({
        where: { hostId: user.id, status: "APPROVED" },
        data: { status: "PAUSED", suspendedByAdmin: true, pausedBySuspension: false },
      });
      // anonymize + lock: the .invalid TLD is reserved for exactly this, the
      // cuid id keeps the address unique across any number of deletions, and
      // the [B-4] tokenVersion bump revokes every outstanding session
      await tx.user.update({
        where: { id: user.id },
        data: {
          name: "Deleted user",
          email: `deleted+${user.id}@vybe.invalid`,
          bio: null,
          city: null,
          country: null,
          interests: "[]",
          languages: "[]",
          avatarColor: "#FF5A30",
          status: "DELETED",
          role: "GUEST",
          isHost: false,
          // [R62-RV] reset the account-type too — a BUSINESS tombstone would
          // otherwise still satisfy the "BUSINESS hosts" count surfaces
          accountType: "INDIVIDUAL",
          tokenVersion: { increment: 1 },
        },
      });
    });

    // session cookie dies with the account — cleared AFTER the DB write, the
    // same ordering logout uses, so the bump is authoritative even if this
    // response never reaches the client
    await clearSession();
    return ok({ deleted: true });
  } catch (e) {
    return handleError(e);
  }
}
