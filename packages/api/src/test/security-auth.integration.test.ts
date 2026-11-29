import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";
/**
 * Security pass — session and auth checks against a REAL Postgres database
 * and the real `appRouter`: cookie flags, session rotation on password change
 * and reset, enumeration-safe answers, password policy, open-redirect-safe
 * callback URLs.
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

const register = async (email: string) => {
  const response = await post("/sign-up/email", {
    email,
    password: PASSWORD,
    name: "Auth Test",
  });
  await db
    .update(schema.user)
    .set({ emailVerified: true })
    .where(eq(schema.user.email, email));
  return response;
};

const signIn = async (email: string, password = PASSWORD) => {
  const response = await post("/sign-in/email", { email, password });
  expect(response.status).toBe(200);
  return cookieOf(response);
};

const isSignedIn = async (cookie: string) => {
  /* Fresh DB read, as every Vybe guard does (the 5-minute cookie cache is display-only). */
  const response = await app.request(
    "/api/auth/get-session?disableCookieCache=true",
    {
      headers: { cookie },
    },
  );
  return (
    ((await response.json()) as { session?: unknown } | null)?.session != null
  );
};

beforeAll(async () => {
  const { url } = await createTestDatabase("secauth");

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

describe("session cookie", () => {
  it(
    "is HttpOnly and SameSite=Lax (Secure is added in production)",
    async () => {
      await register("cookie@auth.local");
      const response = await post("/sign-in/email", {
        email: "cookie@auth.local",
        password: PASSWORD,
      });
      const session = response.headers
        .getSetCookie()
        .find((entry) => entry.includes("session_token="));

      expect(session).toBeDefined();
      expect(session).toMatch(/HttpOnly/i);
      expect(session).toMatch(/SameSite=Lax/i);
    },
    TIMEOUT,
  );
});

describe("rate-limit identity", () => {
  it(
    "recognises a real Better Auth session cookie as a verified identity",
    async () => {
      await register("identity@auth.local");
      const cookie = await signIn("identity@auth.local");
      const { verifiedCookie } = await import("../lib/signed-cookie");

      const token = verifiedCookie(
        new Headers({ cookie }),
        "session_token",
        "test-only-secret-test-only-secret",
      );
      const rows = await db
        .select({ id: schema.session.id })
        .from(schema.session)
        .where(eq(schema.session.token, token ?? ""));
      expect(rows).toHaveLength(1);
    },
    TIMEOUT,
  );
});

describe("session rotation", () => {
  it(
    "signs out every OTHER session on a password change, even if the client says not to",
    async () => {
      await register("rotate@auth.local");
      const laptop = await signIn("rotate@auth.local");
      const phone = await signIn("rotate@auth.local");

      const changed = await post(
        "/change-password",
        {
          currentPassword: PASSWORD,
          newPassword: "An0ther-Passw0rd!",
          revokeOtherSessions: false,
        },
        laptop,
      );
      expect(changed.status).toBe(200);

      expect(await isSignedIn(phone)).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "signs out every session on a password reset",
    async () => {
      await register("reset@auth.local");
      const before = await signIn("reset@auth.local");

      sendEmail.mockClear();
      expect(
        (
          await post("/request-password-reset", {
            email: "reset@auth.local",
            redirectTo: "/auth/password/update",
          })
        ).status,
      ).toBe(200);
      const link = sendEmail.mock.calls.at(-1)?.[0].variables?.url ?? "";
      const token = /reset-password\/([^?]+)/.exec(link)?.[1];
      expect(token).toBeTruthy();

      const reset = await post("/reset-password", {
        token,
        newPassword: "Brand-New-Passw0rd!",
      });
      expect(reset.status).toBe(200);
      expect(await isSignedIn(before)).toBe(false);
    },
    TIMEOUT,
  );
});

describe("no account enumeration", () => {
  it(
    "answers a wrong password and an unknown email the same way",
    async () => {
      await register("known@auth.local");
      const wrong = await post("/sign-in/email", {
        email: "known@auth.local",
        password: "Wrong-Passw0rd!",
      });
      const unknown = await post("/sign-in/email", {
        email: "nobody@auth.local",
        password: "Wrong-Passw0rd!",
      });

      expect(wrong.status).toBe(unknown.status);
      const [a, b] = (await Promise.all([wrong.json(), unknown.json()])) as {
        code: string;
      }[];
      expect(a?.code).toBe(b?.code);
    },
    TIMEOUT,
  );

  it(
    "answers reset and verification-resend requests the same for known and unknown emails",
    async () => {
      await register("exists@auth.local");
      for (const path of [
        "/request-password-reset",
        "/send-verification-email",
      ]) {
        const known = await post(path, {
          email: "exists@auth.local",
          redirectTo: "/",
        });
        const unknown = await post(path, {
          email: "ghost@auth.local",
          redirectTo: "/",
        });

        expect(known.status).toBe(unknown.status);
        expect(await known.text()).toBe(await unknown.text());
      }
    },
    TIMEOUT,
  );

  it(
    "answers a sign-up for a taken email like a fresh one",
    async () => {
      await register("taken@auth.local");
      const fresh = await post("/sign-up/email", {
        email: "fresh@auth.local",
        password: PASSWORD,
        name: "X",
      });
      const taken = await post("/sign-up/email", {
        email: "taken@auth.local",
        password: PASSWORD,
        name: "X",
      });

      expect(taken.status).toBe(fresh.status);
    },
    TIMEOUT,
  );
});

describe("password policy and redirects", () => {
  it(
    "rejects passwords shorter than 8 characters",
    async () => {
      const response = await post("/sign-up/email", {
        email: "short@auth.local",
        password: "Ab1!x",
        name: "X",
      });
      expect(response.status).toBe(400);
    },
    TIMEOUT,
  );

  it(
    "refuses a foreign callback URL (open redirect)",
    async () => {
      await register("redirect@auth.local");
      const response = await post("/sign-in/email", {
        email: "redirect@auth.local",
        password: PASSWORD,
        callbackURL: "https://evil.example/steal",
      });

      expect(response.status).toBe(403);
    },
    TIMEOUT,
  );
});
