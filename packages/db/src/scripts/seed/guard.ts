import { NodeEnv } from "@workspace/shared/constants";

/** Hosts the demo seed may write to without an explicit override. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

interface SeedGuardInput {
  /** Usually `process.env`. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The DATABASE_URL the seed would write to. */
  readonly databaseUrl: string | undefined;
}

/**
 * The demo seed TRUNCATEs every Vybe table and creates accounts with a known
 * password, so it runs only when ALL of these hold:
 *
 * 1. `VYBE_ALLOW_SEED=1` (explicit opt-in, set in the local `.env.local`),
 * 2. `NODE_ENV` is not `production` (no override),
 * 3. the database name starts with `vybe` and the host is local — unless
 *    `VYBE_SEED_ALLOW_ANY_DATABASE=1` is also set (e.g. a disposable CI box).
 *
 * Throws with the reason otherwise. Must run before any database write.
 */
export const assertSeedAllowed = ({ env, databaseUrl }: SeedGuardInput) => {
  if (env.VYBE_ALLOW_SEED !== "1") {
    throw new Error(
      "Refusing to seed: set VYBE_ALLOW_SEED=1 (local .env.local only) to wipe and reseed this database.",
    );
  }

  if (env.NODE_ENV === NodeEnv.PRODUCTION) {
    throw new Error("Refusing to seed demo data in production.");
  }

  if (!databaseUrl) {
    throw new Error("Refusing to seed: DATABASE_URL is not set.");
  }

  if (env.VYBE_SEED_ALLOW_ANY_DATABASE === "1") {
    return;
  }

  const url = new URL(databaseUrl);
  const name = decodeURIComponent(url.pathname.slice(1));

  if (!name.startsWith("vybe")) {
    throw new Error(
      `Refusing to seed database "${name}": only databases named vybe* are seeded.`,
    );
  }

  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new Error(
      `Refusing to seed database on host "${url.hostname}": only localhost is seeded (override: VYBE_SEED_ALLOW_ANY_DATABASE=1).`,
    );
  }
};
