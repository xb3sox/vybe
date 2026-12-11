/**
 * Account deletion = tombstone, never a hard delete: bookings, payments,
 * payouts and the ledger keep their `ON DELETE RESTRICT` rows, so the user row
 * stays and is anonymised in ONE transaction. Personal data goes; financial and
 * booking history stays (legal retention), now pointing at a nameless account.
 */
import { and, eq, gt, inArray, isNull, lte, ne, or } from "@workspace/db";
import {
  account,
  blockedUser,
  booking,
  emailOutbox,
  experience,
  favorite,
  hostBalance,
  hostEarning,
  hostProfile,
  notification,
  passkey,
  payout,
  payoutDestination,
  reminder,
  session,
  twoFactor,
  upload,
  uploadObjectDeletion,
  user,
  verification,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  BookingStatus,
  ExperienceStatus,
  HttpStatusCode,
  PayoutStatus,
  UploadStatus,
  UserRole,
} from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { getAvatarPath } from "../../lib/avatar";
import { writeAudit } from "../moderation/audit";
import { clearHostVerification } from "../moderation/host-verification";
import { removeUploadObjects } from "../uploads/service";
import { isAvatarKey } from "../uploads/storage";

import type { AuditActor } from "../moderation/audit";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Why an account cannot be deleted yet. Each maps to `auth:account.delete.blocked.<reason>`. */
export const DeletionBlocker = {
  UPCOMING_BOOKINGS: "upcomingBookings",
  HOSTED_BOOKINGS: "hostedBookings",
  PENDING_PAYOUTS: "pendingPayouts",
  BALANCE: "balance",
  EARNINGS_PENDING: "earningsPending",
  ADMIN: "admin",
} as const;
export type DeletionBlocker =
  (typeof DeletionBlocker)[keyof typeof DeletionBlocker];

/** A unique, never-deliverable address (`.invalid` is reserved, RFC 2606). */
export const tombstoneEmail = (userId: string) =>
  `deleted+${userId.toLowerCase()}@deleted.vybe.invalid`;

const ACTIVE_BOOKING = [BookingStatus.CONFIRMED, BookingStatus.PENDING_PAYMENT];

/** Everything that still needs this account. Empty = it can be deleted. */
export const getDeletionBlockers = async (
  userId: string,
  tx: Tx | typeof db = db,
  now = new Date(),
): Promise<DeletionBlocker[]> => {
  const [owner] = await tx
    .select({ role: user.role })
    .from(user)
    .where(eq(user.id, userId));

  const [asGuest, asHost, payouts, balances, unsettled] = await Promise.all([
    tx
      .select({ id: booking.id })
      .from(booking)
      .where(
        and(
          eq(booking.guestId, userId),
          inArray(booking.status, ACTIVE_BOOKING),
          gt(booking.endsAt, now),
        ),
      )
      .limit(1),
    tx
      .select({ id: booking.id })
      .from(booking)
      .where(
        and(
          eq(booking.hostId, userId),
          ne(booking.guestId, userId),
          inArray(booking.status, ACTIVE_BOOKING),
          gt(booking.endsAt, now),
        ),
      )
      .limit(1),
    tx
      .select({ id: payout.id })
      .from(payout)
      .where(
        and(eq(payout.hostId, userId), eq(payout.status, PayoutStatus.PENDING)),
      )
      .limit(1),
    tx
      .select({ hostId: hostBalance.hostId })
      .from(hostBalance)
      .where(
        and(
          eq(hostBalance.hostId, userId),
          or(
            gt(hostBalance.availableHalalas, 0),
            gt(hostBalance.reservedHalalas, 0),
          ),
        ),
      )
      .limit(1),
    /*
     * Earnings not credited yet: sessions that ended but are not completed, or
     * completed ones the accrual job has not credited. Deleting now would
     * credit a tombstone with no payout destination.
     */
    tx
      .select({ id: booking.id })
      .from(booking)
      .leftJoin(hostEarning, eq(hostEarning.bookingId, booking.id))
      .where(
        and(
          eq(booking.hostId, userId),
          or(
            and(
              eq(booking.status, BookingStatus.CONFIRMED),
              lte(booking.endsAt, now),
            ),
            and(
              eq(booking.status, BookingStatus.COMPLETED),
              isNull(hostEarning.id),
            ),
          ),
        ),
      )
      .limit(1),
  ]);

  return [
    ...(owner?.role === UserRole.ADMIN ? [DeletionBlocker.ADMIN] : []),
    ...(asGuest.length ? [DeletionBlocker.UPCOMING_BOOKINGS] : []),
    ...(asHost.length ? [DeletionBlocker.HOSTED_BOOKINGS] : []),
    ...(payouts.length ? [DeletionBlocker.PENDING_PAYOUTS] : []),
    ...(balances.length ? [DeletionBlocker.BALANCE] : []),
    ...(unsettled.length ? [DeletionBlocker.EARNINGS_PENDING] : []),
  ];
};

