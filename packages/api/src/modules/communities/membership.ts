import { and, asc, count, eq, sql } from "@workspace/db";
import { community, communityMembership, user } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode } from "@workspace/shared/constants";

import { MEMBERS_PAGE_SIZE } from "./schema";
import { fail, isActiveUser, memberCountOf, notFound, toAuthor } from "./sql";

import type { Tx } from "../notifications/notify";
import type { MemberPageDto } from "./schema";

export interface CommunityRef {
  id: string;
  ownerId: string | null;
}

export const findCommunity = async (
  slug: string,
  executor: Pick<typeof db, "select"> = db,
): Promise<CommunityRef | undefined> => {
  const [row] = await executor
    .select({ id: community.id, ownerId: community.createdById })
    .from(community)
    .where(eq(community.slug, slug));

  return row;
};

export const requireCommunity = async (slug: string) => {
  const row = await findCommunity(slug);
  if (!row) throw notFound();

  return row;
};

export const isMember = async (
  communityId: string,
  userId: string,
  executor: Pick<typeof db, "select"> = db,
) => {
  const [row] = await executor
    .select({ userId: communityMembership.userId })
    .from(communityMembership)
    .where(
      and(
        eq(communityMembership.communityId, communityId),
        eq(communityMembership.userId, userId),
      ),
    );

  return Boolean(row);
};

/**
 * Members only: a stranger gets a clear, translated refusal. Inside a write transaction pass
 * `lock`: the membership row is then held (shared) until commit, so leaving or being removed
 * waits for the write instead of slipping in between the check and the insert.
 */
export const assertMember = async (
  communityId: string,
  userId: string,
  executor: Pick<typeof db, "select"> = db,
  lock = false,
) => {
  const query = executor
    .select({ userId: communityMembership.userId })
    .from(communityMembership)
    .where(
      and(
        eq(communityMembership.communityId, communityId),
        eq(communityMembership.userId, userId),
      ),
    );
  const [row] = await (lock ? query.for("share") : query);

  if (!row) {
    throw fail(HttpStatusCode.FORBIDDEN, "communities:error.notMember");
  }
};

const countMembers = async (communityId: string) => {
  const [row] = await db
    .select({ value: memberCountOf() })
    .from(community)
    .where(eq(community.id, communityId));

  return row?.value ?? 0;
};

/** Takes one membership row away and moves the stored counter by exactly one, or does nothing. */
const dropMembership = (tx: Tx, communityId: string, userId: string) =>
  tx
    .delete(communityMembership)
    .where(
      and(
        eq(communityMembership.communityId, communityId),
        eq(communityMembership.userId, userId),
      ),
    )
    .returning({ userId: communityMembership.userId })
    .then(async (removed) => {
      if (removed.length === 0) return false;
      await tx
        .update(community)
        .set({ memberCount: sql`${community.memberCount} - 1` })
        .where(eq(community.id, communityId));

      return true;
    });

/** Idempotent: joining twice, or twice at once, is one membership and one count. */
export const joinCommunity = async (slug: string, userId: string) => {
  const target = await requireCommunity(slug);

  await db.transaction(async (tx) => {
    const added = await tx
      .insert(communityMembership)
      .values({ communityId: target.id, userId })
      .onConflictDoNothing()
      .returning({ userId: communityMembership.userId });

    if (added.length > 0) {
      await tx
        .update(community)
        .set({ memberCount: sql`${community.memberCount} + 1` })
        .where(eq(community.id, target.id));
    }
  });

  return { joined: true, memberCount: await countMembers(target.id) };
};

/** Idempotent. The person who created the community stays in it. */
export const leaveCommunity = async (slug: string, userId: string) => {
  const target = await requireCommunity(slug);

  if (target.ownerId === userId) {
    throw fail(HttpStatusCode.CONFLICT, "communities:error.ownerCannotLeave");
  }

  await db.transaction((tx) => dropMembership(tx, target.id, userId));

  return { joined: false, memberCount: await countMembers(target.id) };
};

/** The owner removes someone from their own community. Never the owner, never another community. */
export const removeMember = async (
  slug: string,
  actorId: string,
  memberId: string,
) => {
  const target = await requireCommunity(slug);

  if (target.ownerId !== actorId) {
    throw fail(HttpStatusCode.FORBIDDEN, "error.forbidden");
  }
  if (memberId === actorId) {
    throw fail(HttpStatusCode.CONFLICT, "communities:error.ownerCannotLeave");
  }

  await db.transaction((tx) => dropMembership(tx, target.id, memberId));

  return { removed: true, memberCount: await countMembers(target.id) };
};

/** Member list, for members only: active accounts, names without e-mail, oldest first. */
export const listMembers = async (
  slug: string,
  page: number,
  viewerId: string,
): Promise<MemberPageDto> => {
  const target = await requireCommunity(slug);
  await assertMember(target.id, viewerId);
  const where = and(
    eq(communityMembership.communityId, target.id),
    isActiveUser,
  );

  const [rows, totals] = await Promise.all([
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        image: user.image,
        joinedAt: communityMembership.joinedAt,
      })
      .from(communityMembership)
      .innerJoin(user, eq(user.id, communityMembership.userId))
      .where(where)
      .orderBy(asc(communityMembership.joinedAt), asc(user.id))
      .limit(MEMBERS_PAGE_SIZE)
      .offset((page - 1) * MEMBERS_PAGE_SIZE),
    db
      .select({ value: count() })
      .from(communityMembership)
      .innerJoin(user, eq(user.id, communityMembership.userId))
      .where(where),
  ]);
  const total = totals[0]?.value ?? 0;

  return {
    items: rows.map((row) => ({
      ...toAuthor(row),
      joinedAt: row.joinedAt.toISOString(),
      isOwner: row.id === target.ownerId,
    })),
    page,
    total,
    totalPages: Math.max(1, Math.ceil(total / MEMBERS_PAGE_SIZE)),
  };
};
