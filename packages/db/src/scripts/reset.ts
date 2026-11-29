import { reset } from "drizzle-seed";

import { logger } from "@workspace/shared/logger";

import * as schema from "../schema";
import { db } from "../server";
import { assertSeedAllowed } from "./seed/guard";

async function main() {
  /* Wipes every table: same guard as the demo seed. */
  // eslint-disable-next-line no-restricted-properties
  assertSeedAllowed({
    env: process.env,
    databaseUrl: process.env.DATABASE_URL,
  });

  await reset(db, schema);

  logger.info("Database reset successfully!");
  process.exit(0);
}

main().catch((error) => {
  logger.error(error);
  process.exit(1);
});
