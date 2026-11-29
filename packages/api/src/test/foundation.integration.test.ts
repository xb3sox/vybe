/**
 * Foundation integration tests — run against a REAL Postgres database
 * (`<DATABASE_URL db>_test_foundation`, recreated empty on every run).
 *
 * They pin the invariants the rest of Vybe relies on. Never weaken them.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";

const sendEmail = vi.fn<
  (input: { to: string; template: string }) => Promise<void>
>(() => Promise.resolve());
vi.mock("@workspace/email/server", () => ({ sendEmail }));

const TIMEOUT = 120_000;
const HOUR = 60 * 60 * 1000;

let db: typeof Db;
let schema: typeof Schema;
let auth: (typeof import("@workspace/auth/server"))["auth"];
let sql: (typeof import("@workspace/db"))["sql"];
let eq: (typeof import("@workspace/db"))["eq"];
let tableCount = 0;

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

const CHECK_VIOLATION = "23514";
const UNIQUE_VIOLATION = "23505";
/* ON DELETE RESTRICT reports 23001 (restrict_violation) on PG 18, 23503 before. */
const FK_BLOCKED = ["23001", "23503"];

const ids = {
  guest: "t_guest",
  host: "t_host",
  experience: "t_experience",
  otherExperience: "t_experience_other",
  slot: "t_slot",
  booking: "t_booking",
  payment: "t_payment",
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
    status: "CONFIRMED",
    ...overrides,
  } satisfies Schema.NewBooking;
};

