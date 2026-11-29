import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

/** PostgreSQL silently truncates identifiers longer than NAMEDATALEN - 1 bytes. */
const MAX_IDENTIFIER_BYTES = 63;
const SAFE_IDENTIFIER = /^[a-z0-9_]+$/;

/**
 * `<base>_test_<suffix>`, validated so it can never resolve to the base
 * database (or collide with another one) through identifier truncation —
 * the caller DROPs it.
 */
export const getTestDatabaseName = (base: string, suffix: string) => {
  if (!SAFE_IDENTIFIER.test(suffix)) {
    throw new Error(`Unsafe test database suffix: ${suffix}`);
  }

  if (!SAFE_IDENTIFIER.test(base)) {
    throw new Error(`Unsafe base database name: ${base}`);
  }

  const name = `${base}_test_${suffix}`;

  if (Buffer.byteLength(name, "utf8") > MAX_IDENTIFIER_BYTES) {
    throw new Error(
      `Test database name "${name}" exceeds ${MAX_IDENTIFIER_BYTES} bytes; use a shorter base name or suffix.`,
    );
  }

  if (name === base) {
    throw new Error("Test database name resolves to the base database.");
  }

  return name;
};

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
  /* Read the raw variable: importing ./env here would freeze it before the test can repoint it. */
  // eslint-disable-next-line no-restricted-properties, turbo/no-undeclared-env-vars
  const baseUrl = process.env.DATABASE_URL;

  if (!baseUrl) {
    throw new Error("DATABASE_URL is required to create a test database.");
  }

  const base = new URL(baseUrl);
  const name = getTestDatabaseName(
    decodeURIComponent(base.pathname.slice(1)),
    suffix,
  );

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
