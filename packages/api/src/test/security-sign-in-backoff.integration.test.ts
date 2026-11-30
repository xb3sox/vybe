/**
 * Sign-in backoff ON TOP of the fixed windows, against a REAL Postgres database
 * and the REAL `appRouter` wiring: repeated failures for one email grow a lock
 * window (15 min, 30 min, 1 h, … 24 h), known and unknown emails get the very
 * same answers, and a successful sign-in resets it. Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";
import type { Hono } from "hono";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
const PASSWORD = "S3cure-Passw0rd!";
const MINUTE = 60_000;

let db: typeof Db;
let schema: typeof Schema;
let orm: typeof import("@workspace/db");
let auth: (typeof import("@workspace/auth/server"))["auth"];
let app: Pick<Hono, "request">;
let limiter: typeof import("../lib/rate-limit");
let backoff: typeof import("../lib/sign-in-backoff");
let RateLimits: (typeof import("../rate-limits"))["RateLimits"];

let ipCounter = 0;
/** A fresh client IP per call, so only the per-email rules are in play. */
const nextIp = () => {
  ipCounter += 1;
  return `10.20.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
};

const signInAs = (email: string, password: string) =>
  app.request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": nextIp() },
    body: JSON.stringify({ email, password }),
  });

const register = async (email: string) => {
  await auth.api.signUpEmail({
    body: { email, password: PASSWORD, name: "Backoff" },
  });
  await db
    .update(schema.user)
    .set({ emailVerified: true })
    .where(orm.eq(schema.user.email, email));
};

/** Moves the email's sign-in windows (fixed bucket + backoff) into the past. */
const travel = async (email: string, ms: number) => {
  await db
    .update(schema.rateLimit)
    .set({ lastRequest: orm.sql`${schema.rateLimit.lastRequest} - ${ms}` })
    .where(
      orm.inArray(schema.rateLimit.key, [
        limiter.rateLimitKey(RateLimits.signInAccount, email),
        backoff.signInBackoffKey(email),
      ]),
    );
};

const failTimes = async (email: string, times: number) => {
  for (let i = 0; i < times; i += 1) {
    expect((await signInAs(email, "wrong-password")).status).toBe(401);
  }
};

beforeAll(async () => {
  const { url } = await createTestDatabase("backoff");

  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret",
    BETTER_AUTH_URL: "http://localhost:3200",
    TRUST_PROXY: "vercel",
  });

  orm = await import("@workspace/db");
  schema = await import("@workspace/db/schema");
  ({ db } = await import("@workspace/db/server"));
  ({ auth } = await import("@workspace/auth/server"));
  limiter = await import("../lib/rate-limit");
  backoff = await import("../lib/sign-in-backoff");
  ({ RateLimits } = await import("../rate-limits"));
  ({ appRouter: app } = await import("../index"));
}, TIMEOUT);

afterAll(async () => {
  await db?.$client.end();
});

describe("sign-in backoff", () => {
  it("doubles the lock window per failure after the first lock, capped at a day", () => {
    const { signInLockMs, SIGN_IN_BACKOFF } = backoff;
    const free = SIGN_IN_BACKOFF.freeFailures;
    expect(free).toBe(RateLimits.signInAccount.limit);
    expect(signInLockMs(free - 1)).toBe(0);
    expect(signInLockMs(free)).toBe(15 * MINUTE);
    expect(signInLockMs(free + 1)).toBe(30 * MINUTE);
    expect(signInLockMs(free + 2)).toBe(60 * MINUTE);
    expect(signInLockMs(free + 50)).toBe(24 * 60 * MINUTE);
  });

  it(
    "grows the lock after the fixed window, with the same 429 for known and unknown emails",
    async () => {
      const known = "known@backoff.local";
      const unknown = "nobody@backoff.local";
      await register(known);

      const answers: { status: number; retryAfter: number; code: string }[] =
        [];
      for (const email of [known, unknown]) {
        await failTimes(email, backoff.SIGN_IN_BACKOFF.freeFailures);
        /* Locked (fixed window and first backoff lock agree: 15 min). */
        const first = await signInAs(email, PASSWORD);
        expect(first.status).toBe(429);
        expect(Number(first.headers.get("retry-after"))).toBeGreaterThan(
          14 * 60,
        );

        /* 16 minutes later the fixed window has reset — one more guess… */
        await travel(email, 16 * MINUTE);
        expect((await signInAs(email, "wrong-password")).status).toBe(401);

        /* …and now the lock is twice as long (the fixed window alone would allow 9 more). */
        const second = await signInAs(email, PASSWORD);
        answers.push({
          status: second.status,
          retryAfter: Number(second.headers.get("retry-after")),
          code: ((await second.json()) as { code: string }).code,
        });
      }

      for (const answer of answers) {
        expect(answer.status).toBe(429);
        expect(answer.code).toBe("shell:error.rateLimited");
        expect(answer.retryAfter).toBeGreaterThan(29 * 60);
        expect(answer.retryAfter).toBeLessThanOrEqual(30 * 60);
      }
      /* Nothing tells a known email from an unknown one (Retry-After may differ by the clock second). */
      expect(answers[0]?.status).toBe(answers[1]?.status);
      expect(answers[0]?.code).toBe(answers[1]?.code);
      expect(
        Math.abs((answers[0]?.retryAfter ?? 0) - (answers[1]?.retryAfter ?? 0)),
      ).toBeLessThanOrEqual(5);
    },
    TIMEOUT,
  );

  it(
    "lets the right password in once the lock has passed, and resets the backoff",
    async () => {
      const email = "reset@backoff.local";
      await register(email);
      await failTimes(email, backoff.SIGN_IN_BACKOFF.freeFailures);
      expect((await signInAs(email, PASSWORD)).status).toBe(429);

      await travel(email, 16 * MINUTE);
      expect((await signInAs(email, PASSWORD)).status).toBe(200);
      expect(await backoff.signInLockSeconds(email)).toBe(0);

      /* Back to the plain rules: a fresh failure does not lock. */
      expect((await signInAs(email, "wrong-password")).status).toBe(401);
      expect((await signInAs(email, PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  it(
    "forgets failures after two quiet days",
    async () => {
      const email = "quiet@backoff.local";
      for (let i = 0; i < 20; i += 1) {
        await backoff.recordSignInFailure(email, Date.now() - 49 * 60 * MINUTE);
      }
      expect(await backoff.signInLockSeconds(email)).toBe(0);
      await backoff.recordSignInFailure(email);
      const [row] = await db
        .select({ count: schema.rateLimit.count })
        .from(schema.rateLimit)
        .where(orm.eq(schema.rateLimit.key, backoff.signInBackoffKey(email)));
      expect(row?.count).toBe(1);
    },
    TIMEOUT,
  );
});
