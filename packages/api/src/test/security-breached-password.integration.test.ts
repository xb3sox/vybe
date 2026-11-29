/**
 * Security pass — breached-password check (Better Auth haveIBeenPwned plugin),
 * switched ON with `PASSWORD_BREACH_CHECK=1`. The Pwned Passwords API is
 * stubbed: no network in tests, and only the 5-char SHA-1 prefix is ever sent.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type { db as Db } from "@workspace/db/server";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 120_000;
const BREACHED = "Password123!";
const SAFE = "Unbreached-Long-Passphrase-42";

const sha1 = (value: string) =>
  createHash("sha1").update(value).digest("hex").toUpperCase();

const requested: string[] = [];

let db: typeof Db;
let auth: (typeof import("@workspace/auth/server"))["auth"];

beforeAll(async () => {
  const { url } = await createTestDatabase("breach");

  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret",
    BETTER_AUTH_URL: "http://localhost:3200",
    PASSWORD_BREACH_CHECK: "1",
  });

  const realFetch = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const target = String(input instanceof Request ? input.url : input);
      if (!target.startsWith("https://api.pwnedpasswords.com/range/")) {
        return realFetch(input, init);
      }

      requested.push(target);
      const suffix = sha1(BREACHED).slice(5);
      return Promise.resolve(
        new Response(
          `${suffix}:52341\r\n0000000000000000000000000000000000A:0`,
          {
            status: 200,
            headers: { "content-type": "text/plain" },
          },
        ),
      );
    },
  );

  ({ db } = await import("@workspace/db/server"));
  ({ auth } = await import("@workspace/auth/server"));
}, TIMEOUT);

afterAll(async () => {
  vi.unstubAllGlobals();
  await db?.$client.end();
});

describe("breached passwords", () => {
  it(
    "rejects a password found in a breach, with the translated code",
    async () => {
      const response = await auth.api.signUpEmail({
        body: { email: "pwned@breach.local", password: BREACHED, name: "X" },
        asResponse: true,
      });

      expect(response.status).toBe(400);
      expect(((await response.json()) as { code: string }).code).toBe(
        "PASSWORD_COMPROMISED",
      );
    },
    TIMEOUT,
  );

  it(
    "accepts a password that is not in the corpus",
    async () => {
      const response = await auth.api.signUpEmail({
        body: { email: "safe@breach.local", password: SAFE, name: "X" },
        asResponse: true,
      });

      expect(response.status).toBe(200);
    },
    TIMEOUT,
  );

  it("only ever sends the first 5 characters of the SHA-1 (k-anonymity)", () => {
    expect(requested.length).toBeGreaterThan(0);
    for (const target of requested) {
      expect(target).toMatch(/\/range\/[0-9A-F]{5}$/);
      expect(target).not.toContain(sha1(BREACHED));
      expect(target).not.toContain(sha1(SAFE));
    }
  });
});