const blocked = (reason: DeletionBlocker) =>
  new HttpException(HttpStatusCode.CONFLICT, {
    code: `auth:account.delete.blocked.${reason}`,
  });

/**
 * Anonymises the account in one transaction and returns the storage keys to
 * remove once it has committed. Throws 409 with a translated reason when
 * something still needs the account, 404 when it is already gone.
 */
const tombstone = async (tx: Tx, userId: string, now: Date) => {
  /* Lock the row: two deletions (or a deletion racing a checkout) serialise here. */
  const [target] = await tx
    .select({
      id: user.id,
      email: user.email,
      image: user.image,
      deletedAt: user.deletedAt,
    })
    .from(user)
    .where(eq(user.id, userId))
    .for("update");

  if (!target || target.deletedAt) {
    throw new HttpException(HttpStatusCode.NOT_FOUND, {
      code: "error.notFound",
    });
  }

  const [reason] = await getDeletionBlockers(userId, tx, now);
  if (reason) throw blocked(reason);

  await tx
    .update(user)
    .set({
      /* "" renders as the translated neutral label ("Vybe guest") everywhere. */
      name: "",
      email: tombstoneEmail(userId),
      emailVerified: false,
      image: null,
      bio: null,
      city: null,
      role: UserRole.GUEST,
      twoFactorEnabled: false,
      deletedAt: now,
    })
    .where(eq(user.id, userId));

  /* Sign-in material: sessions, passwords/OAuth links, passkeys, 2FA, pending tokens. */
  await tx.delete(session).where(eq(session.userId, userId));
  await tx.delete(account).where(eq(account.userId, userId));
  await tx.delete(passkey).where(eq(passkey.userId, userId));
  await tx.delete(twoFactor).where(eq(twoFactor.userId, userId));
  await tx
    .delete(verification)
    .where(
      or(
        eq(verification.identifier, target.email),
        eq(verification.value, userId),
      ),
    );

  /* Private data: host phone/bio, IBAN, wishlists, blocks, inbox, queued mail. */
  await tx.delete(hostProfile).where(eq(hostProfile.userId, userId));
  await clearHostVerification(tx, userId);
  await tx
    .delete(payoutDestination)
    .where(eq(payoutDestination.hostId, userId));
  await tx.delete(favorite).where(eq(favorite.userId, userId));
  await tx
    .delete(blockedUser)
    .where(
      or(eq(blockedUser.blockerId, userId), eq(blockedUser.blockedId, userId)),
    );
  await tx.delete(notification).where(eq(notification.userId, userId));
  await tx.delete(reminder).where(eq(reminder.userId, userId));
  await tx.delete(emailOutbox).where(eq(emailOutbox.userId, userId));

  /* Listings leave the catalogue; their photos go through the upload deletion outbox. */
  await tx
    .update(experience)
    .set({ status: ExperienceStatus.ARCHIVED, featured: false })
    .where(
      and(
        eq(experience.hostId, userId),
        ne(experience.status, ExperienceStatus.ARCHIVED),
      ),
    );

  const removed = await tx
    .update(upload)
    .set({ status: UploadStatus.DELETED })
    .where(
      and(eq(upload.ownerId, userId), ne(upload.status, UploadStatus.DELETED)),
    )
    .returning({ key: upload.key });
  /* The current profile photo goes through the same outbox (kit avatar key). */
  const avatar = getAvatarPath({ avatar: target.image, ownerId: userId });
  const keys = [
    ...removed.map((row) => row.key),
    ...(avatar && isAvatarKey(avatar) ? [avatar] : []),
  ];
  if (keys.length) {
    await tx
      .insert(uploadObjectDeletion)
      .values(keys.map((key) => ({ key })))
      .onConflictDoNothing();
  }

  return keys;
};

/** Self-service deletion (the route re-authenticates first). */
export const deleteOwnAccount = async (userId: string, now = new Date()) => {
  const keys = await db.transaction((tx) => tombstone(tx, userId, now));
  await removeUploadObjects(keys);

  return { deleted: true };
};

/** Admin deletion from the user page: same tombstone plus an audit row, same transaction. */
export const deleteAccountAsAdmin = async ({
  userId,
  reason,
  actor,
  now = new Date(),
}: {
  userId: string;
  reason: string;
  actor: AuditActor;
  now?: Date;
}) => {
  if (userId === actor.id) {
    throw new HttpException(HttpStatusCode.FORBIDDEN, {
      code: `auth:account.delete.blocked.${DeletionBlocker.ADMIN}`,
    });
  }

  const keys = await db.transaction(async (tx) => {
    const removed = await tombstone(tx, userId, now);
    await writeAudit(tx, actor, {
      action: "user.delete",
      targetType: "user",
      targetId: userId,
      metadata: { reason, uploadsQueued: removed.length },
    });

    return removed;
  });
  await removeUploadObjects(keys);

  return { id: userId, deleted: true };
};
