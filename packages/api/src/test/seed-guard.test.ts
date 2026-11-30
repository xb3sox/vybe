/**
 * The demo seed wipes every Vybe table and creates accounts with a known
 * password: `assertSeedAllowed` (`packages/db/src/scripts/seed/guard.ts`,
 * used by both seed steps) must refuse anything but an opted-in, non-production,
 * local `vybe*` database. Never weaken these.
 */
import { describe, expect, it } from "vitest";

import { assertSeedAllowed } from "@workspace/db/seed-guard";

const LOCAL = "postgres://user:pass@localhost:5432/vybe_booking";
const allowed = { VYBE_ALLOW_SEED: "1", NODE_ENV: "development" };

describe("seed guard", () => {
  it("allows an opted-in, non-production, local vybe* database", () => {
    for (const databaseUrl of [
      LOCAL,
      "postgres://u:p@127.0.0.1:5432/vybe",
      "postgres://u:p@[::1]:5432/vybe_test",
    ]) {
      expect(() =>
        assertSeedAllowed({ env: allowed, databaseUrl }),
      ).not.toThrow();
    }
  });

  it("refuses without the explicit opt-in", () => {
    for (const flag of [undefined, "", "0", "true", "yes"]) {
      expect(() =>
        assertSeedAllowed({
          env: { NODE_ENV: "development", VYBE_ALLOW_SEED: flag },
          databaseUrl: LOCAL,
        }),
      ).toThrow(/VYBE_ALLOW_SEED=1/);
    }
  });

  it("refuses production, even with every override set", () => {
    expect(() =>
      assertSeedAllowed({
        env: {
          ...allowed,
          NODE_ENV: "production",
          VYBE_SEED_ALLOW_ANY_DATABASE: "1",
        },
        databaseUrl: LOCAL,
      }),
    ).toThrow(/production/);
  });

  it("refuses a missing DATABASE_URL", () => {
    expect(() =>
      assertSeedAllowed({ env: allowed, databaseUrl: undefined }),
    ).toThrow(/DATABASE_URL/);
  });

  it("refuses databases not named vybe*", () => {
    for (const name of ["postgres", "app", "prod_vybe", "VYBE"]) {
      expect(() =>
        assertSeedAllowed({
          env: allowed,
          databaseUrl: `postgres://u:p@localhost:5432/${name}`,
        }),
      ).toThrow(/only databases named vybe/);
    }
  });

  it("refuses non-local hosts", () => {
    for (const host of [
      "db.example.com",
      "10.0.0.5",
      "localhost.evil.example",
      "vybe-prod.internal",
    ]) {
      expect(() =>
        assertSeedAllowed({
          env: allowed,
          databaseUrl: `postgres://u:p@${host}:5432/vybe`,
        }),
      ).toThrow(/only localhost is seeded/);
    }
  });

  it("lets VYBE_SEED_ALLOW_ANY_DATABASE=1 skip only the name and host checks", () => {
    const env = { ...allowed, VYBE_SEED_ALLOW_ANY_DATABASE: "1" };
    expect(() =>
      assertSeedAllowed({
        env,
        databaseUrl: "postgres://u:p@ci-db.internal:5432/app",
      }),
    ).not.toThrow();
    /* The opt-in and the production check still apply. */
    expect(() =>
      assertSeedAllowed({
        env: { ...env, VYBE_ALLOW_SEED: undefined },
        databaseUrl: LOCAL,
      }),
    ).toThrow(/VYBE_ALLOW_SEED/);
  });
});
