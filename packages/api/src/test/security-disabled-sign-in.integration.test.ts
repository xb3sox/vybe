/**
 * Security pass — the kit sign-in methods Vybe switched off (magic link, email
 * OTP, anonymous) are refused by the `DISABLED_PATH_PREFIXES` before-hook, against
 * a REAL Postgres database and the real `appRouter`. The plugins stay installed,
 * so removing a prefix makes the endpoint live again — and this file fail (#127).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";
import type { Hono } from "hono";

const sendEmail = vi.hoisted(() =>
  vi.fn<(input: unknown) => Promise<void>>(() => Promise.resolve()),
);
vi.mock("@workspace/email/server", () => ({ sendEmail }));

const TIMEOUT = 120_000;
const PASSWORD = "S3cure-Passw0rd!";
const EMAIL = "disabled@signin.local";
/** What the before-hook throws (`APIError("NOT_FOUND")`). */
const REFUSED = 404;

let db: typeof Db;
let schema: typeof Schema;
let eq: (typeof import("@workspace/db"))["eq"];
let app: Pick<Hono, "request">;

const request = (method: "GET" | "POST", path: string, json?: unknown) =>
  app.request(`/api/auth${path}`, {
    method,
    headers: {
      origin: "http://localhost:3200",
      ...(json ? { "content-type": "application/json" } : {}),
    },
    body: json ? JSON.stringify(json) : undefined,
  });

const DISABLED_CALLS = [
  {
    name: "POST /sign-in/magic-link",
    call: () => request("POST", "/sign-in/magic-link", { email: EMAIL }),
  },
  {
    name: "GET /magic-link/verify",
    call: () => request("GET", "/magic-link/verify?token=any-token"),
  },
  {
    name: "POST /email-otp/send-verification-otp",
    call: () =>
      request("POST", "/email-otp/send-verification-otp", {
        email: EMAIL,
        type: "sign-in",
      }),
  },
  {
    name: "POST /sign-in/email-otp",
    call: () =>
      request("POST", "/sign-in/email-otp", { email: EMAIL, otp: "123456" }),
  },
  {
    name: "POST /sign-in/anonymous",
    call: () => request("POST", "/sign-in/anonymous"),
  },
] as const;

beforeAll(async () => {
  const { url } = await createTestDatabase("disabledsignin");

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

  /* A real, verified account: a live method would sign it in or mail it. */
  const signUp = await request("POST", "/sign-up/email", {
    email: EMAIL,
    password: PASSWORD,
    name: "Disabled Sign-in",
  });
  if (signUp.status !== 200) {
    throw new Error(`sign-up failed: ${signUp.status}`);
  }
  await db
    .update(schema.user)
    .set({ emailVerified: true })
    .where(eq(schema.user.email, EMAIL));
}, TIMEOUT);

afterAll(async () => {
  await db?.$client.end();
});

describe("disabled sign-in methods", () => {
  it.each(DISABLED_CALLS)(
    "$name is refused, sets no session and queues no email",
    async ({ call }) => {
      sendEmail.mockClear();
      const usersBefore = (await db.select().from(schema.user)).length;
      const sessionsBefore = (await db.select().from(schema.session)).length;
      const tokensBefore = (await db.select().from(schema.verification)).length;

      const response = await call();

      expect(response.status).toBe(REFUSED);
      expect(
        response.headers
          .getSetCookie()
          .some((entry) => entry.includes("session_token=")),
      ).toBe(false);
      expect(sendEmail).not.toHaveBeenCalled();
      expect((await db.select().from(schema.user)).length).toBe(usersBefore);
      expect((await db.select().from(schema.session)).length).toBe(
        sessionsBefore,
      );
      expect((await db.select().from(schema.verification)).length).toBe(
        tokensBefore,
      );
    },
    TIMEOUT,
  );
});
