/**
 * Shared setup for the engagement integration tests (reviews, wishlist, notifications,
 * reports, profile): a REAL Postgres database per test file, the real Hono routers and
 * real Better Auth sessions.
 */
import { Hono } from "hono";
import { expect } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";

export const TIMEOUT = 120_000;
export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
const PASSWORD = "S3cure-Passw0rd!";

export interface SignedInUser {
  id: string;
  cookie: string;
}

type Role = "GUEST" | "HOST" | "ADMIN";

export const setupEngagement = async (suffix: string) => {
  const { url } = await createTestDatabase(suffix);

  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret",
    BETTER_AUTH_URL: "http://localhost:3200",
    URL: "http://localhost:3200",
  });

  const orm = await import("@workspace/db");
  const schema = await import("@workspace/db/schema");
  const { db } = await import("@workspace/db/server");
  const { auth } = await import("@workspace/auth/server");
  const { reviewsRouter } = await import("../modules/reviews/router");
  const { wishlistRouter } = await import("../modules/wishlist/router");
  const { notificationsRouter } =
    await import("../modules/notifications/router");
  const { reportsRouter } = await import("../modules/reports/router");
  const { profileRouter } = await import("../modules/profile/router");
  const { experiencesRouter } = await import("../modules/experiences/router");
  const reviewWrites = await import("../modules/reviews/write");
  const content = await import("../modules/moderation/content");
  const { onError } = await import("../utils/on-error");
  const { localize } = await import("../middleware");

  const app = new Hono<{ Variables: { locale: string } }>()
    .basePath("/api")
    .use(localize)
    .route("/reviews", reviewsRouter)
    .route("/wishlist", wishlistRouter)
    .route("/notifications", notificationsRouter)
    .route("/reports", reportsRouter)
    .route("/profile", profileRouter)
    .route("/experiences", experiencesRouter)
    .onError(onError);

  let counter = 0;
  const unique = () => `${Date.now().toString(36)}${(counter += 1)}`;

  /** Registers + signs in a user (verified unless told otherwise). */
  const signIn = async (
    options: { verified?: boolean; role?: Role; name?: string } = {},
  ): Promise<SignedInUser> => {
    const email = `u${unique()}@test.local`;
    await auth.api.signUpEmail({
      body: {
        email,
        password: PASSWORD,
        name: options.name ?? `Guest ${unique()}`,
      },
    });
    await db
      .update(schema.user)
      .set({ emailVerified: true, role: options.role ?? "GUEST" })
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

    /* Password sign-in needs a verified email, so un-verify AFTER the session exists. */
    if (options.verified === false) {
      await db
        .update(schema.user)
        .set({ emailVerified: false })
        .where(orm.eq(schema.user.email, email));
    }

    return { id: row?.id ?? "", cookie };
  };

  const call = async (
    path: string,
    user: SignedInUser | null,
    init: { method?: string; json?: unknown } = {},
  ) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(user ? { cookie: user.cookie } : {}),
        ...(init.json ? { "content-type": "application/json" } : {}),
      },
      body: init.json ? JSON.stringify(init.json) : undefined,
    });

  /** An approved listing owned by `hostId`, with one (past) slot. */
  const createListing = async (hostId: string) => {
    const id = `exp_${unique()}`;
    await db.insert(schema.experience).values({
      id,
      hostId,
      slug: `desert-dinner-${id.replace("_", "-")}`,
      titleAr: "عشاء في الصحراء",
      titleEn: "Desert dinner",
      descriptionAr: "وصف",
      descriptionEn: "Description",
      category: "DESERT",
      city: "Riyadh",
      priceHalalas: 10_000,
      durationMinutes: 120,
      maxGuests: 10,
      status: "APPROVED",
    });
    const slotId = `slot_${unique()}`;
    const startsAt = new Date(Date.now() - 3 * DAY);
    await db.insert(schema.availabilitySlot).values({
      id: slotId,
      experienceId: id,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 2 * HOUR),
      capacity: 10,
      seatsLeft: 10,
    });

    return {
      experienceId: id,
      slotId,
      slug: `desert-dinner-${id.replace("_", "-")}`,
      startsAt,
    };
  };

  /** A booking row in the given status (a distinct slot each time, so none collide). */
  const createBooking = async (input: {
    guestId: string;
    hostId: string;
    experienceId: string;
    status?: "COMPLETED" | "CONFIRMED" | "CANCELLED";
    completedDaysAgo?: number;
    /** Session still running: it ends this many ms from now. */
    endsInMs?: number;
  }) => {
    const slotId = `slot_${unique()}`;
    /* A distinct start per slot: (experience, start) is unique. */
    const startsAt = new Date(
      input.endsInMs === undefined
        ? Date.now() -
            Math.max(3, (input.completedDaysAgo ?? 0) + 1) * DAY -
            (counter += 1) * 60_000
        : Date.now() + input.endsInMs - 2 * HOUR - (counter += 1) * 1000,
    );
    await db.insert(schema.availabilitySlot).values({
      id: slotId,
      experienceId: input.experienceId,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 2 * HOUR),
      capacity: 10,
      seatsLeft: 10,
    });
    const status = input.status ?? "COMPLETED";
    const [row] = await db
      .insert(schema.booking)
      .values({
        code: `VYB-${unique()}`,
        guestId: input.guestId,
        hostId: input.hostId,
        experienceId: input.experienceId,
        slotId,
        guests: 1,
        unitPriceHalalas: 10_000,
        subtotalHalalas: 10_000,
        serviceFeeHalalas: 1_200,
        totalHalalas: 11_200,
        titleAr: "عشاء في الصحراء",
        titleEn: "Desert dinner",
        startsAt,
        endsAt: new Date(startsAt.getTime() + 2 * HOUR),
        timezone: "Asia/Riyadh",
        cancellationPolicy: "FLEXIBLE",
        status,
        completedAt:
          status === "COMPLETED"
            ? new Date(Date.now() - (input.completedDaysAgo ?? 1) * DAY)
            : null,
      })
      .returning();

    return row as typeof schema.booking.$inferSelect;
  };

  /** Host + listing + a completed booking for a fresh verified guest. */
  const completedTrip = async () => {
    const host = await signIn({ role: "HOST" });
    const guest = await signIn();
    const listing = await createListing(host.id);
    const booking = await createBooking({
      guestId: guest.id,
      hostId: host.id,
      experienceId: listing.experienceId,
    });

    return { host, guest, listing, booking };
  };

  const listingOf = async (experienceId: string) => {
    const [row] = await db
      .select()
      .from(schema.experience)
      .where(orm.eq(schema.experience.id, experienceId));

    return row as typeof schema.experience.$inferSelect;
  };

  const notificationsOf = (userId: string) =>
    db
      .select()
      .from(schema.notification)
      .where(orm.eq(schema.notification.userId, userId));

  return {
    db,
    schema,
    orm,
    app,
    reviewWrites,
    content,
    signIn,
    call,
    unique,
    createListing,
    createBooking,
    completedTrip,
    listingOf,
    notificationsOf,
    close: async () => {
      await db?.$client.end();
    },
  };
};

export type EngagementContext = Awaited<ReturnType<typeof setupEngagement>>;
export type { Schema, Db };
