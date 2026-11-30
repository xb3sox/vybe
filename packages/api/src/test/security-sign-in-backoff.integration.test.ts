/**
 * Sign-in backoff ON TOP of the fixed windows, against a REAL Postgres database
 * and the REAL `appRouter` wiring: repeated failures for one email FROM ONE
 * SOURCE grow a lock window (15 min, 30 min, 1 h, … 24 h) for that source only,
 * the owner on another IP still signs in, one trial is admitted when a lock
 * runs out (parallel requests stay locked), known and unknown emails get the
 * very same answers, and a successful sign-in resets it. Never weaken these.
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
/** A fresh client IP (each test's attacker, or the owner elsewhere). */
const nextIp = () => {
  ipCounter += 1;
  return `10.20.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
};

const signInAs = (email: string, password: string, ip: string) =>
  app.request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": ip },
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

/** Moves the email's fixed window and this source's backoff into the past. */
const travel = async (email: string, ip: string, ms: number) => {
  await db
    .update(schema.rateLimit)
    .set({ lastRequest: orm.sql`${schema.rateLimit.lastRequest} - ${ms}` })
    .where(
      orm.inArray(schema.rateLimit.key, [
        limiter.rateLimitKey(RateLimits.signInAccount, email),
        backoff.signInBackoffKey(email, ip),
      ]),
    );
};

const failTimes = async (email: string, ip: string, times: number) => {
  for (let i = 0; i < times; i += 1) {
    expect((await signInAs(email, "wrong-password", ip)).status).toBe(401);
  }
};

/** Locks (email, attacker) at the second step: 10 failures, the window resets, one more. */
const escalate = async (email: string, attacker: string) => {
  await failTimes(email, attacker, backoff.SIGN_IN_BACKOFF.freeFailures);
  await travel(email, attacker, 16 * MINUTE);
  expect((await signInAs(email, "wrong-password", attacker)).status).toBe(401);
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
    "grows the lock for the attacking source, with the same 429 for known and unknown emails",
    async () => {
      const known = "known@backoff.local";
      const unknown = "nobody@backoff.local";
      await register(known);

      const answers: { status: number; retryAfter: number; code: string }[] =
        [];
      for (const email of [known, unknown]) {
        const attacker = nextIp();
        await escalate(email, attacker);

        /* Now twice as long for this source (the fixed window alone would allow 9 more). */
        const second = await signInAs(email, PASSWORD, attacker);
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
    "never locks the owner out from another network (review P1)",
    async () => {
      const email = "owner@backoff.local";
      await register(email);
      const attacker = nextIp();
      await escalate(email, attacker);
      expect((await signInAs(email, PASSWORD, attacker)).status).toBe(429);

      /* The real owner, elsewhere, with the right password. */
      expect((await signInAs(email, PASSWORD, nextIp())).status).toBe(200);
    },
    TIMEOUT,
  );

  it(
    "admits exactly ONE trial when an escalated lock runs out, even under a parallel burst (review P2)",
    async () => {
      const email = "burst@backoff.local";
      await register(email);
      const attacker = nextIp();
      await escalate(email, attacker);

      /* The 30-minute lock (and the fixed window) have passed. */
      await travel(email, attacker, 31 * MINUTE);
      const results = await Promise.all(
        Array.from({ length: 6 }, async () =>
          signInAs(email, "wrong-password", attacker),
        ),
      );
      const statuses = results.map((response) => response.status);
      expect(statuses.filter((status) => status === 401)).toHaveLength(1);
      expect(statuses.filter((status) => status === 429)).toHaveLength(5);

      /* The failed trial doubled the lock again (1 h). */
      const after = await signInAs(email, PASSWORD, attacker);
      expect(after.status).toBe(429);
      expect(Number(after.headers.get("retry-after"))).toBeGreaterThan(59 * 60);
    },
    TIMEOUT,
  );

  it(
    "lets the right password in once the lock has passed, and resets the backoff",
    async () => {
      const email = "reset@backoff.local";
      const ip = nextIp();
      await register(email);
      await failTimes(email, ip, backoff.SIGN_IN_BACKOFF.freeFailures);
      expect((await signInAs(email, PASSWORD, ip)).status).toBe(429);

      await travel(email, ip, 16 * MINUTE);
      expect((await signInAs(email, PASSWORD, ip)).status).toBe(200);
      expect(await backoff.admitSignIn(email, ip)).toEqual({
        retryAfter: 0,
        trial: null,
      });

      /* Back to the plain rules: a fresh failure does not lock. */
      expect((await signInAs(email, "wrong-password", ip)).status).toBe(401);
      expect((await signInAs(email, PASSWORD, ip)).status).toBe(200);
    },
    TIMEOUT,
  );

  it(
    "forgets failures after two quiet days",
    async () => {
      const email = "quiet@backoff.local";
      const ip = nextIp();
      for (let i = 0; i < 20; i += 1) {
        await backoff.recordSignInFailure(
          email,
          ip,
          Date.now() - 49 * 60 * MINUTE,
        );
      }
      expect((await backoff.admitSignIn(email, ip)).retryAfter).toBe(0);
      await backoff.recordSignInFailure(email, ip);
      const [row] = await db
        .select({ count: schema.rateLimit.count })
        .from(schema.rateLimit)
        .where(
          orm.eq(schema.rateLimit.key, backoff.signInBackoffKey(email, ip)),
        );
      expect(row?.count).toBe(1);
    },
    TIMEOUT,
  );
});
