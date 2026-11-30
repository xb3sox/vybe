import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";
/**
 * Auth rules from the old app's API suite (`main:tests/api.test.ts`) that had
 * no v2 test yet (#17, mapped in docs/audit/closeout.md): sign-out, privileged
 * sign-up fields, reset semantics, bans and forged verification links.
 * REAL Postgres (`<DATABASE_URL db>_test_oldauth`) and the real `appRouter`.
 * Never weaken these.
 */
import type { Hono } from "hono";

const sendEmail = vi.hoisted(() =>
  vi.fn<(input: { variables?: { url?: string } }) => Promise<void>>(() =>
    Promise.resolve(),
  ),
);
vi.mock("@workspace/email/server", () => ({ sendEmail }));

const TIMEOUT = 120_000;
const PASSWORD = "S3cure-Passw0rd!";
const NEW_PASSWORD = "Brand-New-Passw0rd!";

let db: typeof Db;
let schema: typeof Schema;
let eq: (typeof import("@workspace/db"))["eq"];
let app: Pick<Hono, "request">;

const post = (path: string, json: unknown, cookie?: string) =>
  app.request(`/api/auth${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3200",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(json),
  });

const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0])
    .join("; ");

const userOf = async (email: string) => {
  const [row] = await db
    .select()
    .from(schema.user)
    .where(eq(schema.user.email, email));
  return row;
};

const register = async (email: string) => {
  await post("/sign-up/email", {
    email,
    password: PASSWORD,
    name: "Old Suite",
  });
  await db
    .update(schema.user)
    .set({ emailVerified: true })
    .where(eq(schema.user.email, email));
};

const signInStatus = async (email: string, password = PASSWORD) =>
  (await post("/sign-in/email", { email, password })).status;

const signIn = async (email: string) => {
  const response = await post("/sign-in/email", { email, password: PASSWORD });
  expect(response.status).toBe(200);
  return cookieOf(response);
};

const isSignedIn = async (cookie: string) => {
  const response = await app.request(
    "/api/auth/get-session?disableCookieCache=true",
    { headers: { cookie } },
  );
  return (
    ((await response.json()) as { session?: unknown } | null)?.session != null
  );
};

/** Asks for a reset link and returns its token (the email is captured). */
const resetToken = async (email: string) => {
  sendEmail.mockClear();
  await post("/request-password-reset", {
    email,
    redirectTo: "/auth/password/update",
  });
  const link = sendEmail.mock.calls.at(-1)?.[0].variables?.url ?? "";
  return /reset-password\/([^?]+)/.exec(link)?.[1];
};

beforeAll(async () => {
  const { url } = await createTestDatabase("oldauth");

  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret",
    BETTER_AUTH_URL: "http://localhost:3200",
  });

  ({ eq } = await import("@workspace/db"));
  schema = await import("@workspace/db/schema");
  ({ db } = await import("@workspace/db/server"));
  ({ appRouter: app } = await import("../index"));
}, TIMEOUT);

afterAll(async () => {
  await db?.$client.end();
});

describe("sign-out", () => {
  it(
    "revokes the session on the server, not just in the browser",
    async () => {
      await register("signout@old.local");
      const cookie = await signIn("signout@old.local");
      expect(await isSignedIn(cookie)).toBe(true);

      expect((await post("/sign-out", {}, cookie)).status).toBe(200);
      expect(await isSignedIn(cookie)).toBe(false);
      const user = await userOf("signout@old.local");
      expect(
        await db.$count(
          schema.session,
          eq(schema.session.userId, user?.id ?? ""),
        ),
      ).toBe(0);
    },
    TIMEOUT,
  );
});

describe("sign-up", () => {
  it(
    "refuses role, verification and admin flags sent by the client",
    async () => {
      const email = "escalate@old.local";
      const response = await post("/sign-up/email", {
        email,
        password: PASSWORD,
        name: "Escalator",
        role: "ADMIN",
        emailVerified: true,
        banned: false,
        accountType: "BUSINESS",
        hostRevokedByAdmin: true,
      });

      /* Refused as a whole: no account is created with (or without) the flags. */
      expect(response.status).toBe(400);
      expect(await userOf(email)).toBeUndefined();
      expect(await db.$count(schema.user, eq(schema.user.role, "ADMIN"))).toBe(
        0,
      );
    },
    TIMEOUT,
  );
});

describe("password reset", () => {
  it(
    "retires the old password, accepts the new one and uses each link once",
    async () => {
      const email = "reset-rules@old.local";
      await register(email);
      const token = await resetToken(email);
      expect(token).toBeTruthy();

      const reset = await post("/reset-password", {
        token,
        newPassword: NEW_PASSWORD,
      });
      expect(reset.status).toBe(200);
      expect(await signInStatus(email)).toBe(401);
      expect(await signInStatus(email, NEW_PASSWORD)).toBe(200);

      const replay = await post("/reset-password", {
        token,
        newPassword: "Third-Passw0rd-Try!",
      });
      expect(replay.status).not.toBe(200);
      expect(await signInStatus(email, NEW_PASSWORD)).toBe(200);
    },
    TIMEOUT,
  );

  it(
    "does not let a suspended account back in, even after a reset",
    async () => {
      const email = "suspended@old.local";
      await register(email);
      await db
        .update(schema.user)
        .set({ banned: true, banReason: "spam" })
        .where(eq(schema.user.email, email));
      expect(await signInStatus(email)).not.toBe(200);

      const token = await resetToken(email);
      expect(token).toBeTruthy();
      expect(
        (await post("/reset-password", { token, newPassword: NEW_PASSWORD }))
          .status,
      ).toBe(200);
      expect(await signInStatus(email)).not.toBe(200);
      expect(await signInStatus(email, NEW_PASSWORD)).not.toBe(200);
    },
    TIMEOUT,
  );
});

describe("email verification", () => {
  it(
    "rejects a forged or malformed verification token",
    async () => {
      const email = "forged-verify@old.local";
      await post("/sign-up/email", {
        email,
        password: PASSWORD,
        name: "Forger",
      });

      for (const token of ["not-a-token", "eyJhbGciOiJIUzI1NiJ9.e30.forged"]) {
        const response = await app.request(
          `/api/auth/verify-email?token=${encodeURIComponent(token)}`,
        );
        expect(response.status).not.toBe(200);
        expect(cookieOf(response)).not.toMatch(/session_token=[^;\s]+/);
      }
      expect((await userOf(email))?.emailVerified).toBe(false);
    },
    TIMEOUT,
  );
});
