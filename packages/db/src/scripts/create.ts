import postgres from "postgres";

import { logger } from "@workspace/shared/logger";

import { env } from "../env";

/**
 * Creates the database named in DATABASE_URL when it does not exist yet.
 * Parallel agents: point DATABASE_URL at `vybe_<name>` and run `pnpm db:create`.
 */
async function main() {
  const url = new URL(env.DATABASE_URL);
  const name = decodeURIComponent(url.pathname.slice(1));

  if (!/^[a-z0-9_]+$/.test(name)) {
    throw new Error(`Refusing to create database with unsafe name: ${name}`);
  }

  url.pathname = "/postgres";
  const sql = postgres(url.toString(), { max: 1 });

  try {
    const existing =
      await sql`select 1 from pg_database where datname = ${name}`;

    if (existing.length > 0) {
      logger.info(`Database "${name}" already exists`);
      return;
    }

    await sql.unsafe(`create database "${name}"`);
    logger.info(`Database "${name}" created`);
  } finally {
    await sql.end();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(error);
    process.exit(1);
  });
