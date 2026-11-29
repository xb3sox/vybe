import { index, pgTable, text } from "drizzle-orm/pg-core";

import { tstz } from "./_shared";
import { session, user } from "./auth";

/**
 * Sessions that passed a second factor (TOTP, backup code, passkey, or a
 * trusted device remembered from an earlier TOTP). Written by the Better Auth
 * after-hook in `@workspace/auth/server`; the admin guards require a row for
 * the CURRENT session, so a session opened before two-factor was enrolled
 * never reaches the admin area. Goes away with its session (cascade).
 */
export const sessionMfa = pgTable(
  "session_mfa",
  {
    sessionId: text()
      .primaryKey()
      .references(() => session.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** "totp" | "backup-code" | "otp" | "passkey" | "trusted-device". */
    method: text().notNull(),
    verifiedAt: tstz().notNull().defaultNow(),
  },
  (t) => [index("session_mfa_user_idx").on(t.userId)],
);
