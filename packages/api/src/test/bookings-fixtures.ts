/**
 * Shared setup for the bookings + payments integration tests (real Postgres,
 * fake payment provider). Each test file calls `setupBookingsTest(<suffix>)`
 * so it gets its own empty, migrated database.
 */
import { Hono } from "hono";
import { expect } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";

export const HOUR = 60 * 60 * 1000;
export const PASSWORD = "S3cure-Passw0rd!";
export const CRON_SECRET = "test-cron-secret-0123456789";

export interface SignedInUser {
  id: string;
  cookie: string;
}

export const setupBookingsTest = async (suffix: string) => {
  const { url } = await createTestDatabase(suffix);

  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret",
    BETTER_AUTH_URL: "http://localhost:3200",
    URL: "http://localhost:3200",
    CRON_SECRET,
  });

  const orm = await import("@workspace/db");
  const schema = await import("@workspace/db/schema");
  const { db } = await import("@workspace/db/server");
  const { auth } = await import("@workspace/auth/server");
  const payments = await import("@workspace/payments");
  const service = await import("../modules/bookings/service");
  const providerModule = await import("../modules/bookings/provider");
  const { bookingsRouter } = await import("../modules/bookings/router");
  const { paymentsRouter } = await import("../modules/payments/router");
  const { onError } = await import("../utils/on-error");
  const { localize } = await import("../middleware");

  const app = new Hono<{ Variables: { locale: string } }>()
    .basePath("/api")
    .use(localize)
    .route("/bookings", bookingsRouter)
    .route("/payments", paymentsRouter)
    .onError(onError);

  let counter = 0;
  const unique = () => `${Date.now().toString(36)}${(counter += 1)}`;

  /** Registers + signs in a user (verified unless told otherwise). */
  const signIn = async (
    options: { verified?: boolean; role?: "GUEST" | "HOST" | "ADMIN" } = {},
  ): Promise<SignedInUser> => {
    const email = `u${unique()}@test.local`;
    await auth.api.signUpEmail({
      body: { email, password: PASSWORD, name: email },
    });
    await db
      .update(schema.user)
      .set({
        emailVerified: options.verified ?? true,
        role: options.role ?? "GUEST",
      })
      .where(orm.eq(schema.user.email, email));

    const response = await auth.api.signInEmail({
      body: { email, password: PASSWORD },
      asResponse: true,
    });
    expect(response.status).toBe(200);
    const cookie = response.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0])
      .join("; ");
    const row = await db.query.user.findFirst({
      where: (user, { eq }) => eq(user.email, email),
    });
    return { id: row?.id ?? "", cookie };
  };

  /** Plain DB user (no session) — for service-level tests. */
  const createUser = async (role: "GUEST" | "HOST" | "ADMIN" = "GUEST") => {
    const id = `user_${unique()}`;
    await db.insert(schema.user).values({
      id,
      name: id,
      email: `${id}@test.local`,
      emailVerified: true,
      role,
    });
    return { id, role };
  };

  /** An approved listing with one slot. */
  const createListing = async (
    options: {
      hostId?: string;
      priceHalalas?: number;
      capacity?: number;
      startsInMs?: number;
      startsAt?: Date;
      maxGuests?: number;
    } = {},
  ) => {
    const hostId = options.hostId ?? (await createUser("HOST")).id;
    const id = `exp_${unique()}`;
    await db.insert(schema.experience).values({
      id,
      hostId,
      slug: id,
      titleAr: "عشاء في الصحراء",
      titleEn: "Desert dinner",
      descriptionAr: "وصف",
      descriptionEn: "Description",
      category: "DESERT",
      city: "Riyadh",
      priceHalalas: options.priceHalalas ?? 10_000,
      durationMinutes: 120,
      maxGuests: options.maxGuests ?? 10,
      status: "APPROVED",
    });
    const startsAt =
      options.startsAt ??
      new Date(Date.now() + (options.startsInMs ?? 72 * HOUR));
    const slotId = `slot_${unique()}`;
    const capacity = options.capacity ?? 10;
    await db.insert(schema.availabilitySlot).values({
      id: slotId,
      experienceId: id,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 2 * HOUR),
      capacity,
      seatsLeft: capacity,
    });
    return { experienceId: id, slotId, hostId, startsAt };
  };

  const slotOf = async (slotId: string) => {
    const [row] = await db
      .select()
      .from(schema.availabilitySlot)
      .where(orm.eq(schema.availabilitySlot.id, slotId));
    return row;
  };

  const bookingOf = async (bookingId: string) => {
    const [row] = await db
      .select()
      .from(schema.booking)
      .where(orm.eq(schema.booking.id, bookingId));
    return row;
  };

  const movementsOf = (bookingId: string) =>
    db
      .select()
      .from(schema.moneyMovement)
      .where(orm.eq(schema.moneyMovement.bookingId, bookingId));

  const paymentOf = async (bookingId: string) => {
    const [row] = await db
      .select()
      .from(schema.payment)
      .where(orm.eq(schema.payment.bookingId, bookingId));
    return row;
  };

  const chargesOf = (bookingId: string) =>
    db
      .select()
      .from(schema.bookingCharge)
      .where(orm.eq(schema.bookingCharge.bookingId, bookingId));

  /** Checkout + hosted payment creation, via the services. */
  const checkout = async (userId: string, slotId: string, guests: number) => {
    const result = await service.createCheckout({
      userId,
      slotId,
      guests,
      idempotencyKey: `key_${unique()}`,
    });
    const created = await service.ensureProviderPayment({
      chargeId: result.chargeId,
      locale: "ar",
    });
    return { ...result, providerRef: created.providerRef ?? "" };
  };

  /** Guest pays on the fake hosted page, then the signed webhook arrives. */
  const payAndWebhook = async (providerRef: string) => {
    payments.fakePaymentControls.settle(providerRef, "paid", "mada");
    return deliverWebhook(providerRef);
  };

  const deliverWebhook = async (providerRef: string) => {
    const { rawBody, headers } =
      payments.fakePaymentControls.webhook(providerRef);
    return app.request("/api/payments/webhooks/fake", {
      method: "POST",
      headers,
      body: rawBody,
    });
  };

  /** Confirmed booking for a new guest. */
  const confirmedBooking = async (
    slotId: string,
    guests: number,
    guestId?: string,
  ) => {
    const guest = guestId ?? (await createUser()).id;
    const result = await checkout(guest, slotId, guests);
    expect((await payAndWebhook(result.providerRef)).status).toBe(200);
    return { ...result, guestId: guest };
  };

  const call = (
    path: string,
    user: SignedInUser | null,
    init: {
      method?: string;
      json?: unknown;
      headers?: Record<string, string>;
    } = {},
  ) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(user ? { cookie: user.cookie } : {}),
        ...(init.json ? { "content-type": "application/json" } : {}),
        ...init.headers,
      },
      body: init.json ? JSON.stringify(init.json) : undefined,
    });

  return {
    db,
    schema,
    orm,
    auth,
    app,
    payments,
    service,
    providerModule,
    signIn,
    createUser,
    createListing,
    slotOf,
    bookingOf,
    paymentOf,
    chargesOf,
    movementsOf,
    checkout,
    payAndWebhook,
    deliverWebhook,
    confirmedBooking,
    call,
  };
};

export type BookingsTest = Awaited<ReturnType<typeof setupBookingsTest>>;
export type { Db, Schema };
