import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type { RateLimitRule } from "../lib/rate-limit";
import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";
/**
 * Security pass — rate limits + request limits, against a REAL Postgres
 * database and the REAL `appRouter` wiring (CSRF, body cap, limiter, routes).
 *
 * Pins audit #68: an attacker burning one account's (or one IP's) allowance
 * never locks out anyone else, a spoofed X-Forwarded-For buys nothing, and the
 * counters live in Postgres (they survive a restart / a second instance).
 */
import type { Hono } from "hono";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
const PASSWORD = "S3cure-Passw0rd!";

let db: typeof Db;
let schema: typeof Schema;
let eq: (typeof import("@workspace/db"))["eq"];
let auth: (typeof import("@workspace/auth/server"))["auth"];
let app: Pick<Hono, "request">;
let limiter: typeof import("../lib/rate-limit");
let RateLimits: (typeof import("../rate-limits"))["RateLimits"];
let limits: typeof import("../rate-limits");

let ipCounter = 0;
/** A fresh client IP per call. */
const nextIp = () => {
  ipCounter += 1;
  return `10.${Math.floor(ipCounter / 250)}.${ipCounter % 250}.1`;
};

const post = (
  path: string,
  json: unknown,
  { ip, headers = {} }: { ip?: string; headers?: Record<string, string> } = {},
) =>
  app.request(`/api${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(ip ? { "x-real-ip": ip } : {}),
      ...headers,
    },
    body: JSON.stringify(json),
  });

const signInAs = (email: string, password: string, ip: string) =>
  post("/auth/sign-in/email", { email, password }, { ip });

const register = async (email: string) => {
  await auth.api.signUpEmail({
    body: { email, password: PASSWORD, name: "Rate Limit" },
  });
  await db
    .update(schema.user)
    .set({ emailVerified: true })
    .where(eq(schema.user.email, email));
};

beforeAll(async () => {
  const { url } = await createTestDatabase("ratelimit");

  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret",
    BETTER_AUTH_URL: "http://localhost:3200",
    /* The platform header (Vercel); X-Forwarded-For stays untrusted. */
    TRUST_PROXY: "vercel",
  });

  ({ eq } = await import("@workspace/db"));
  schema = await import("@workspace/db/schema");
  ({ db } = await import("@workspace/db/server"));
  ({ auth } = await import("@workspace/auth/server"));
  limiter = await import("../lib/rate-limit");
  limits = await import("../rate-limits");
  ({ RateLimits } = limits);
  ({ appRouter: app } = await import("../index"));
}, TIMEOUT);

afterAll(async () => {
  await db?.$client.end();
});

describe("sign-in limits (#68)", () => {
  it(
    "locks the attacked ACCOUNT only: other accounts on the same IP still sign in",
    async () => {
      const ip = nextIp();
      await register("victim@rl.local");
      await register("bystander@rl.local");

      for (
        let attempt = 0;
        attempt < RateLimits.signInAccount.limit;
        attempt += 1
      ) {
        const bad = await signInAs(
          "victim@rl.local",
          "wrong-password",
          nextIp(),
        );
        expect(bad.status).toBe(401);
      }

      /* The victim's account is now cooling down, from any IP… */
      const locked = await signInAs("victim@rl.local", PASSWORD, nextIp());
      expect(locked.status).toBe(429);
      expect(Number(locked.headers.get("retry-after"))).toBeGreaterThan(0);

      /* …but nobody else is affected, not even on the attacker's IP. */
      expect((await signInAs("bystander@rl.local", PASSWORD, ip)).status).toBe(
        200,
      );
    },
    TIMEOUT,
  );

  it(
    "locks the attacking IP only: another IP signs in fine",
    async () => {
      const attacker = nextIp();
      await register("legit@rl.local");

      let status = 0;
      for (
        let attempt = 0;
        attempt <= RateLimits.signInIp.limit;
        attempt += 1
      ) {
        status = (
          await signInAs(`nobody${attempt}@rl.local`, "x-wrong-pass", attacker)
        ).status;
      }
      expect(status).toBe(429);

      expect(
        (await signInAs("legit@rl.local", PASSWORD, attacker)).status,
      ).toBe(429);
      expect(
        (await signInAs("legit@rl.local", PASSWORD, nextIp())).status,
      ).toBe(200);
    },
    TIMEOUT,
  );

  it(
    "ignores a spoofed X-Forwarded-For: rotating it does not escape the IP bucket",
    async () => {
      const attacker = nextIp();
      let status = 0;
      for (
        let attempt = 0;
        attempt <= RateLimits.signInIp.limit;
        attempt += 1
      ) {
        const response = await post(
          "/auth/sign-in/email",
          { email: `spoof${attempt}@rl.local`, password: "x-wrong-pass" },
          {
            ip: attacker,
            headers: { "x-forwarded-for": `203.0.113.${attempt}` },
          },
        );
        status = response.status;
      }
      expect(status).toBe(429);
    },
    TIMEOUT,
  );

  it(
    "answers 429 with Retry-After and a translated message",
    async () => {
      const attacker = nextIp();
      let response: Response | undefined;
      for (
        let attempt = 0;
        attempt <= RateLimits.signInIp.limit;
        attempt += 1
      ) {
        response = await post(
          "/auth/sign-in/email",
          { email: `ar${attempt}@rl.local`, password: "x-wrong-pass" },
          { ip: attacker, headers: { "accept-language": "ar" } },
        );
      }

      expect(response?.status).toBe(429);
      expect(response?.headers.get("retry-after")).toMatch(/^\d+$/);
      const body = (await response?.json()) as {
        code: string;
        message: string;
      };
      expect(body.code).toBe("shell:error.rateLimited");
      expect(body.message).toMatch(/[؀-ۿ]/);
    },
    TIMEOUT,
  );
});

describe("sign-in account bucket counts failures only, race-free", () => {
  it(
    "never lets a parallel burst past the per-account limit",
    async () => {
      await register("burst@rl.local");
      const results = await Promise.all(
        Array.from({ length: 25 }, async () =>
          signInAs("burst@rl.local", "wrong-password", nextIp()),
        ),
      );
      const guesses = results.filter((response) => response.status === 401);

      expect(guesses.length).toBeLessThanOrEqual(
        RateLimits.signInAccount.limit,
      );
      expect(results.some((response) => response.status === 429)).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "does not count successful sign-ins",
    async () => {
      await register("regular@rl.local");
      for (let i = 0; i <= RateLimits.signInAccount.limit + 2; i += 1) {
        expect(
          (await signInAs("regular@rl.local", PASSWORD, nextIp())).status,
        ).toBe(200);
      }
    },
    TIMEOUT,
  );
});

describe("email-sending auth endpoints", () => {
  it(
    "caps reset requests per email, with the same answer for known and unknown emails",
    async () => {
      await register("reset@rl.local");
      const ask = (email: string) =>
        post(
          "/auth/request-password-reset",
          { email, redirectTo: "/auth/password/update" },
          { ip: nextIp() },
        );

      for (
        let attempt = 0;
        attempt < RateLimits.emailAccount.limit;
        attempt += 1
      ) {
        expect((await ask("reset@rl.local")).status).toBe(200);
        expect((await ask("ghost@rl.local")).status).toBe(200);
      }

      expect((await ask("reset@rl.local")).status).toBe(429);
      expect((await ask("ghost@rl.local")).status).toBe(429);
      /* A different account is untouched. */
      expect((await ask("other@rl.local")).status).toBe(200);
    },
    TIMEOUT,
  );
});

describe("the Postgres limiter", () => {
  const rule: RateLimitRule = {
    name: "test:window",
    limit: 3,
    windowMs: 60_000,
  };

  it(
    "counts atomically under a burst and resets after the window",
    async () => {
      const now = Date.now();
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          limiter.consumeRateLimit(rule, "burst", now),
        ),
      );

      expect(results.filter((result) => result.allowed)).toHaveLength(3);
      expect(
        (await limiter.consumeRateLimit(rule, "burst", now + 61_000)).allowed,
      ).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "survives a restart / a second instance (state lives in Postgres)",
    async () => {
      const now = Date.now();
      for (let i = 0; i < rule.limit; i += 1) {
        await limiter.consumeRateLimit(rule, "restart", now);
      }

      vi.resetModules();
      const fresh = await import("../lib/rate-limit");
      expect(fresh).not.toBe(limiter);
      expect((await fresh.consumeRateLimit(rule, "restart", now)).allowed).toBe(
        false,
      );
      await (await import("@workspace/db/server")).db.$client.end();
    },
    TIMEOUT,
  );

  it(
    "stores hashed subjects only, and the jobs sweep removes idle windows",
    async () => {
      const now = Date.now();
      await limiter.consumeRateLimit(
        rule,
        "203.0.113.50",
        now - 3 * 24 * 60 * 60 * 1000,
      );

      const rows = await db
        .select({ key: schema.rateLimit.key })
        .from(schema.rateLimit);
      expect(rows.some((row) => row.key.includes("203.0.113.50"))).toBe(false);

      const { removed } = await limiter.purgeRateLimits(now);
      expect(removed).toBeGreaterThanOrEqual(1);
      const key = limiter.rateLimitKey(rule, "203.0.113.50");
      const left = await db
        .select()
        .from(schema.rateLimit)
        .where(eq(schema.rateLimit.key, key));
      expect(left).toHaveLength(0);
    },
    TIMEOUT,
  );
});

describe("identity and IP buckets (review P2)", () => {
  it(
    "ignores forged session cookies: they all land in the caller's IP bucket",
    async () => {
      const ip = nextIp();
      let last = 0;
      for (let i = 0; i <= RateLimits.write.limit; i += 1) {
        const response = await app.request("/api/reports", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-real-ip": ip,
            /* Suffix trick + an unsigned value: never a verified identity. */
            cookie: `evil-vybe.session_token=x${i}; vybe.session_token=forged${i}.bad`,
          },
          body: "{}",
        });
        last = response.status;
      }

      /* Unverified cookies never become a session bucket… */
      for (const forged of ["forged0", "forged0.bad", "x0"]) {
        const rows = await db
          .select()
          .from(schema.rateLimit)
          .where(
            eq(
              schema.rateLimit.key,
              limiter.rateLimitKey(RateLimits.write, forged),
            ),
          );
        expect(rows).toHaveLength(0);
      }
      /* …every request counted in the caller's (independent) IP bucket instead. */
      const ipRows = await db
        .select({ count: schema.rateLimit.count })
        .from(schema.rateLimit)
        .where(
          eq(
            schema.rateLimit.key,
            limiter.rateLimitKey(RateLimits.writeIp, ip),
          ),
        );
      expect(ipRows[0]?.count).toBe(RateLimits.write.limit + 1);
      expect(last).toBe(401);
    },
    TIMEOUT,
  );

  it("uses one bounded shared bucket when no trusted IP is available", () => {
    const shared = limits.ipCheck(RateLimits.signInIp, null);
    expect(shared.subject).toBe(limits.SHARED_IP_SUBJECT);
    expect(shared.rule.limit).toBe(
      RateLimits.signInIp.limit * limits.SHARED_IP_FACTOR,
    );
    expect(shared.rule.name).not.toBe(RateLimits.signInIp.name);
    expect(limits.ipCheck(RateLimits.signInIp, "203.0.113.4")).toEqual({
      rule: RateLimits.signInIp,
      subject: "203.0.113.4",
    });
  });

  it(
    "puts requests without the trusted header in that shared bucket (not unlimited)",
    async () => {
      const before = await db
        .select({ count: schema.rateLimit.count })
        .from(schema.rateLimit)
        .where(
          eq(
            schema.rateLimit.key,
            limiter.rateLimitKey(
              limits.ipCheck(RateLimits.readIp, null).rule,
              limits.SHARED_IP_SUBJECT,
            ),
          ),
        );
      await app.request("/api/experiences");
      const after = await db
        .select({ count: schema.rateLimit.count })
        .from(schema.rateLimit)
        .where(
          eq(
            schema.rateLimit.key,
            limiter.rateLimitKey(
              limits.ipCheck(RateLimits.readIp, null).rule,
              limits.SHARED_IP_SUBJECT,
            ),
          ),
        );
      expect(after[0]?.count ?? 0).toBe((before[0]?.count ?? 0) + 1);
    },
    TIMEOUT,
  );
});

describe("request body limits", () => {
  it(
    "rejects an oversized JSON body with 413 (not 500)",
    async () => {
      const response = await post(
        "/auth/sign-in/email",
        { email: "big@rl.local", password: "x".repeat(1024 * 1024 + 10) },
        { ip: nextIp() },
      );

      expect(response.status).toBe(413);
      expect(((await response.json()) as { code: string }).code).toBe(
        "shell:error.payloadTooLarge",
      );
    },
    TIMEOUT,
  );

  it(
    "rejects malformed JSON with 400 (not 500)",
    async () => {
      await register("malformed@rl.local");
      const signedIn = await auth.api.signInEmail({
        body: { email: "malformed@rl.local", password: PASSWORD },
        asResponse: true,
      });
      const cookie = signedIn.headers
        .getSetCookie()
        .map((entry) => entry.split(";")[0])
        .join("; ");

      const response = await app.request("/api/reports", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": nextIp(),
          cookie,
        },
        body: "{not json",
      });

      expect(response.status).toBe(400);
    },
    TIMEOUT,
  );

  it(
    "rejects a cross-origin form post (CSRF origin check, #69)",
    async () => {
      const response = await app.request("/api/profile/me", {
        method: "PATCH",
        headers: {
          "content-type": "text/plain",
          origin: "https://evil.example",
          "x-real-ip": nextIp(),
        },
        body: "{}",
      });

      expect(response.status).toBe(403);
    },
    TIMEOUT,
  );
});
