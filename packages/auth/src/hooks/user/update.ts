import { syncHostListings } from "@workspace/db";
import { adminAuditLog } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { logger } from "@workspace/shared/logger";

import { DatabaseHooks } from "../types";

/**
 * Better Auth lifts an expired timed ban by itself on the next sign-in (admin plugin),
 * outside the audited ban/unban routes. After any auth-side user update the host's
 * listings are re-derived from the account's state, so the listings that suspension
 * paused come back (a no-op for everyone else). Audited when something changed. On
 * failure the listings stay paused (fail closed) and an admin unban restores them.
 */
export const update = {
  after: async (user) => {
    if (!user?.id) return;

    try {
      await db.transaction(async (tx) => {
        const { paused, restored } = await syncHostListings(tx, user.id);
        if (paused + restored === 0) return;

        await tx.insert(adminAuditLog).values({
          actorId: "system",
          actorName: "system",
          action: "user.listings.sync",
          targetType: "user",
          targetId: user.id,
          metadata: { listingsPaused: paused, listingsRestored: restored },
        });
      });
    } catch (error) {
      logger.error(error, "host listings not re-synced after a user update");
    }
  },
} satisfies NonNullable<DatabaseHooks["user"]>["update"];
