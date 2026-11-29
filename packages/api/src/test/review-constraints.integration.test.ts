/**
 * Foundation review fixes (data integrity) — run against a REAL Postgres database
 * (`<DATABASE_URL db>_test_constraints`, recreated empty on every run).
 *
 * Pins the constraints added by `0017_foundation_review_fixes`, the demo-seed
 * guard and the test-database name guard. Never weaken them.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, getTestDatabaseName } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";

const TIMEOUT = 120_000;
const HOUR = 60 * 60 * 1000;

const CHECK_VIOLATION = "23514";
const UNIQUE_VIOLATION = "23505";
const FK_VIOLATION = "23503";
/* ON DELETE RESTRICT reports 23001 (restrict_violation) on PG 18, 23503 before. */
const FK_BLOCKED = ["23001", "23503"];

let db: typeof Db;
let schema: typeof Schema;
let eq: (typeof import("@workspace/db"))["eq"];
let testUrl = "";

/** Postgres error code of a rejected statement (drizzle wraps the driver error in `cause`). */
const pgCode = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    const source = (error as { cause?: unknown }).cause ?? error;
    return (source as { code?: string }).code ?? "unknown";
  }

  return "no-error";
};

const ids = {
  guest: "c_guest",
  host: "c_host",
  otherHost: "c_host_other",
  experience: "c_experience",
  bareExperience: "c_experience_bare",
  slot: "c_slot",
};

const bookingValues = (overrides: Partial<Schema.NewBooking> = {}) => {
  const startsAt = new Date(Date.now() + 48 * HOUR);

  return {
    code: `VYB-${Math.random().toString(36).slice(2, 10)}`,
    guestId: ids.guest,
    hostId: ids.host,
    experienceId: ids.experience,
    slotId: ids.slot,
    guests: 2,
    unitPriceHalalas: 10_000,
    subtotalHalalas: 20_000,
    serviceFeeHalalas: 2_400,
    totalHalalas: 22_400,
    titleAr: "تجربة",
    titleEn: "Experience",
    startsAt,
    endsAt: new Date(startsAt.getTime() + 2 * HOUR),
    timezone: "Asia/Riyadh",
    cancellationPolicy: "FLEXIBLE",
    status: "PENDING_PAYMENT",
    holdExpiresAt: new Date(Date.now() + HOUR / 4),
    ...overrides,
  } satisfies Schema.NewBooking;
};

const movement = (overrides: Partial<Schema.NewMoneyMovement>) =>
  ({
    type: "REFUND",
    provider: "sandbox",
    providerRef: `c_ref_${Math.random().toString(36).slice(2)}`,
    amountHalalas: 100,
    operationKey: `c:${Math.random().toString(36).slice(2)}`,
    ...overrides,
  }) satisfies Schema.NewMoneyMovement;

beforeAll(async () => {
  const { url } = await createTestDatabase("constraints");
  testUrl = url;

  Object.assign(process.env, { DATABASE_URL: url, SKIP_ENV_VALIDATION: "1" });

  ({ eq } = await import("@workspace/db"));
  schema = await import("@workspace/db/schema");
  ({ db } = await import("@workspace/db/server"));

  await db.insert(schema.user).values([
    { id: ids.guest, name: "Guest", email: "guest@constraints.local" },
    { id: ids.host, name: "Host", email: "host@constraints.local" },
    { id: ids.otherHost, name: "Host 2", email: "host2@constraints.local" },
  ]);

  const experience = {
    hostId: ids.host,
    titleAr: "تجربة",
    titleEn: "Experience",
    descriptionAr: "وصف",
    descriptionEn: "Description",
    category: "HERITAGE",
    city: "Riyadh",
    priceHalalas: 10_000,
    durationMinutes: 120,
    maxGuests: 6,
  } satisfies Omit<Schema.NewExperience, "slug">;

  await db.insert(schema.experience).values([
    { ...experience, id: ids.experience, slug: "c-experience" },
    { ...experience, id: ids.bareExperience, slug: "c-experience-bare" },
  ]);

  const startsAt = new Date(Date.now() + 48 * HOUR);
  await db.insert(schema.availabilitySlot).values({
    id: ids.slot,
    experienceId: ids.experience,
    startsAt,
    endsAt: new Date(startsAt.getTime() + 2 * HOUR),
    capacity: 6,
    seatsLeft: 6,
  });
}, TIMEOUT);

afterAll(async () => {
  await db?.$client.end();
});

describe("bookings", () => {
  it("reject a pending booking without a hold expiry", async () => {
    const noExpiry = () =>
      db.insert(schema.booking).values(bookingValues({ holdExpiresAt: null }));

    expect(await pgCode(noExpiry)).toBe(CHECK_VIOLATION);
  });

  it("reject a second live (pending or confirmed) booking for the same guest and slot", async () => {
    await db.insert(schema.booking).values(bookingValues({ id: "c_pending" }));

    const secondPending = () =>
      db.insert(schema.booking).values(bookingValues());
    const confirmedNextToPending = () =>
      db.insert(schema.booking).values(bookingValues({ status: "CONFIRMED" }));
    const expired = () =>
      db.insert(schema.booking).values(bookingValues({ status: "EXPIRED" }));

    expect(await pgCode(secondPending)).toBe(UNIQUE_VIOLATION);
    expect(await pgCode(confirmedNextToPending)).toBe(UNIQUE_VIOLATION);
    /* Dead holds do not block a new attempt. */
    expect(await pgCode(expired)).toBe("no-error");
  });

  it("reject a subtotal that is not unit price × guests", async () => {
    const wrongSubtotal = () =>
      db.insert(schema.booking).values(
        bookingValues({
          status: "CANCELLED",
          subtotalHalalas: 5_000,
          serviceFeeHalalas: 0,
          totalHalalas: 5_000,
        }),
      );

    expect(await pgCode(wrongSubtotal)).toBe(CHECK_VIOLATION);
  });
});