beforeAll(async () => {
  const { url } = await createTestDatabase("foundation");

  /* Repoint the app at the empty test database before any module reads its env. */
  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret",
    BETTER_AUTH_URL: "http://localhost:3200",
  });

  ({ sql, eq } = await import("@workspace/db"));
  schema = await import("@workspace/db/schema");
  ({ db } = await import("@workspace/db/server"));
  ({ auth } = await import("@workspace/auth/server"));

  const [row] = await db.execute<{ count: number }>(
    sql`select count(*)::int as count from information_schema.tables where table_schema = 'public'`,
  );
  tableCount = row?.count ?? 0;

  await db.insert(schema.user).values([
    { id: ids.guest, name: "Guest", email: "guest@test.local" },
    { id: ids.host, name: "Host", email: "host@test.local", role: "HOST" },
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
    { ...experience, id: ids.experience, slug: "test-experience" },
    { ...experience, id: ids.otherExperience, slug: "other-experience" },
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

describe("migrations", () => {
  it("apply cleanly on an empty database", () => {
    /* Better Auth + billing + Vybe tables. */
    expect(tableCount).toBeGreaterThanOrEqual(35);
  });

  it("default new users to the GUEST role and the Arabic locale", async () => {
    const guest = await db.query.user.findFirst({
      where: (user, { eq }) => eq(user.id, ids.guest),
    });

    expect(guest?.role).toBe("GUEST");
    expect(guest?.locale).toBe("ar");
    expect(guest?.accountType).toBe("INDIVIDUAL");
  });
});

describe("seats", () => {
  it("reject an atomic decrement that would oversell the slot", async () => {
    const oversell = () =>
      db
        .update(schema.availabilitySlot)
        .set({ seatsLeft: sql`${schema.availabilitySlot.seatsLeft} - 7` })
        .where(eq(schema.availabilitySlot.id, ids.slot));

    expect(await pgCode(oversell)).toBe(CHECK_VIOLATION);

    const [slot] = await db
      .select()
      .from(schema.availabilitySlot)
      .where(eq(schema.availabilitySlot.id, ids.slot));
    expect(slot?.seatsLeft).toBe(6);
  });

  it("reject releasing more seats than the capacity", async () => {
    const overRelease = () =>
      db
        .update(schema.availabilitySlot)
        .set({ seatsLeft: sql`${schema.availabilitySlot.seatsLeft} + 1` })
        .where(eq(schema.availabilitySlot.id, ids.slot));

    expect(await pgCode(overRelease)).toBe(CHECK_VIOLATION);
  });
});

describe("bookings", () => {
  it("allow one CONFIRMED booking per guest and slot", async () => {
    await db.insert(schema.booking).values(bookingValues({ id: ids.booking }));

    const duplicate = () => db.insert(schema.booking).values(bookingValues());
    expect(await pgCode(duplicate)).toBe(UNIQUE_VIOLATION);
  });

  it("still allow a non-confirmed booking for the same guest and slot", async () => {
    const cancelled = () =>
      db.insert(schema.booking).values(bookingValues({ status: "CANCELLED" }));

    expect(await pgCode(cancelled)).toBe("no-error");
  });

  it("reject a slot that belongs to another experience", async () => {
    const mismatched = () =>
      db.insert(schema.booking).values(
        bookingValues({
          experienceId: ids.otherExperience,
          status: "CANCELLED",
        }),
      );

    expect(FK_BLOCKED).toContain(await pgCode(mismatched));
  });

  it("reject a total that is not subtotal + fee, and negative money", async () => {
    const wrongTotal = () =>
      db
        .insert(schema.booking)
        .values(bookingValues({ status: "CANCELLED", totalHalalas: 1 }));
    const negative = () =>
      db.insert(schema.booking).values(
        bookingValues({
          status: "CANCELLED",
          subtotalHalalas: -100,
          serviceFeeHalalas: 0,
          totalHalalas: -100,
        }),
      );

    expect(await pgCode(wrongTotal)).toBe(CHECK_VIOLATION);
    expect(await pgCode(negative)).toBe(CHECK_VIOLATION);
  });
});

describe("financial history", () => {
  it("cannot be erased by deleting its parents (ON DELETE RESTRICT)", async () => {
    await db.insert(schema.payment).values({
      id: ids.payment,
      bookingId: ids.booking,
      userId: ids.guest,
      amountHalalas: 22_400,
      provider: "sandbox",
      providerRef: "test_pay_1",
      status: "PAID",
    });

    const deleteGuest = () =>
      db.delete(schema.user).where(eq(schema.user.id, ids.guest));
    const deleteHost = () =>
      db.delete(schema.user).where(eq(schema.user.id, ids.host));
    const deleteExperience = () =>
      db
        .delete(schema.experience)
        .where(eq(schema.experience.id, ids.experience));
    const deleteSlot = () =>
      db
        .delete(schema.availabilitySlot)
        .where(eq(schema.availabilitySlot.id, ids.slot));
    const deleteBooking = () =>
      db.delete(schema.booking).where(eq(schema.booking.id, ids.booking));

    for (const attempt of [
      deleteGuest,
      deleteHost,
      deleteExperience,
      deleteSlot,
      deleteBooking,
    ]) {
      expect(FK_BLOCKED).toContain(await pgCode(attempt));
    }
  });

  it("keeps money_movement rows immutable and operation keys unique", async () => {
    const movement = {
      type: "CAPTURE",
      paymentId: ids.payment,
      bookingId: ids.booking,
      provider: "sandbox",
      providerRef: "test_cap_1",
      amountHalalas: 22_400,
      operationKey: "test:capture:1",
    } satisfies Schema.NewMoneyMovement;

    await db.insert(schema.moneyMovement).values(movement);

    const replay = () => db.insert(schema.moneyMovement).values(movement);
    const update = () =>
      db.update(schema.moneyMovement).set({ amountHalalas: 1 });
    const remove = () => db.delete(schema.moneyMovement);

    expect(await pgCode(replay)).toBe(UNIQUE_VIOLATION);
    expect(await pgCode(update)).toBe("23001");
    expect(await pgCode(remove)).toBe("23001");
    expect(await db.$count(schema.moneyMovement)).toBe(1);
  });
});

describe("sign-up", () => {
  const signUp = async (name: string) => {
    const response = await auth.api.signUpEmail({
      body: {
        email: "new.member@test.local",
        password: "S3cure-Passw0rd!",
        name,
      },
      asResponse: true,
    });

    return {
      status: response.status,
      body: (await response.json()) as {
        token: string | null;
        user: Record<string, unknown>;
      },
    };
  };

  it(
    "does not reveal whether an email is already registered",
    async () => {
      const first = await signUp("First");
      const second = await signUp("Second");

      expect(first.status).toBe(200);
      expect(second.status).toBe(first.status);
      /* Same shape, no session for either (email verification is required). */
      expect(Object.keys(second.body).sort()).toEqual(
        Object.keys(first.body).sort(),
      );
      expect(Object.keys(second.body.user).sort()).toEqual(
        Object.keys(first.body.user).sort(),
      );
      expect(first.body.token).toBeNull();
      expect(second.body.token).toBeNull();

      /* …and nothing was actually overwritten or duplicated. */
      const rows = await db
        .select()
        .from(schema.user)
        .where(eq(schema.user.email, "new.member@test.local"));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.name).toBe("First");
      expect(rows[0]?.emailVerified).toBe(false);
      expect(rows[0]?.role).toBe("GUEST");
    },
    TIMEOUT,
  );

  it("sends the verification email only for the real registration", () => {
    const verification = sendEmail.mock.calls.filter(
      ([input]) => input.to === "new.member@test.local",
    );

    expect(verification).toHaveLength(1);
  });

  it(
    "refuses sign-in until the email is verified",
    async () => {
      const response = await auth.api.signInEmail({
        body: { email: "new.member@test.local", password: "S3cure-Passw0rd!" },
        asResponse: true,
      });

      expect(response.status).toBe(403);
    },
    TIMEOUT,
  );
});
