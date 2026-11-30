/**
 * Security pass — signing in from a browser that still holds a session cookie
 * whose session is gone (revoked by "sign out other devices", a password reset,
 * an admin, or a wiped database) must work on the FIRST try. Before the fix the
 * anonymous plugin's after-hook read that dead cookie, and Better Auth's
 * `deleteSessionCookie` replaced the brand-new session cookie with `Max-Age=0`.
 * Real Postgres, real appRouter, a cookie jar that applies Set-Cookie in order
 * like a browser.
 */
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";
import type { Hono } from "hono";

const sendEmail = vi.hoisted(() =>
  vi.fn<(input: { variables?: { url?: string } }) => Promise<void>>(() =>
    Promise.resolve(),
  ),
);
vi.mock("@workspace/email/server", () => ({ sendEmail }));

const TIMEOUT = 120_000;
const PASSWORD = "S3cure-Passw0rd!";
const ORIGIN = "http://localhost:3200";
const SESSION_TOKEN = "vybe.session_token";
const SESSION_DATA = "vybe.session_data";

let db: typeof Db;
let schema: typeof Schema;
let eq: (typeof import("@workspace/db"))["eq"];
let app: Pick<Hono, "request">;

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s), `offset` periods from now. */
const totp = (secret: string, offset = 0) => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = secret
    .replace(/=+$/, "")
    .toUpperCase()
    .split("")
    .map((char) => alphabet.indexOf(char).toString(2).padStart(5, "0"))
    .join("");
  const key = Buffer.from(
    bits.match(/.{8}/g)?.map((byte) => Number.parseInt(byte, 2)) ?? [],
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const at = (hmac[19] ?? 0) & 15;
  const code = (hmac.readUInt32BE(at) & 0x7f_ff_ff_ff) % 1_000_000;

  return String(code).padStart(6, "0");
};

/** A browser-like cookie jar: Set-Cookie entries are applied in order. */
const device = () => {
  const jar = new Map<string, string>();
  const cookie = () =>
    [...jar].map(([name, value]) => `${name}=${value}`).join("; ");

  const request = async (
    path: string,
    init: { method?: string; json?: unknown; readOnly?: boolean } = {},
  ) => {
    const response = await app.request(`/api${path}`, {
      method: init.method ?? (init.json ? "POST" : "GET"),
      headers: {
        origin: ORIGIN,
        ...(jar.size ? { cookie: cookie() } : {}),
        ...(init.json ? { "content-type": "application/json" } : {}),
      },
      body: init.json ? JSON.stringify(init.json) : undefined,
    });
    if (init.readOnly) return response;
    for (const entry of response.headers.getSetCookie()) {
      const [pair = ""] = entry.split(";");
      const name = pair.slice(0, pair.indexOf("="));
      const value = pair.slice(pair.indexOf("=") + 1);
      if (/max-age=0/i.test(entry) || value === "") jar.delete(name);
      else jar.set(name, value);
    }
    return response;
  };

  /**
   * The fresh DB read every Vybe guard does (no 5-minute cookie cache). Read-only
   * on the jar, like a server-rendered page: React Server Components cannot write
   * cookies, so the dead cookie stays in the browser until the next auth call.
   */
  const sessionUser = async ({ cached = false } = {}) => {
    const response = await request(
      cached
        ? "/auth/get-session"
        : "/auth/get-session?disableCookieCache=true",
      { readOnly: true },
    );
    const body = (await response.json()) as {
      user?: { email?: string };
    } | null;
    return body?.user?.email ?? null;
  };

  return { jar, request, sessionUser };
};

type Device = ReturnType<typeof device>;

const register = async (email: string) => {
  const response = await device().request("/auth/sign-up/email", {
    json: { email, password: PASSWORD, name: "Dead Cookie" },
  });
  expect(response.status).toBe(200);
};

const verifyEmail = (email: string) =>
  db
    .update(schema.user)
    .set({ emailVerified: true })
    .where(eq(schema.user.email, email));

const signIn = async (phone: Device, email: string, password = PASSWORD) => {
  const response = await phone.request("/auth/sign-in/email", {
    json: { email, password },
  });
  expect(response.status).toBe(200);
  return response;
};

/** A device whose session was revoked elsewhere and whose cookie cache has expired. */
const deadDevice = async (email: string) => {
  const stale = device();
  await signIn(stale, email);
  const other = device();
  await signIn(other, email);

  expect(
    (await other.request("/auth/revoke-other-sessions", { json: {} })).status,
  ).toBe(200);
  stale.jar.delete(SESSION_DATA);
  expect(stale.jar.has(SESSION_TOKEN)).toBe(true);
  expect(await stale.sessionUser()).toBeNull();

  return stale;
};

const expectNewSession = async (phone: Device, email: string) => {
  expect(phone.jar.get(SESSION_TOKEN)).toBeTruthy();
  expect(await phone.sessionUser()).toBe(email);
};

beforeAll(async () => {
  const { url } = await createTestDatabase("deadcookie");

  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret",
    BETTER_AUTH_URL: ORIGIN,
  });

  ({ eq } = await import("@workspace/db"));
  schema = await import("@workspace/db/schema");
  ({ db } = await import("@workspace/db/server"));
  ({ appRouter: app } = await import("../index"));
}, TIMEOUT);

afterAll(async () => {
  await db?.$client.end();
});

