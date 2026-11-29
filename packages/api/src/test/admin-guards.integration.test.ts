/**
 * Foundation review fixes (access control + audit) — run against a REAL Postgres
 * database (`<DATABASE_URL db>_test_guards`, recreated empty on every run).
 *
 * Pins: fresh-read guards on the admin + account APIs, audited admin
 * mutations, and the disabled direct Better Auth paths. Never weaken them.
 */
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 120_000;
const PASSWORD = "S3cure-Passw0rd!";

let db: typeof Db;
let schema: typeof Schema;
let auth: (typeof import("@workspace/auth/server"))["auth"];
let eq: (typeof import("@workspace/db"))["eq"];
let and: (typeof import("@workspace/db"))["and"];
let app: Pick<Hono, "request">;

interface SignedInUser {
  id: string;
  cookie: string;
}

/** Registers, verifies and signs in a user; returns its session cookies (incl. the cookie cache). */
const signIn = async (
  email: string,
  role: "GUEST" | "HOST" | "ADMIN",
): Promise<SignedInUser> => {
  await auth.api.signUpEmail({
    body: { email, password: PASSWORD, name: email },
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

const call = (
  path: string,
  user: SignedInUser,
  init: { method?: string; json?: unknown } = {},
) =>
  app.request(`/api${path}`, {
    method: init.method ?? "GET",
    headers: {
      cookie: user.cookie,
      ...(init.json ? { "content-type": "application/json" } : {}),
    },
    body: init.json ? JSON.stringify(init.json) : undefined,
  });

const rejects = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch {
    return true;
  }

  return false;
};

beforeAll(async () => {
  const { url } = await createTestDatabase("guards");

  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret",
    BETTER_AUTH_URL: "http://localhost:3200",
  });

  ({ eq, and } = await import("@workspace/db"));
  schema = await import("@workspace/db/schema");
  ({ db } = await import("@workspace/db/server"));
  ({ auth } = await import("@workspace/auth/server"));

  const { adminRouter } = await import("../modules/admin/router");
  const { userRouter } = await import("../modules/user/router");
  const { onError } = await import("../utils/on-error");
  const { localize } = await import("../middleware");

  /* Same wiring as `appRouter` for the two routers under test. */
  app = new Hono<{ Variables: { locale: string } }>()
    .basePath("/api")
    .use(localize)
    .route("/admin", adminRouter)
    .route("/user", userRouter)
    .onError(onError);
}, TIMEOUT);

afterAll(async () => {
  await db?.$client.end();
});

describe("fresh-read guards", () => {
  it(
    "deny a demoted admin even while the cookie cache still says ADMIN",
    async () => {
      const admin = await signIn("demoted@guards.local", "ADMIN");
      expect((await call("/admin/summary", admin)).status).toBe(200);

      await db
        .update(schema.user)
        .set({ role: "GUEST" })
        .where(eq(schema.user.id, admin.id));

      /* The 5-minute cookie cache is stale on purpose… */
      const cached = await auth.api.getSession({
        headers: new Headers({ cookie: admin.cookie }),
      });
      expect(cached?.user.role).toBe("ADMIN");

      /* …but the admin API reads the database. */
      expect((await call("/admin/summary", admin)).status).toBe(403);
    },
    TIMEOUT,
  );

  it(
    "deny a banned user on the account API",
    async () => {
      const member = await signIn("banned@guards.local", "GUEST");
      expect((await call("/user/sessions", member)).status).toBe(200);

      await db
        .update(schema.user)
        .set({ banned: true })
        .where(eq(schema.user.id, member.id));

      expect((await call("/user/sessions", member)).status).toBe(403);
    },
    TIMEOUT,
  );
});

describe("admin mutations", () => {
  let admin: SignedInUser;
  let target: SignedInUser;

  beforeAll(async () => {
    admin = await signIn("admin@guards.local", "ADMIN");
    target = await signIn("target@guards.local", "GUEST");
  }, TIMEOUT);

  const auditRows = (action: string) =>
    db
      .select()
      .from(schema.adminAuditLog)
      .where(
        and(
          eq(schema.adminAuditLog.action, action),
          eq(schema.adminAuditLog.targetId, target.id),
        ),
      );

  it(
    "refuse the direct Better Auth ban and hard-delete paths",
    async () => {
      const adminHeaders = new Headers({ cookie: admin.cookie });
      const targetHeaders = new Headers({ cookie: target.cookie });

      expect(
        await rejects(() =>
          auth.api.banUser({
            body: { userId: target.id },
            headers: adminHeaders,
          }),
        ),
      ).toBe(true);
      expect(
        await rejects(() =>
          auth.api.removeUser({
            body: { userId: target.id },
            headers: adminHeaders,
          }),
        ),
      ).toBe(true);
      expect(
        await rejects(() =>
          auth.api.deleteUser({ body: {}, headers: targetHeaders }),
        ),
      ).toBe(true);

      const row = await db.query.user.findFirst({
        where: (user, { eq }) => eq(user.id, target.id),
      });
      expect(row?.banned).toBeFalsy();
    },
    TIMEOUT,
  );

  it(
    "ban: suspends, revokes every session and writes an audit row",
    async () => {
      const response = await call(`/admin/users/${target.id}/ban`, admin, {
        method: "POST",
        json: { banReason: "spam", banExpiresIn: 3600 },
      });
      expect(response.status).toBe(200);

      const row = await db.query.user.findFirst({
        where: (user, { eq }) => eq(user.id, target.id),
      });
      expect(row?.banned).toBe(true);
      expect(row?.banReason).toBe("spam");
      expect(
        await db.$count(schema.session, eq(schema.session.userId, target.id)),
      ).toBe(0);

      const [audit] = await auditRows("user.suspend");
      expect(audit?.actorId).toBe(admin.id);
      expect(audit?.targetType).toBe("user");
      expect(audit?.metadata).toMatchObject({ reason: "spam" });

      /* The revoked session no longer reaches the account API. */
      expect((await call("/user/sessions", target)).status).toBe(401);
    },
    TIMEOUT,
  );

  it(
    "unban: lifts the suspension and writes an audit row",
    async () => {
      const response = await call(`/admin/users/${target.id}/unban`, admin, {
        method: "POST",
      });
      expect(response.status).toBe(200);

      const row = await db.query.user.findFirst({
        where: (user, { eq }) => eq(user.id, target.id),
      });
      expect(row?.banned).toBe(false);
      expect(await auditRows("user.unsuspend")).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "delete linked account: removes it and writes an audit row",
    async () => {
      const [linked] = await db
        .select()
        .from(schema.account)
        .where(eq(schema.account.userId, target.id));
      expect(linked).toBeDefined();

      const response = await call(
        `/admin/users/${target.id}/accounts/${linked?.id}`,
        admin,
        { method: "DELETE" },
      );
      expect(response.status).toBe(200);

      expect(
        await db.$count(schema.account, eq(schema.account.userId, target.id)),
      ).toBe(0);
      const [audit] = await auditRows("user.account.delete");
      expect(audit?.metadata).toMatchObject({ accountId: linked?.id });
    },
    TIMEOUT,
  );

  it(
    "reject an admin banning themselves, without an audit row",
    async () => {
      const response = await call(`/admin/users/${admin.id}/ban`, admin, {
        method: "POST",
        json: {},
      });

      expect(response.status).toBe(400);
      expect(
        await db.$count(
          schema.adminAuditLog,
          eq(schema.adminAuditLog.targetId, admin.id),
        ),
      ).toBe(0);
    },
    TIMEOUT,
  );
});
