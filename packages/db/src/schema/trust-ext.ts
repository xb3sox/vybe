import { index, pgTable, text } from "drizzle-orm/pg-core";

import { tstz } from "./_shared";
import { user } from "./auth";

/**
 * Admin-granted "verified host" mark (trust feature). Row present = verified.
 * Only `/api/moderation/users/:id/host-verification` writes it (audited); a
 * demotion to guest or an account deletion removes it in the same transaction.
 */
export const hostVerification = pgTable(
  "host_verification",
  {
    userId: text()
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    verifiedAt: tstz().notNull().defaultNow(),
    /** The admin who set it. Kept if that admin's row goes (audit log has the snapshot). */
    verifiedById: text().references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [index("host_verification_verified_by_idx").on(t.verifiedById)],
);