describe("sign-in with a dead session cookie", () => {
  it(
    "email + password works on the first try after 'sign out other devices'",
    async () => {
      const email = "revoked@dead.local";
      await register(email);
      await verifyEmail(email);
      const stale = await deadDevice(email);

      const response = await signIn(stale, email);
      const sessionCookie = response.headers
        .getSetCookie()
        .find((entry) => entry.startsWith(`${SESSION_TOKEN}=`));
      expect(sessionCookie).toBeDefined();
      expect(sessionCookie).not.toMatch(/max-age=0/i);
      expect(sessionCookie).toMatch(/HttpOnly/i);
      expect(sessionCookie).toMatch(/SameSite=Lax/i);

      await expectNewSession(stale, email);
    },
    TIMEOUT,
  );

  it(
    "expires a stale multi-chunk cookie cache while setting the new one",
    async () => {
      const email = "chunks@dead.local";
      await register(email);
      await verifyEmail(email);
      const stale = await deadDevice(email);
      const chunks = [0, 1, 2].map((index) => `${SESSION_DATA}.${index}`);
      for (const name of chunks) stale.jar.set(name, "stale-chunk");

      const response = await signIn(stale, email);
      const setCookies = response.headers.getSetCookie();
      for (const name of chunks) {
        expect(
          setCookies.some(
            (entry) =>
              entry.startsWith(`${name}=;`) && /max-age=0/i.test(entry),
          ),
        ).toBe(true);
        expect(stale.jar.has(name)).toBe(false);
      }
      expect(stale.jar.get(SESSION_DATA)).toBeTruthy();

      await expectNewSession(stale, email);
      expect(await stale.sessionUser({ cached: true })).toBe(email);
    },
    TIMEOUT,
  );

  it(
    "keeps the revoked session revoked (the old token never comes back)",
    async () => {
      const email = "still-revoked@dead.local";
      await register(email);
      await verifyEmail(email);
      const stale = await deadDevice(email);
      const deadToken = stale.jar.get(SESSION_TOKEN) ?? "";

      expect(deadToken).toBeTruthy();

      await signIn(stale, email);
      expect(stale.jar.get(SESSION_TOKEN)).toBeTruthy();
      expect(stale.jar.get(SESSION_TOKEN)).not.toBe(deadToken);
      expect(await stale.sessionUser()).toBe(email);

      const replay = device();
      replay.jar.set(SESSION_TOKEN, deadToken);
      expect(await replay.sessionUser()).toBeNull();
    },
    TIMEOUT,
  );

  it(
    "works on the first try after a password reset signed every device out",
    async () => {
      const email = "reset@dead.local";
      await register(email);
      await verifyEmail(email);
      const laptop = device();
      await signIn(laptop, email);
      laptop.jar.delete(SESSION_DATA);

      sendEmail.mockClear();
      expect(
        (
          await device().request("/auth/request-password-reset", {
            json: { email, redirectTo: "/auth/password/update" },
          })
        ).status,
      ).toBe(200);
      const link = sendEmail.mock.calls.at(-1)?.[0].variables?.url ?? "";
      const token = /reset-password\/([^?]+)/.exec(link)?.[1];
      expect(token).toBeTruthy();
      const newPassword = "Brand-New-Passw0rd!";
      expect(
        (
          await device().request("/auth/reset-password", {
            json: { token, newPassword },
          })
        ).status,
      ).toBe(200);
      expect(await laptop.sessionUser()).toBeNull();

      await signIn(laptop, email, newPassword);
      await expectNewSession(laptop, email);
    },
    TIMEOUT,
  );

  it(
    "email verification (auto sign-in) works with another account's dead cookie",
    async () => {
      const old = "old-account@dead.local";
      await register(old);
      await verifyEmail(old);
      const stale = await deadDevice(old);

      const email = "new-account@dead.local";
      sendEmail.mockClear();
      await register(email);
      const link = sendEmail.mock.calls.at(-1)?.[0].variables?.url ?? "";
      const token = new URL(link).searchParams.get("token");
      expect(token).toBeTruthy();

      const verified = await stale.request(
        `/auth/verify-email?token=${token ?? ""}`,
      );
      expect(verified.status).toBe(200);
      await expectNewSession(stale, email);
    },
    TIMEOUT,
  );

  it(
    "two-factor sign-in (TOTP) works on the first try",
    async () => {
      const email = "totp@dead.local";
      await register(email);
      await verifyEmail(email);

      const enroller = device();
      await signIn(enroller, email);
      const enabled = await enroller.request("/auth/two-factor/enable", {
        json: { password: PASSWORD },
      });
      expect(enabled.status).toBe(200);
      const { totpURI } = (await enabled.json()) as { totpURI: string };
      const secret = new URL(totpURI).searchParams.get("secret") ?? "";
      expect(
        (
          await enroller.request("/auth/two-factor/verify-totp", {
            json: { code: totp(secret) },
          })
        ).status,
      ).toBe(200);

      /* A device holding a session that "sign out other devices" killed. */
      const stale = device();
      stale.jar.set(SESSION_TOKEN, enroller.jar.get(SESSION_TOKEN) ?? "");
      expect(
        (await enroller.request("/auth/revoke-sessions", { json: {} })).status,
      ).toBe(200);
      expect(await stale.sessionUser()).toBeNull();

      const challenged = await signIn(stale, email);
      expect(
        ((await challenged.json()) as { twoFactorRedirect?: boolean })
          .twoFactorRedirect,
      ).toBe(true);
      const second = await stale.request("/auth/two-factor/verify-totp", {
        json: { code: totp(secret, 1) },
      });
      expect(second.status).toBe(200);
      await expectNewSession(stale, email);
    },
    TIMEOUT,
  );
});
