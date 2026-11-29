import { sql } from "@workspace/db";
import { communityWriteUsage } from "@workspace/db/schema";
import { HttpStatusCode } from "@workspace/shared/constants";

import { fail } from "./sql";

import type { Tx } from "../notifications/notify";

export const WriteKind = { POST: "post", COMMENT: "comment" } as const;
export type WriteKind = (typeof WriteKind)[keyof typeof WriteKind];

const EXPIRED = sql`"community_write_usage"."window_start" <= now() - interval '1 minute'`;

/**
 * Takes one write from the person's one-minute allowance, inside the caller's transaction.
 * The allowance is its own row (not a count of posts), so deleting content never gives it
 * back, and the upsert's row lock makes parallel requests queue up. Over the limit: 429
 * (the transaction rolls back, so refused attempts are not counted).
 */
export const consumeWrite = async (
  tx: Tx,
  userId: string,
  kind: WriteKind,
  limit: number,
) => {
  const [row] = await tx
    .insert(communityWriteUsage)
    .values({ userId, kind, count: 1 })
    .onConflictDoUpdate({
      target: [communityWriteUsage.userId, communityWriteUsage.kind],
      set: {
        windowStart: sql`CASE WHEN ${EXPIRED} THEN now() ELSE "community_write_usage"."window_start" END`,
        count: sql`CASE WHEN ${EXPIRED} THEN 1 ELSE "community_write_usage"."count" + 1 END`,
      },
    })
    .returning({ count: communityWriteUsage.count });

  if ((row?.count ?? 0) > limit) {
    throw fail(HttpStatusCode.TOO_MANY_REQUESTS, "communities:error.tooFast");
  }
};
