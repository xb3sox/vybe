/**
 * Becoming a host. A signed-in, verified guest fills in the basics and is
 * promoted to HOST in one transaction that also writes an audit row. An
 * account an admin demoted cannot promote itself again.
 */
import { eq, syncHostListings } from "@workspace/db";
import { adminAuditLog, hostProfile, user } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { UserRole } from "@workspace/shared/constants";

import { hostError } from "./errors";

export interface HostProfileInput {
  displayName: string;
  bioAr: string;
  bioEn: string;
  city: string;
  /** Normalised +9665XXXXXXXX. */
  phone: string;
}

const maskPhone = (phone: string) =>
  `${phone.slice(0, 5)}•••••${phone.slice(-2)}`;

export const getHostProfile = async (userId: string) => {
  const [row] = await db
    .select()
    .from(hostProfile)
    .where(eq(hostProfile.userId, userId));
  if (!row) return null;

  return {
    displayName: row.displayName,
    bioAr: row.bioAr,
    bioEn: row.bioEn,
    city: row.city,
    phoneLabel: maskPhone(row.phone),
  };
};

export const becomeHost = async (
  actor: { id: string; name: string },
  input: HostProfileInput,
  ipAddress?: string,
) =>
  db.transaction(async (tx) => {
    const [account] = await tx
      .select({
        role: user.role,
        hostRevokedByAdmin: user.hostRevokedByAdmin,
      })
      .from(user)
      .where(eq(user.id, actor.id))
      /* Not FOR UPDATE: notification FK checks (KEY SHARE) on this row must not block. */
      .for("no key update");
    if (!account) throw hostError("notFound");
    if (account.hostRevokedByAdmin) throw hostError("hostRevoked");
    if (account.role !== UserRole.GUEST) throw hostError("alreadyHost");

    await tx
      .insert(hostProfile)
      .values({ userId: actor.id, ...input })
      .onConflictDoUpdate({ target: hostProfile.userId, set: input });

    /* The public profile shows the host's own language first: Arabic. */
    await tx
      .update(user)
      .set({
        role: UserRole.HOST,
        name: input.displayName,
        city: input.city,
        bio: input.bioAr || input.bioEn || null,
      })
      .where(eq(user.id, actor.id));
    /* An ex-admin demoted to guest gets back the listings that demotion paused. */
    const { restored } = await syncHostListings(tx, actor.id);

    await tx.insert(adminAuditLog).values({
      actorId: actor.id,
      actorName: actor.name,
      action: "host.become",
      targetType: "user",
      targetId: actor.id,
      metadata: {
        from: account.role,
        to: UserRole.HOST,
        city: input.city,
        listingsRestored: restored,
      },
      ipAddress: ipAddress ?? null,
    });

    return { role: UserRole.HOST };
  });
