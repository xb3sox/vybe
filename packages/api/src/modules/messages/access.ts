import { and, eq, inArray, or, sql } from "@workspace/db";
import {
  blockedUser,
  conversation,
  hostProfile,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";

import { publicName } from "../../lib/public-name";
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

/**
 * Public name and avatar only: never email, phone or role. Hosts show their host name; an
 * account named after its email gets "" (the client shows the translated "Vybe guest"); a
 * suspended or deleted account is the same neutral placeholder, its history stays.
 */
export const loadPeople = async (ids: string[], client: Db = db) => {
  const people = new Map<string, Person>();
  if (ids.length === 0) return people;

  const rows = await client
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      displayName: hostProfile.displayName,
      image: user.image,
      banned: user.banned,
      deletedAt: user.deletedAt,
    })
    .from(user)
    .leftJoin(hostProfile, eq(hostProfile.userId, user.id))
    .where(inArray(user.id, ids));

  for (const row of rows) {
    const gone = !!row.banned || row.deletedAt !== null;
    people.set(row.id, {
      id: row.id,
      name: gone
        ? ""
        : row.displayName?.trim() || publicName(row.name, row.email),
      image: gone ? null : row.image,
    });
  }

  return people;
};

/** Serialises writes between one pair of people (send, block, unblock), whoever is "me". */
export const lockPair = async (tx: Tx, a: string, b: string) => {
  const key = a < b ? `${a}|${b}` : `${b}|${a}`;
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`pair:${key}`}))`,
  );
};

export const ghost = (id: string): Person => ({ id, name: "", image: null });
