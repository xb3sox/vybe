/**
 * Shared setup for the communities integration tests: a REAL Postgres database per
 * test file, the real Hono router and real Better Auth sessions.
 */
import { Hono } from "hono";
import { expect } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

export const TIMEOUT = 120_000;
const PASSWORD = "S3cure-Passw0rd!";

export interface SignedInUser {
  id: string;
  cookie: string;
}

type Role = "GUEST" | "HOST" | "ADMIN";

const json = async <T = Record<string, unknown>>(response: Response) =>
  (await response.json()) as T;

export const setupCommunities = async (suffix: string) => {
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
  const { communitiesRouter } = await import("../modules/communities/router");
  const { notificationsRouter } =
    await import("../modules/notifications/router");
  const { onError } = await import("../utils/on-error");
  const { localize } = await import("../middleware");

  const app = new Hono<{ Variables: { locale: string } }>()
    .basePath("/api")
    .use(localize)
    .route("/communities", communitiesRouter)
    .route("/notifications", notificationsRouter)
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

  /** A community owned by `ownerId` (who is also its first member). */
  const createCommunity = async (
    ownerId: string | null,
    overrides: Partial<typeof schema.community.$inferInsert> = {},
  ) => {
    const slug = overrides.slug ?? `club-${unique()}`;
    const [row] = await db
      .insert(schema.community)
      .values({
        slug,
        nameAr: "نادي المشي",
        nameEn: "Hiking club",
        descriptionAr: "وصف النادي",
        descriptionEn: "A club for hikers",
        tags: ["hiking", "desert"],
        city: "Abha",
        createdById: ownerId,
        memberCount: ownerId ? 1 : 0,
        ...overrides,
      })
      .returning();
    if (ownerId && row) {
      await db
        .insert(schema.communityMembership)
        .values({ communityId: row.id, userId: ownerId });
    }

    return row as typeof schema.community.$inferSelect;
  };

  const join = (user: SignedInUser, slug: string) =>
    call(`/communities/${slug}/membership`, user, { method: "PUT" });

  const createPost = (user: SignedInUser, slug: string, body: string) =>
    call(`/communities/${slug}/posts`, user, {
      method: "POST",
      json: { body },
    });

  const ban = (userId: string) =>
    db
      .update(schema.user)
      .set({ banned: true })
      .where(orm.eq(schema.user.id, userId));

  const notificationsOf = (userId: string) =>
    db
      .select()
      .from(schema.notification)
      .where(orm.eq(schema.notification.userId, userId));

  /** An approved listing, for "share an experience" and the linked-experiences list. */
  const createListing = async (hostId: string, category = "DESERT") => {
    const id = `exp_${unique()}`;
    await db.insert(schema.experience).values({
      id,
      hostId,
      slug: `listing-${id.replace("_", "-")}`,
      titleAr: "عشاء في الصحراء",
      titleEn: "Desert dinner",
      descriptionAr: "وصف",
      descriptionEn: "Description",
      category: category as "DESERT",
      city: "Riyadh",
      priceHalalas: 10_000,
      durationMinutes: 120,
      maxGuests: 10,
      status: "APPROVED",
    });

    return id;
  };

  return {
    db,
    schema,
    orm,
    app,
    signIn,
    call,
    json,
    unique,
    createCommunity,
    createListing,
    join,
    createPost,
    ban,
    notificationsOf,
    close: async () => {
      await db?.$client.end();
    },
  };
};

export type CommunitiesContext = Awaited<ReturnType<typeof setupCommunities>>;
