import { and, isNull, sql } from "@workspace/db";
import { community, communityPost, user } from "@workspace/db/schema";
import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { publicName } from "../../lib/public-name";

import type { Tx } from "../notifications/notify";
import type { AuthorDto } from "./schema";
import type { SQL } from "@workspace/db";

/** Suspended and deleted accounts leave every list and every count. */
export const isActiveUser = and(
  sql`${user.banned} IS NOT TRUE`,
  isNull(user.deletedAt),
);

/** Posts people may see: not hidden, written by an active account. */
export const isVisiblePost = and(
  sql`${communityPost.hidden} = false`,
  sql`EXISTS (SELECT 1 FROM "user" u WHERE u.id = ${communityPost}."author_id" AND u.banned IS NOT TRUE AND u.deleted_at IS NULL)`,
);

/*
 * Counts below are correlated subqueries on the OUTER table, written with an explicit
 * table name because Drizzle leaves columns unqualified in single-table selects.
 * The stored counters are kept in step by atomic deltas, but what people see is
 * counted from the rows, so a suspended account never inflates a number.
 */
export const memberCountOf = () =>
  sql<number>`(SELECT count(*)::int FROM community_membership m INNER JOIN "user" u ON u.id = m.user_id WHERE m.community_id = ${community}."id" AND u.banned IS NOT TRUE AND u.deleted_at IS NULL)`;

export const likeCountOf = () =>
  sql<number>`(SELECT count(*)::int FROM post_like l INNER JOIN "user" u ON u.id = l.user_id WHERE l.post_id = ${communityPost}."id" AND u.banned IS NOT TRUE AND u.deleted_at IS NULL)`;

export const commentCountOf = () =>
  sql<number>`(SELECT count(*)::int FROM post_comment c INNER JOIN "user" u ON u.id = c.author_id WHERE c.post_id = ${communityPost}."id" AND c.hidden = false AND u.banned IS NOT TRUE AND u.deleted_at IS NULL)`;

/** `YYYY-MM-DDTHH:MI:SS.USZ`: microsecond-exact, so cursors never skip or repeat a row. */
export const isoMicros = (value: SQL | SQL.Aliased) =>
  sql<string>`to_char(${value} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export const toAuthor = (row: {
  id: string;
  name: string;
  email: string;
  image: string | null;
}): AuthorDto => ({
  id: row.id,
  name: publicName(row.name, row.email),
  image: row.image,
});

export const fail = (status: HttpStatusCode, code: string) =>
  new HttpException(status, { code });

export const notFound = () => fail(HttpStatusCode.NOT_FOUND, "error.notFound");

/** Serialises one user's writes of one kind, so a rate limit holds under parallel requests. */
export const lockFor = (tx: Tx, key: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);

/** Splits `<time>~<id>` (already shape-checked by the schema). */
export const parseCursor = (cursor: string | undefined) => {
  if (!cursor) return null;
  const at = cursor.indexOf("~");

  return at < 0 ? null : { at: cursor.slice(0, at), id: cursor.slice(at + 1) };
};
