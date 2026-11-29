/**
 * Shared setup for the moderation integration tests: a REAL Postgres database per test file,
 * the real Hono routers (`/api/moderation`, `/api/admin`) and real Better Auth sessions.
 */
import { Hono } from "hono";
import { expect } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";

export const TIMEOUT = 120_000;
const PASSWORD = "S3cure-Passw0rd!";

export interface SignedInUser {
  id: string;
  cookie: string;
}

export interface ModerationContext {
  db: typeof Db;
  schema: typeof Schema;
  auth: (typeof import("@workspace/auth/server"))["auth"];
  eq: (typeof import("@workspace/db"))["eq"];
  and: (typeof import("@workspace/db"))["and"];
  signIn: (
    email: string,
    role: "GUEST" | "HOST" | "ADMIN",
  ) => Promise<SignedInUser>;
  call: (
    path: string,
    user: SignedInUser | null,
    init?: { method?: string; json?: unknown },
  ) => Promise<Response>;
  close: () => Promise<void>;
}

export const setupModeration = async (
  suffix: string,
): Promise<ModerationContext> => {
  const { url } = await createTestDatabase(suffix);

  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret",
    BETTER_AUTH_URL: "http://localhost:3200",
  });

  const { eq, and } = await import("@workspace/db");
  const schema = await import("@workspace/db/schema");
  const { db } = await import("@workspace/db/server");
  const { auth } = await import("@workspace/auth/server");
  const { adminRouter } = await import("../../modules/admin/router");
  const { moderationRouter } = await import("../../modules/moderation/router");
  const { onError } = await import("../../utils/on-error");
  const { localize } = await import("../../middleware");

  /* Same wiring as `appRouter` for the routers under test. */
  const app: Pick<Hono, "request"> = new Hono<{
    Variables: { locale: string };
  }>()
    .basePath("/api")
    .use(localize)
    .route("/admin", adminRouter)
    .route("/moderation", moderationRouter)
    .onError(onError);

  const signIn = async (
    email: string,
    role: "GUEST" | "HOST" | "ADMIN",
  ): Promise<SignedInUser> => {
    await auth.api.signUpEmail({
      body: { email, password: PASSWORD, name: email.split("@")[0] ?? email },
    });
    await db
      .update(schema.user)
      .set({ emailVerified: true, role })
      .where(eq(schema.user.email, email));

    const response = await auth.api.signInEmail({
      body: { email, password: PASSWORD },
      asResponse: true,
    });
    expect(response.status).toBe(200);

    const cookie = response.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0])
      .join("; ");
    /*
     * Admins must have two-factor enrolled (`requireAdminSecurity`). Set it AFTER
     * sign-in: enrolled before, Better Auth would ask for a TOTP code instead…
     */
    if (role === "ADMIN") {
      const [enrolled] = await db
        .update(schema.user)
        .set({ twoFactorEnabled: true })
        .where(eq(schema.user.email, email))
        .returning({ id: schema.user.id });
      /* …and record that this session passed it, as a TOTP sign-in would. */
      const sessions = await db
        .select({ id: schema.session.id })
        .from(schema.session)
        .where(eq(schema.session.userId, enrolled?.id ?? ""));
      await db
        .insert(schema.sessionMfa)
        .values(
          sessions.map((row) => ({
            sessionId: row.id,
            userId: enrolled?.id ?? "",
            method: "totp",
          })),
        )
        .onConflictDoNothing();
    }
    const row = await db.query.user.findFirst({
      where: (user, { eq }) => eq(user.email, email),
    });

    return { id: row?.id ?? "", cookie };
  };

  const call: ModerationContext["call"] = async (path, user, init = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(user ? { cookie: user.cookie } : {}),
        ...(init.json ? { "content-type": "application/json" } : {}),
      },
      body: init.json ? JSON.stringify(init.json) : undefined,
    });

  return {
    db,
    schema,
    auth,
    eq,
    and,
    signIn,
    call,
    close: async () => {
      await db?.$client.end();
    },
  };
};

/** A listing in any status, owned by `hostId`. */
export const makeExperience = async (
  ctx: ModerationContext,
  hostId: string,
  overrides: Partial<typeof Schema.experience.$inferInsert> = {},
) => {
  const slug = `exp-${Math.random().toString(36).slice(2, 10)}`;
  const [row] = await ctx.db
    .insert(ctx.schema.experience)
    .values({
      hostId,
      slug,
      titleAr: "رحلة إلى الحافة",
      titleEn: "Edge of the World hike",
      descriptionAr: "وصف",
      descriptionEn: "Description",
      category: "ADVENTURE",
      city: "Riyadh",
      priceHalalas: 25_000,
      durationMinutes: 120,
      maxGuests: 8,
      status: "PENDING",
      ...overrides,
    })
    .returning();

  if (!row) {
    throw new Error("experience not created");
  }

  return row;
};

/** A confirmed booking (needed because a review belongs to one). */
export const makeBooking = async (
  ctx: ModerationContext,
  {
    guestId,
    experience,
  }: { guestId: string; experience: { id: string; hostId: string } },
) => {
  const startsAt = new Date(Date.now() - 3 * 86_400_000);
  const endsAt = new Date(startsAt.getTime() + 2 * 3_600_000);

  const [slot] = await ctx.db
    .insert(ctx.schema.availabilitySlot)
    .values({
      experienceId: experience.id,
      startsAt,
      endsAt,
      capacity: 8,
      seatsLeft: 6,
    })
    .returning();

  const [row] = await ctx.db
    .insert(ctx.schema.booking)
    .values({
      code: `VYB-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      guestId,
      hostId: experience.hostId,
      experienceId: experience.id,
      slotId: slot?.id ?? "",
      guests: 2,
      unitPriceHalalas: 10_000,
      subtotalHalalas: 20_000,
      serviceFeeHalalas: 2_400,
      totalHalalas: 22_400,
      titleAr: "رحلة",
      titleEn: "Trip",
      startsAt,
      endsAt,
      timezone: "Asia/Riyadh",
      cancellationPolicy: "FLEXIBLE",
      status: "COMPLETED",
    })
    .returning();

  if (!row) {
    throw new Error("booking not created");
  }

  return row;
};
