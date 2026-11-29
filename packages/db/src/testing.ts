import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

/**
 * Integration-test helper: (re)creates an EMPTY database next to the one in
 * DATABASE_URL, applies every migration and returns its URL.
 *
 *   base `vybe`        + suffix `bookings` → `vybe_test_bookings`
 *   base `vybe_alice`  + suffix `bookings` → `vybe_alice_test_bookings`
 *
 * Use one suffix per test file so parallel files never share a database.
 * Set `process.env.DATABASE_URL = url` BEFORE importing `@workspace/db/server`.
 */
export const createTestDatabase = async (suffix: string) => {
  if (!/^[a-z0-9_]+$/.test(suffix)) {
    throw new Error(`Unsafe test database suffix: ${suffix}`);
  }

  /* Read the raw variable: importing ./env here would freeze it before the test can repoint it. */
  // eslint-disable-next-line no-restricted-properties, turbo/no-undeclared-env-vars
  const baseUrl = process.env.DATABASE_URL;

  if (!baseUrl) {
    throw new Error("DATABASE_URL is required to create a test database.");
  }

  const base = new URL(baseUrl);
  const name = `${decodeURIComponent(base.pathname.slice(1))}_test_${suffix}`;

  const adminUrl = new URL(base);
  adminUrl.pathname = "/postgres";
  const admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });

  try {
    await admin.unsafe(`drop database if exists "${name}" with (force)`);
    await admin.unsafe(`create database "${name}"`);
  } finally {
    await admin.end();
  }

  const testUrl = new URL(base);
  testUrl.pathname = `/${name}`;
  const url = testUrl.toString();

  const client = postgres(url, { max: 1, onnotice: () => {} });

  try {
    await migrate(drizzle({ client }), {
      migrationsFolder: fileURLToPath(
        new URL("../migrations", import.meta.url),
      ),
    });
  } finally {
    await client.end();
  }

  return { name, url };
};
