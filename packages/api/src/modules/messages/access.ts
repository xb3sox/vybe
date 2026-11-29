import { and, eq, inArray, or, sql } from "@workspace/db";
import {
  blockedUser,
  conversation,
  hostProfile,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";

import { messageError } from "./errors";

/** A transaction on the database. */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

type Db = typeof db | Tx;

/** The other participant of a thread. */
export const otherOf = (
  thread: { userAId: string; userBId: string },
  me: string,
) => (thread.userAId === me ? thread.userBId : thread.userAId);

/**
 * A thread you take part in. Unknown id and someone else's thread are the same 404,
 * so ids cannot be probed. `lock` takes the row `FOR UPDATE` (inside a transaction).
 */
export const participantThread = async (
  me: string,
  id: string,
  { lock = false, tx }: { lock?: boolean; tx?: Tx } = {},
) => {
  const query = (tx ?? db)
    .select()
    .from(conversation)
    .where(
      and(
        eq(conversation.id, id),
        or(eq(conversation.userAId, me), eq(conversation.userBId, me)),
      ),
    );
  const [row] = await (lock ? query.for("update") : query);

  if (!row) throw messageError("notFound");
  return row;
};

/** Block rows between two users: `byMe` I blocked them, `byThem` they blocked me. */
export const blockStateBetween = async (
  me: string,
  other: string,
  client: Db = db,
) => {
  const rows = await client
    .select({ blockerId: blockedUser.blockerId })
    .from(blockedUser)
    .where(
      or(
        and(eq(blockedUser.blockerId, me), eq(blockedUser.blockedId, other)),
        and(eq(blockedUser.blockerId, other), eq(blockedUser.blockedId, me)),
      ),
    );

  return {
    byMe: rows.some((row) => row.blockerId === me),
    byThem: rows.some((row) => row.blockerId === other),
  };
};

/** Is the other account usable (exists, not suspended, not deleted)? */
export const isReachable = async (other: string, client: Db = db) => {
  const [row] = await client
    .select({ banned: user.banned, deletedAt: user.deletedAt })
    .from(user)
    .where(eq(user.id, other));

  return !!row && !row.banned && !row.deletedAt;
};

/**
 * Can `me` write into a thread with `other` right now? False when either side blocked the
 * other or the other account is unavailable. Callers answer with one generic error, so the
 * blocked side never learns that a block exists.
 */
export const canWriteTo = async (
  me: string,
  other: string,
  client: Db = db,
) => {
  const [blocks, reachable] = await Promise.all([
    blockStateBetween(me, other, client),
    isReachable(other, client),
  ]);

  return {
    canSend: reachable && !blocks.byMe && !blocks.byThem,
    /* Only the blocker is told. The blocked side sees the generic "unavailable". */
    blockedByMe: blocks.byMe,
  };
};

export interface Person {
  readonly id: string;
  readonly name: string;
  readonly image: string | null;
}

/** Public name and avatar only: never email, phone or role. Hosts show their host name. */
export const loadPeople = async (ids: string[]) => {
  const people = new Map<string, Person>();
  if (ids.length === 0) return people;

  const rows = await db
    .select({
      id: user.id,
      name: sql<string>`coalesce(${hostProfile.displayName}, ${user.name})`,
      image: user.image,
    })
    .from(user)
    .leftJoin(hostProfile, eq(hostProfile.userId, user.id))
    .where(inArray(user.id, ids));

  for (const row of rows) {
    people.set(row.id, { id: row.id, name: row.name, image: row.image });
  }

  return people;
};

export const ghost = (id: string): Person => ({ id, name: "", image: null });
