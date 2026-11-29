/**
 * Security pass (review fixes) — admin access needs a session that PASSED the
 * second factor, not just an account with two-factor enrolled; Better Auth's
 * own /admin/* endpoints sit behind the same gate. Real Postgres, real
 * appRouter, real Better Auth two-factor flow (TOTP computed here).
 */
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";
import type { Hono } from "hono";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 120_000;
const PASSWORD = "S3cure-Passw0rd!";
const EMAIL = "mfa-admin@sec.local";
const ORIGIN = "http://localhost:3200";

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

/** A tiny cookie jar: one per "device". */
const device = () => {
  const jar = new Map<string, string>();
  const cookie = () =>
    [...jar].map(([name, value]) => `${name}=${value}`).join("; ");

  const request = async (
    path: string,
    init: { method?: string; json?: unknown } = {},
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
    for (const entry of response.headers.getSetCookie()) {
      const [pair = ""] = entry.split(";");
      const name = pair.slice(0, pair.indexOf("="));
      const value = pair.slice(pair.indexOf("=") + 1);
      if (/max-age=0/i.test(entry) || value === "") jar.delete(name);
      else jar.set(name, value);
    }
    return response;
  };

  return { request };
};

const signIn = async () => {
  const phone = device();
  const response = await phone.request("/auth/sign-in/email", {
    json: { email: EMAIL, password: PASSWORD },
  });
  expect(response.status).toBe(200);
  return { phone, body: (await response.json()) as Record<string, unknown> };
};

beforeAll(async () => {
  const { url } = await createTestDatabase("adminmfa");

  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret",
    BETTER_AUTH_URL: ORIGIN,
  });

  ({ eq } = await import("@workspace/db"));
  schema = await import("@workspace/db/schema");
  ({ db } = await import("@workspace/db/server"));
  const { auth } = await import("@workspace/auth/server");
  ({ appRouter: app } = await import("../index"));

  await auth.api.signUpEmail({
    body: { email: EMAIL, password: PASSWORD, name: "MFA Admin" },
  });
  await db
    .update(schema.user)
    .set({ emailVerified: true, role: "ADMIN" })
    .where(eq(schema.user.email, EMAIL));
}, TIMEOUT);

afterAll(async () => {
  await db?.$client.end();
});

describe("admin access needs a second-factor session (review P1)", () => {
  it(
    "keeps a session opened BEFORE enrolment out, lets the enrolling session and a fresh TOTP sign-in in",
    async () => {
      /* Two devices signed in before two-factor exists. */
      const { phone: before } = await signIn();
      const { phone: enroller } = await signIn();

      const enabled = await enroller.request("/auth/two-factor/enable", {
        json: { password: PASSWORD },
      });
      expect(enabled.status).toBe(200);
      const { totpURI } = (await enabled.json()) as { totpURI: string };
      const secret = new URL(totpURI).searchParams.get("secret") ?? "";

      const verified = await enroller.request("/auth/two-factor/verify-totp", {
        json: { code: totp(secret) },
      });
      expect(verified.status).toBe(200);

      /* Enrolled account, but the old session never passed the factor. */
      const stale = await before.request("/moderation/overview");
      expect(stale.status).toBe(401);
      expect(((await stale.json()) as { code: string }).code).toBe(
        "shell:error.adminSecondFactorSession",
      );
      expect((await before.request("/admin/summary")).status).toBe(401);
      /* Better Auth's own admin endpoints: same gate (review P1-2). */
      expect(
        (await before.request("/auth/admin/list-users?limit=5")).status,
      ).toBe(401);

      /* The enrolling session was rotated by the TOTP check: it passed. */
      expect((await enroller.request("/moderation/overview")).status).toBe(200);
      expect(
        (await enroller.request("/auth/admin/list-users?limit=5")).status,
      ).toBe(200);

      /* A new sign-in is challenged, and the TOTP-verified session gets in. */
      const { phone: fresh, body } = await signIn();
      expect(body.twoFactorRedirect).toBe(true);
      expect((await fresh.request("/moderation/overview")).status).toBe(401);
      const second = await fresh.request("/auth/two-factor/verify-totp", {
        json: { code: totp(secret, 1) },
      });
      expect(second.status).toBe(200);
      expect((await fresh.request("/moderation/overview")).status).toBe(200);
    },
    TIMEOUT,
  );

  it(
    "refuses Better Auth's /admin/* endpoints to signed-out callers",
    async () => {
      const outsider = device();
      expect(
        (await outsider.request("/auth/admin/list-users?limit=5")).status,
      ).toBe(401);
    },
    TIMEOUT,
  );
});
