import { sql } from "@workspace/db";
import { hostVerification } from "@workspace/db/schema";

import type { Column, SQL } from "@workspace/db";

/**
 * The public "verified host" mark (#121): only whether an admin set it
 * (a `host_verification` row exists), never its date or the admin.
 */
export const isVerifiedHost = (hostId: SQL | Column) =>
  sql<boolean>`exists (select 1 from ${hostVerification} where ${hostVerification.userId} = ${hostId})`.mapWith(
    Boolean,
  );