describe("ledger", () => {
  const ledger = {
    otherBooking: "c_booking_other",
    payment: "c_payment",
    payout: "c_payout",
  };

  beforeAll(async () => {
    await db
      .insert(schema.booking)
      .values(bookingValues({ id: ledger.otherBooking, status: "CANCELLED" }));
    await db.insert(schema.payment).values({
      id: ledger.payment,
      bookingId: "c_pending",
      userId: ids.guest,
      amountHalalas: 22_400,
      provider: "sandbox",
      providerRef: "c_pay_1",
    });
    await db.insert(schema.payout).values({
      id: ledger.payout,
      hostId: ids.host,
      amountHalalas: 1_000,
      operationKey: "client-key-1",
    });
  });

  it("reject a refund linked only to a payout", async () => {
    const refundOnPayout = () =>
      db
        .insert(schema.moneyMovement)
        .values(movement({ type: "REFUND", payoutId: ledger.payout }));

    expect(await pgCode(refundOnPayout)).toBe(CHECK_VIOLATION);
  });

  it("reject a payment movement pointing at another booking", async () => {
    const mismatched = () =>
      db.insert(schema.moneyMovement).values(
        movement({
          type: "CAPTURE",
          paymentId: ledger.payment,
          bookingId: ledger.otherBooking,
        }),
      );

    expect(await pgCode(mismatched)).toBe(FK_VIOLATION);
  });

  it("accept the subject each movement type allows", async () => {
    const capture = () =>
      db.insert(schema.moneyMovement).values(
        movement({
          type: "CAPTURE",
          paymentId: ledger.payment,
          bookingId: "c_pending",
        }),
      );
    const payout = () =>
      db
        .insert(schema.moneyMovement)
        .values(movement({ type: "PAYOUT", payoutId: ledger.payout }));

    expect(await pgCode(capture)).toBe("no-error");
    expect(await pgCode(payout)).toBe("no-error");
  });

  it("scope payout request keys to the host", async () => {
    const otherHostSameKey = () =>
      db.insert(schema.payout).values({
        hostId: ids.otherHost,
        amountHalalas: 1_000,
        operationKey: "client-key-1",
      });
    const sameHostSameKey = () =>
      db.insert(schema.payout).values({
        hostId: ids.host,
        amountHalalas: 1_000,
        operationKey: "client-key-1",
      });

    expect(await pgCode(otherHostSameKey)).toBe("no-error");
    expect(await pgCode(sameHostSameKey)).toBe(UNIQUE_VIOLATION);
  });
});

describe("conversations", () => {
  it("keep their listing: deleting a listing with threads is refused", async () => {
    await db.insert(schema.conversation).values({
      userAId: ids.guest,
      userBId: ids.host,
      experienceId: ids.bareExperience,
    });

    const deleteListing = () =>
      db
        .delete(schema.experience)
        .where(eq(schema.experience.id, ids.bareExperience));

    expect(FK_BLOCKED).toContain(await pgCode(deleteListing));
  });
});

describe("demo seed", () => {
  const require = createRequire(import.meta.url);
  const tsxCli = require.resolve("tsx/cli");
  const seedScript = fileURLToPath(
    new URL("../../../db/src/scripts/seed/index.ts", import.meta.url),
  );

  const runSeed = (overrides: Record<string, string | undefined>) => {
    const env: Record<string, string | undefined> = {
      ...process.env,
      SKIP_ENV_VALIDATION: "1",
      DATABASE_URL: testUrl,
      ...overrides,
    };

    for (const key of Object.keys(env)) {
      if (env[key] === undefined) delete env[key];
    }

    const result = spawnSync(process.execPath, [tsxCli, seedScript], {
      env,
      encoding: "utf8",
      timeout: TIMEOUT,
    });

    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
    };
  };

  const userCount = () => db.$count(schema.user);

  it(
    "refuses without the explicit opt-in, in production, and off localhost vybe* databases",
    async () => {
      const before = await userCount();
      const remote = new URL(testUrl);
      remote.hostname = "db.example.com";
      const foreignName = new URL(testUrl);
      foreignName.pathname = "/production";

      const attempts = [
        runSeed({ VYBE_ALLOW_SEED: undefined }),
        runSeed({ VYBE_ALLOW_SEED: "1", NODE_ENV: "production" }),
        runSeed({ VYBE_ALLOW_SEED: "1", DATABASE_URL: remote.toString() }),
        runSeed({ VYBE_ALLOW_SEED: "1", DATABASE_URL: foreignName.toString() }),
      ];

      for (const attempt of attempts) {
        expect(attempt.status).not.toBe(0);
        expect(attempt.output).toContain("Refusing to seed");
      }

      /* Nothing was truncated. */
      expect(await userCount()).toBe(before);
    },
    TIMEOUT,
  );
});

describe("test database names", () => {
  it("are refused when Postgres would truncate them", () => {
    expect(() => getTestDatabaseName("vybe", "x".repeat(60))).toThrow(
      /exceeds 63 bytes/,
    );
    expect(() => getTestDatabaseName("v".repeat(63), "a")).toThrow(
      /exceeds 63 bytes/,
    );
  });

  it("are refused for unsafe identifiers", () => {
    expect(() => getTestDatabaseName('vybe"; drop', "a")).toThrow(/Unsafe/);
    expect(() => getTestDatabaseName("vybe", "A-b")).toThrow(/Unsafe/);
  });

  it("never equal the base database", () => {
    expect(getTestDatabaseName("vybe_alice", "bookings")).toBe(
      "vybe_alice_test_bookings",
    );
  });
});
