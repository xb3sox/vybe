import {
  and,
  count,
  desc,
  eq,
  ilike,
  or,
  sql,
  syncHostListings,
} from "@workspace/db";
import {
  booking,
  experience,
  report,
  session,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { ReportTargetType, UserRole } from "@workspace/shared/constants";

import { escapeLike, forbidden, invalid, notFound, writeAudit } from "./audit";
import { clearHostVerification, getHostVerifiedAt } from "./host-verification";

import type { AuditActor } from "./audit";
import type { usersQuerySchema } from "./schemas";
import type * as z from "zod";

type UsersQuery = z.infer<typeof usersQuerySchema>;

export const getUsers = async ({
  page,
  perPage,
  q,
  role,
  suspended,
}: UsersQuery) => {
  const search = q ? `%${escapeLike(q)}%` : null;
  const where = and(
    search
      ? or(ilike(user.name, search), ilike(user.email, search))
      : undefined,
    role ? eq(user.role, role) : undefined,
    suspended === "true" ? eq(user.banned, true) : undefined,
    suspended === "false" ? sql`${user.banned} IS NOT TRUE` : undefined,
  );

  const [items, total] = await Promise.all([
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        role: user.role,
        banned: user.banned,
        deletedAt: user.deletedAt,
        createdAt: user.createdAt,
      })
      .from(user)
      .where(where)
      .orderBy(desc(user.createdAt))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db.select({ value: count() }).from(user).where(where),
  ]);

  return { items, total: total[0]?.value ?? 0, page, perPage };
};

/** One user with the context an admin needs: listings, bookings, reports. */
export const getUserDetail = async (id: string) => {
  const [row] = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      role: user.role,
      accountType: user.accountType,
      city: user.city,
      banned: user.banned,
      banReason: user.banReason,
      banExpires: user.banExpires,
      hostRevokedByAdmin: user.hostRevokedByAdmin,
      deletedAt: user.deletedAt,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(eq(user.id, id));

  if (!row) {
    throw notFound();
  }

  const [
    listings,
    bookings,
    filedReports,
    reportsAgainst,
    sessions,
    hostVerifiedAt,
  ] = await Promise.all([
    db
      .select({
        id: experience.id,
        titleAr: experience.titleAr,
        titleEn: experience.titleEn,
        status: experience.status,
        createdAt: experience.createdAt,
      })
      .from(experience)
      .where(eq(experience.hostId, id))
      .orderBy(desc(experience.createdAt))
      .limit(20),
    db
      .select({
        id: booking.id,
        code: booking.code,
        titleAr: booking.titleAr,
        titleEn: booking.titleEn,
        status: booking.status,
        totalHalalas: booking.totalHalalas,
        currency: booking.currency,
        startsAt: booking.startsAt,
      })
      .from(booking)
      .where(eq(booking.guestId, id))
      .orderBy(desc(booking.createdAt))
      .limit(20),
    db
      .select({
        id: report.id,
        targetType: report.targetType,
        reason: report.reason,
        status: report.status,
        createdAt: report.createdAt,
      })
      .from(report)
      .where(eq(report.reporterId, id))
      .orderBy(desc(report.createdAt))
      .limit(20),
    db
      .select({
        id: report.id,
        targetType: report.targetType,
        reason: report.reason,
        status: report.status,
        createdAt: report.createdAt,
      })
      .from(report)
      .where(
        and(
          eq(report.targetType, ReportTargetType.USER),
          eq(report.targetId, id),
        ),
      )
      .orderBy(desc(report.createdAt))
      .limit(20),
    db.select({ value: count() }).from(session).where(eq(session.userId, id)),
    getHostVerifiedAt(id),
  ]);

  return {
    ...row,
    listings,
    bookings,
    reportsFiled: filedReports,
    reportsAgainst,
    activeSessions: sessions[0]?.value ?? 0,
    hostVerifiedAt,
  };
};

/**
 * Role change (guest <-> host; ADMIN only with explicit confirmation).
 * Every admin row is locked first (always in the same order) so two admins
 * cannot demote each other at the same time and leave the platform without one.
 * Rows are locked FOR NO KEY UPDATE, not FOR UPDATE: a listing writer that inserts a
 * notification (FK check = KEY SHARE on the host) must not wait on this lock while this
 * transaction waits on its listing (deadlock).
 */
export const changeUserRole = ({
  userId,
  role,
  confirmAdmin,
  actor,
}: {
  userId: string;
  role: UserRole;
  confirmAdmin: boolean;
  actor: AuditActor;
}) =>
  db.transaction(async (tx) => {
    const admins = await tx
      .select({
        id: user.id,
        banned: user.banned,
        deletedAt: user.deletedAt,
      })
      .from(user)
      .where(eq(user.role, UserRole.ADMIN))
      .orderBy(user.id)
      .for("no key update");

    /* The caller may have been demoted or suspended after the middleware ran. */
    const caller = admins.find((admin) => admin.id === actor.id);
    if (!caller || caller.banned || caller.deletedAt) {
      throw forbidden("notAdmin");
    }

    const [target] = await tx
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.id, userId))
      .for("no key update");

    if (!target) {
      throw notFound();
    }

    if (target.role === role) {
      return { id: userId, role, changed: false };
    }

    if (role === UserRole.ADMIN && !confirmAdmin) {
      throw invalid("confirmAdmin");
    }

    if (target.role === UserRole.ADMIN) {
      const remaining = admins.filter(
        (admin) => admin.id !== userId && !admin.banned && !admin.deletedAt,
      );

      if (remaining.length === 0) {
        throw forbidden("lastAdmin");
      }
    }

    const [updated] = await tx
      .update(user)
      .set({
        role,
        /* An admin demotion of a host blocks self-service "become a host". */
        hostRevokedByAdmin:
          target.role === UserRole.HOST && role === UserRole.GUEST
            ? true
            : role === UserRole.HOST
              ? false
              : undefined,
      })
      .where(and(eq(user.id, userId), eq(user.role, target.role)))
      .returning({ id: user.id });

    if (!updated) {
      throw notFound();
    }

    /* Leaving HOST drops the verified-host mark; a re-promotion starts unverified. */
    const unverified =
      role === UserRole.HOST
        ? false
        : (await clearHostVerification(tx, userId)).length > 0;

    /* A demoted host's live listings pause; a re-promotion restores only those. */
    const { paused, restored } = await syncHostListings(tx, userId);

    await writeAudit(tx, actor, {
      action: "user.role.change",
      targetType: "user",
      targetId: userId,
      metadata: {
        from: target.role,
        to: role,
        self: userId === actor.id,
        listingsPaused: paused,
        listingsRestored: restored,
        hostUnverified: unverified,
      },
    });

    return { id: userId, role, changed: true };
  });

/** Signs a user out everywhere. Audited in the same transaction. */
export const revokeUserSessions = ({
  userId,
  reason,
  actor,
}: {
  userId: string;
  reason: string;
  actor: AuditActor;
}) =>
  db.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, userId));

    if (!target) {
      throw notFound();
    }

    const revoked = await tx
      .delete(session)
      .where(eq(session.userId, userId))
      .returning({ id: session.id });

    await writeAudit(tx, actor, {
      action: "user.sessions.revoke",
      targetType: "user",
      targetId: userId,
      metadata: { reason, revoked: revoked.length },
    });

    return { revoked: revoked.length };
  });
