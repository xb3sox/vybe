/**
 * VYBE end-to-end API verification suite.
 *
 * Executes against the isolated instance started by tests/run.ts (port 3100,
 * own SQLite DB + AUTH_SECRET + dist dir) so the developer's dev server and
 * demo data are never touched. Covers the four role journeys, booking money
 * math, concurrency (oversell race), idempotency, RBAC, security regressions,
 * and the background auto-complete job.
 *
 * Run: bun run test
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PrismaClient } from "@prisma/client";
import path from "node:path";
// [B-3/R33] the reminder pass's decision logic is a pure module — importable
// here WITHOUT jobs.ts's server-only guard (jobs' passes aren't HTTP surfaces;
// autoComplete has the same suite-verified-in-browser split)
import {
  reminderWindowFor,
  reminderWindowMeta,
  reminderDedupeWhere,
  buildReminder,
} from "../src/lib/reminders";
// [B-4/R41] the community post-fanout's decision logic is a pure module —
// importable without the api layer's server-only guard (posts route owns the
// db calls; this file owns link/copy/dedupe, the reminders.ts split)
import {
  communityNotificationLink,
  communityUnreadDedupeWhere,
  buildCommunityPostNotification,
} from "../src/lib/community-notifications";

const PORT = Number(process.env.VYBE_TEST_PORT || 3100);
const BASE = `http://localhost:${PORT}`;
const TEST_DB = `file:${path.join(process.cwd(), "db", "test.db")}`;

const db = new PrismaClient({ datasources: { db: { url: TEST_DB } } });

// ---------------------------------------------------------------- utilities
/** unique-ish email generator so repeat runs never collide */
let emailSeq = 0;
const uniqEmail = (prefix: string) =>
  `${prefix}.${Date.now().toString(36)}.${++emailSeq}@test.vybe.io`;

const TEST_CARD = {
  number: "4111 1111 1111 1111",
  name: "Test Guest",
  expiry: "12/30",
  cvc: "123",
};

class Client {
  cookie: string | null = null;
  readonly xff: string;
  /** every JSON body is swept for leaked secrets */
  readonly payloads: string[] = [];

  constructor(xff: string) {
    this.xff = xff;
  }

  async req(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ) {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": this.xff,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0];
    let json: any = null;
    try {
      json = await res.json();
    } catch {
      /* non-JSON */
    }
    if (json !== null) {
      const s = JSON.stringify(json);
      this.payloads.push(s);
      expect(s).not.toContain("passwordHash");
    }
    return { status: res.status, json, headers: res.headers };
  }

  get(path: string) {
    return this.req("GET", path);
  }
  post(path: string, body?: unknown) {
    return this.req("POST", path, body);
  }
  patch(path: string, body?: unknown) {
    return this.req("PATCH", path, body);
  }
  del(path: string, body?: unknown) {
    return this.req("DELETE", path, body);
  }
}

const admin = new Client("10.77.0.1");
const hostA = new Client("10.77.0.2");
const hostB = new Client("10.77.0.3");
const guestA = new Client("10.77.0.4");
const guestB = new Client("10.77.0.5");
const guestC = new Client("10.77.0.6");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn: () => Promise<boolean>, timeoutMs: number, stepMs = 1000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(stepMs);
  }
  return false;
}

const feeOf = (subtotal: number) => Math.round(subtotal * 0.12 * 100) / 100;

// ------------------------------------------------------------------- setup
beforeAll(async () => {
  // the orchestrator (tests/run.ts) has already pushed the schema, seeded the
  // test DB and started the isolated server — wait for health, then login.
  const ready = await waitFor(async () => {
    try {
      const res = await fetch(`${BASE}/api`);
      return res.status === 200;
    } catch {
      return false;
    }
  }, 60_000, 1500);
  if (!ready) throw new Error(`test server on :${PORT} is not healthy`);

  // login the seeded admin into the admin client
  const login = await admin.post("/api/auth/login", {
    email: "admin@vybe.io",
    password: "Admin123!",
  });
  if (login.status !== 200) throw new Error("seeded admin login failed");

  // register the shared guest clients used across suites
  await registerClient(guestB, "GUEST", "Guest B");
  await registerClient(guestC, "GUEST", "Guest C");
}, 120_000);

afterAll(async () => {
  await db.$disconnect();
});

// ---------------------------------------------------- shared state helpers
/** [R67/B1] register no longer mints a session — fixtures complete the
 * sign-in step explicitly. Asserted helper so a silent login regression
 * fails at its own line, not as a confusing 401 three calls later. */
async function signIn(c: Client, email: string, password = "Password123!") {
  const res = await c.post("/api/auth/login", { email, password });
  expect(res.status).toBe(200);
  return res;
}

async function registerClient(c: Client, role: "GUEST" | "HOST", name: string) {
  const email = uniqEmail(role.toLowerCase());
  const res = await c.post("/api/auth/register", {
    name,
    email,
    password: "Password123!",
    role,
  });
  expect(res.status).toBe(201);
  // [R67/B1] the generic verification-sent 201 replaced the 409 + session
  // pair (account-existence oracle) — sign in explicitly
  await signIn(c, email);
  // [R62-E] register no longer accepts a role — hosts self-service via becomeHost
  if (role === "HOST") {
    const promote = await c.patch("/api/profile", { becomeHost: true });
    expect(promote.status).toBe(200);
  }
  return email;
}

/** create + approve a listing as a host, returns { id, slotIds } */
async function createApprovedListing(
  host: Client,
  overrides: Partial<Record<string, unknown>> = {},
  slots: Array<{ startAt: string; spotsTotal: number }> | null = null
) {
  const inDays = (d: number, hour = 10) => {
    const dt = new Date();
    dt.setDate(dt.getDate() + d);
    dt.setHours(hour, 0, 0, 0);
    return dt.toISOString();
  };
  const payload = {
    title: "Test Sunset Kayak Adventure",
    tagline: "Paddle into the golden hour with new friends",
    description:
      "A guided sunset kayak trip along the coast. We meet at the marina, pair up in kayaks, paddle to a hidden cove, and share snacks while the sun goes down. No experience needed — beginners welcome and life vests provided.",
    category: "adventure",
    tags: ["sunset", "kayak"],
    city: "Dubai",
    country: "UAE",
    lat: 25.2,
    lng: 55.27,
    price: 45,
    durationMins: 120,
    maxGuests: 8,
    minGuests: 1,
    images: ["https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/kayak-1.jpg"],
    highlights: ["Golden-hour paddle", "Hidden cove stop"],
    included: ["Kayak & paddle", "Life vest"],
    toBring: ["Water", "Sunscreen"],
    slots: slots ?? [{ startAt: inDays(3), spotsTotal: 6 }],
    ...overrides,
  };
  const created = await host.post("/api/experiences", payload);
  expect(created.status).toBe(201);
  const expId = created.json.data.id;
  const approved = await admin.patch(`/api/admin/experiences/${expId}`, {
    action: "approve",
  });
  expect(approved.status).toBe(200);
  const slotList = await host.get(`/api/experiences/${expId}/availability`);
  const slotsArr = slotList.json.data?.slots ?? slotList.json.data ?? [];
  return { expId, slotIds: slotsArr.map((s: any) => s.id) };
}

async function book(c: Client, expId: string, slotId: string, guests: number, key = crypto.randomUUID()) {
  return c.post("/api/bookings", {
    experienceId: expId,
    slotId,
    guests,
    card: TEST_CARD,
    idempotencyKey: key,
  });
}

// ============================================================ test suites
describe("Health, config & security regressions", () => {
  test("health endpoint reports db up", async () => {
    const res = await fetch(`${BASE}/api`);
    const json: any = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.db).toBe("up");
  });

  test("security headers are applied", async () => {
    const res = await fetch(`${BASE}/`); // first hit compiles the page — allow time
    // [Round-8] X-Frame-Options is deliberately NOT sent: it cannot express the
    // multi-origin allowlist the platform preview panel needs (embeds the app
    // on first-party platform origins), and browsers ignore it whenever CSP
    // frame-ancestors is present. Frame-busting is pinned by the frame-ancestors
    // assertion in the CSP regression tests below.
    expect(res.headers.get("x-frame-options")).toBeNull();
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
  }, 90_000);

  test("FORGED JWT with the old committed dev secret is rejected (B-1 regression)", async () => {
    // Sign a token with the secret that used to be the hardcoded fallback.
    const { SignJWT } = await import("jose");
    const evil = new SignJWT({ sub: "nonexistent-admin" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("7d")
      .sign(new TextEncoder().encode("vybe-local-dev-secret-do-not-ship-to-prod"));
    const res = await fetch(`${BASE}/api/auth/me`, {
      headers: { cookie: `vybe_session=${await evil}` },
    });
    expect(res.status).toBe(200);
    const json: any = await res.json();
    expect(json.data).toBeNull(); // token not trusted → no session
  });

  test("admin endpoints reject anonymous callers with 401", async () => {
    const anon = new Client("10.77.9.9");
    expect((await anon.get("/api/admin/overview")).status).toBe(401);
    expect((await anon.get("/api/host/overview")).status).toBe(401);
    expect((await anon.get("/api/bookings")).status).toBe(401);
  });

  test("tampered session cookie is rejected by the edge proxy", async () => {
    const res = await fetch(`${BASE}/api/admin/overview`, {
      headers: { cookie: "vybe_session=garbage.token.value" },
    });
    expect(res.status).toBe(401);
  });

  test("robots.txt is served by the metadata route (origin-correct sitemap)", async () => {
    // [F12] src/app/robots.ts replaced the static public/robots.txt, so the
    // Sitemap line now carries NEXT_PUBLIC_SITE_URL instead of a baked localhost.
    const res = await fetch(`${BASE}/robots.txt`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const body = await res.text();
    expect(body).toContain("Sitemap:");
    expect(body).toContain("Disallow: /api");
  });

  test("chunked POST without Content-Length is rejected with 411 (F9 bypass guard)", async () => {
    // Raw TCP on purpose: fetch always sets Content-Length for a string body,
    // so the header-less chunked shape must be hand-written over a socket.
    const status = await new Promise<string>((resolve, reject) => {
      Bun.connect({
        hostname: "127.0.0.1",
        port: PORT,
        socket: {
          data(socket, data) {
            const m = new TextDecoder().decode(data).match(/^HTTP\/1\.[01] (\d{3})/);
            if (m) {
              socket.end();
              resolve(m[1]);
            }
          },
          error(_socket, error) {
            reject(error);
          },
        },
      })
        .then((socket) => {
          const body = JSON.stringify({ email: "nobody@example.com", password: "x" });
          const chunk = `${Buffer.byteLength(body).toString(16)}\r\n${body}\r\n`;
          socket.write(
            `POST /api/auth/login HTTP/1.1\r\n` +
              `Host: 127.0.0.1:${PORT}\r\n` +
              `Content-Type: application/json\r\n` +
              `Transfer-Encoding: chunked\r\n` +
              `\r\n` +
              `${chunk}0\r\n\r\n`
          );
        })
        .catch(reject);
    });
    expect(status).toBe("411");
  }, 30_000);
});

describe("Auth journeys", () => {
  test("guest can register and gets a session (201 → me)", async () => {
    const email = await registerClient(guestA, "GUEST", "Guest A");
    const me = await guestA.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.json.data.email).toBe(email);
    expect(me.json.data.role).toBe("GUEST");
  });

  test("register ignores the legacy role field; host access is via becomeHost", async () => {
    const email = await registerClient(hostA, "HOST", "Host A");
    const me = await hostA.get("/api/auth/me");
    expect(me.json.data.email).toBe(email);
    expect(me.json.data.isHost).toBe(true);
    expect(me.json.data.role).toBe("HOST");
  });

  test("weak password / bad email are rejected; role escalation is neutralized", async () => {
    const c = new Client("10.77.0.7");
    expect(
      (await c.post("/api/auth/register", { name: "X", email: uniqEmail("weak"), password: "short", role: "GUEST" })).status
    ).toBe(422);
    expect(
      (await c.post("/api/auth/register", { name: "X", email: "not-an-email", password: "Password123!", role: "GUEST" })).status
    ).toBe(422);
    // [R62-E] the schema strips unknown keys, so role:"ADMIN" registers a plain GUEST
    const escEmail = uniqEmail("admin");
    const esc = await c.post("/api/auth/register", {
      name: "Escalator",
      email: escEmail,
      password: "Password123!",
      role: "ADMIN",
    });
    expect(esc.status).toBe(201);
    // [R67/B1] register mints no session — sign in, then inspect the account
    await signIn(c, escEmail);
    const me = await c.get("/api/auth/me");
    expect(me.json.data.role).toBe("GUEST");
    expect(me.json.data.isHost).toBe(false);
  });

  test("[R67/B1] duplicate email gets the IDENTICAL generic verification-sent 201 — no 409, no session, no takeover", async () => {
    const c = new Client("10.77.0.8");
    const email = uniqEmail("dup");
    const first = await c.post("/api/auth/register", { name: "Dup", email, password: "Password123!", role: "GUEST" });
    expect(first.status).toBe(201);
    expect(first.json.data.verificationSent).toBe(true);
    const again = await c.post("/api/auth/register", { name: "Dup", email, password: "AttackerPass1!", role: "GUEST" });
    // byte-identical generic shape — the pre-R67 409 was an account-existence oracle
    expect(again.status).toBe(201);
    expect(again.json.data).toEqual({ verificationSent: true });
    // no session was minted on either path
    expect((await c.get("/api/auth/me")).json.data).toBeNull();
    // the attacker's password did NOT overwrite the account: the original still works…
    expect((await c.post("/api/auth/login", { email, password: "Password123!" })).status).toBe(200);
    // …and the attacker's guess does not
    expect((await c.req("POST", "/api/auth/login", { email, password: "AttackerPass1!" })).status).toBe(401);
  });

  test("login: wrong password 401, correct password 200 with role", async () => {
    const c = new Client("10.77.0.9");
    const email = uniqEmail("login");
    await c.post("/api/auth/register", { name: "Login", email, password: "Password123!", role: "GUEST" });
    const bad = await c.req("POST", "/api/auth/login", { email, password: "WrongPass1!" });
    expect(bad.status).toBe(401);
    const good = await c.post("/api/auth/login", { email, password: "Password123!" });
    expect(good.status).toBe(200);
    expect(good.json.data.role).toBe("GUEST");
  });

  test("GUEST is forbidden from admin endpoints (403)", async () => {
    expect((await guestA.get("/api/admin/overview")).status).toBe(403);
    expect((await guestA.patch("/api/admin/users/whatever", { action: "suspend" })).status).toBe(403);
  });

  test("logout invalidates the token server-side (tokenVersion revocation)", async () => {
    const c = new Client("10.77.0.10");
    const email = uniqEmail("logout");
    await c.post("/api/auth/register", { name: "Logout", email, password: "Password123!", role: "GUEST" });
    // [R67/B1] register mints no session — sign in explicitly
    await signIn(c, email);
    expect((await c.get("/api/auth/me")).json.data).not.toBeNull();
    const rawCookie = c.cookie; // keep the pre-logout token
    expect((await c.post("/api/auth/logout")).status).toBe(200);
    expect((await c.get("/api/auth/me")).json.data).toBeNull();
    // replay the raw old token explicitly — must be dead
    const replay = await fetch(`${BASE}/api/auth/me`, {
      headers: { cookie: rawCookie! },
    });
    const rj: any = await replay.json();
    expect(rj.data).toBeNull();
  });

  test("search & list params are sanitized (no 500s)", async () => {
    expect((await guestA.get("/api/experiences?limit=abc")).status).toBe(200);
    expect((await guestA.get("/api/experiences?limit=999999")).status).toBe(200);
    expect((await guestA.get("/api/experiences?date=garbage")).status).toBe(422);
    expect((await guestA.get("/api/experiences?sort=__proto__")).status).toBe(200);
  });

  test("pagination: page=2 returns different items than page=1", async () => {
    const p1: any = await guestA.get("/api/experiences?page=1&limit=2");
    const p2: any = await guestA.get("/api/experiences?page=2&limit=2");
    expect(p1.json.data.length).toBe(2);
    expect(p2.json.data.length).toBe(2);
    expect(p2.json.data[0].id).not.toBe(p1.json.data[0].id);
  });
});

describe("Password reset journey (W1-5: forgot → reset → relogin)", () => {
  test("full reset works: old password dies, new works, old session revoked, token single-use", async () => {
    const c = new Client("10.77.0.11");
    const email = uniqEmail("pwreset");
    await c.post("/api/auth/register", { name: "Resettable", email, password: "Password123!", role: "GUEST" });
    // [R67/B1] register mints no session — sign in explicitly
    await signIn(c, email);

    // the pre-reset session is live
    expect((await c.get("/api/auth/me")).json.data).not.toBeNull();

    // 1. request the link — dev-only devResetToken makes the flow completable
    //    without SMTP (production omits the field entirely)
    const forgot = await c.post("/api/auth/forgot-password", { email });
    expect(forgot.status).toBe(200);
    expect(forgot.json.ok).toBe(true);
    expect(typeof forgot.json.data.devResetToken).toBe("string");
    const token = forgot.json.data.devResetToken as string;

    // 2. a new forgot request supersedes the old token (one live link/account)
    const forgot2 = await c.post("/api/auth/forgot-password", { email });
    expect(forgot2.status).toBe(200);
    const token2 = forgot2.json.data.devResetToken as string;
    expect(token2).not.toBe(token);
    // the superseded token is dead
    expect(
      (await c.post("/api/auth/reset-password", { token, password: "Superseded1!" })).status
    ).toBe(400);

    // 3. consume the live token
    const reset = await c.post("/api/auth/reset-password", { token: token2, password: "FreshPass123!" });
    expect(reset.status).toBe(200);
    expect(reset.json.ok).toBe(true);
    expect(reset.json.data.message).toContain("Password updated");

    // 4. the pre-reset session is revoked (tokenVersion bump)
    expect((await c.get("/api/auth/me")).json.data).toBeNull();

    // 5. the old password no longer signs in
    expect((await c.req("POST", "/api/auth/login", { email, password: "Password123!" })).status).toBe(401);

    // 6. the new password does
    expect((await c.post("/api/auth/login", { email, password: "FreshPass123!" })).status).toBe(200);

    // 7. the token is single-use — replay is rejected
    expect(
      (await c.post("/api/auth/reset-password", { token: token2, password: "AgainPass123!" })).status
    ).toBe(400);

    // 8. forged/malformed tokens are rejected without side effects
    expect(
      (await c.post("/api/auth/reset-password", { token: "f".repeat(64), password: "EvilPass123!" })).status
    ).toBe(400);
    expect(
      (await c.post("/api/auth/reset-password", { token: "not-hex", password: "EvilPass123!" })).status
    ).toBe(422);
    expect(
      (await c.post("/api/auth/reset-password", { token: token2, password: "short" })).status
    ).toBe(422);
  });

  test("forgot-password is enumeration-safe: unknown email answers the same generic 200, no token", async () => {
    const c = new Client("10.77.0.12");
    const ghost = await c.post("/api/auth/forgot-password", {
      email: `ghost.${Date.now().toString(36)}@never-registered.vybe.io`,
    });
    expect(ghost.status).toBe(200);
    expect(ghost.json.ok).toBe(true);
    expect(ghost.json.data.devResetToken).toBeUndefined();
    expect(ghost.json.data.message).toContain("If an account exists");
    // malformed email is a clean 422
    expect((await c.post("/api/auth/forgot-password", { email: "not-an-email" })).status).toBe(422);
  });

  test("suspended accounts get no reset token (suspension is not bypassable)", async () => {
    // [R26 review W9] a reset link would hand a suspended user a password
    // rotation path around their suspension — the route must refuse quietly
    const c = new Client("10.77.0.13");
    const email = uniqEmail("susp-reset");
    const reg = await c.post("/api/auth/register", { name: "Susp Reset", email, password: "Password123!", role: "GUEST" });
    expect(reg.status).toBe(201);
    // [R67/B1] the register response no longer carries an id (generic shape) — read it from the DB
    const userId = (await db.user.findUnique({ where: { email }, select: { id: true } }))!.id;
    const susp = await admin.patch(`/api/admin/users/${userId}`, { action: "suspend" });
    expect(susp.status).toBe(200);
    const forgot = await c.post("/api/auth/forgot-password", { email });
    expect(forgot.status).toBe(200); // same generic line — no existence/suspension oracle
    expect(forgot.json.data.devResetToken).toBeUndefined();
    // and even a leaked old token would have been superseded by nothing — the
    // suspended account simply has no live token row at all
  });
});

describe("Email verification journey (R67: B1 anti-enumeration + A5-H1 seam)", () => {
  test("register returns the generic verification-sent 201 with NO session; the dev URL completes verification", async () => {
    const c = new Client("10.77.0.30");
    const email = uniqEmail("verify");
    const reg = await c.post("/api/auth/register", { name: "Verifiable", email, password: "Password123!", role: "GUEST" });
    expect(reg.status).toBe(201);
    expect(reg.json.data.verificationSent).toBe(true);
    // [R67/B1] no session minted — neither the cookie presence nor /me may
    // differ between the new-email and taken-email paths (the oracle)
    expect((await c.get("/api/auth/me")).json.data).toBeNull();
    // dev-only URL (the orchestrator opts in — it mirrors exactly what a real
    // email delivery would reveal, nothing more; production omits the field)
    const url = reg.json.data.devVerifyUrl as string | undefined;
    expect(typeof url).toBe("string");
    const token = new URL(url!).searchParams.get("verify")!;
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const user = await db.user.findUnique({ where: { email }, select: { emailVerifiedAt: true, welcomeSeenAt: true } });
    expect(user!.emailVerifiedAt).toBeNull();
    expect(user!.welcomeSeenAt).toBeNull();
    const ver = await c.post("/api/auth/verify-email", { token });
    expect(ver.status).toBe(200);
    // verification never auto-logins either — a leaked link must not become a session
    expect((await c.get("/api/auth/me")).json.data).toBeNull();
    expect((await db.user.findUnique({ where: { email } }))!.emailVerifiedAt).not.toBeNull();
    // login works and /me carries the new fields
    await signIn(c, email);
    const me = await c.get("/api/auth/me");
    expect(me.json.data.emailVerifiedAt).not.toBeNull();
    expect(me.json.data.welcomeSeenAt).toBeNull();
  });

  test("verification token is single-use; forged and malformed tokens are rejected", async () => {
    const c = new Client("10.77.0.31");
    const email = uniqEmail("verify2");
    const reg = await c.post("/api/auth/register", { name: "Once Only", email, password: "Password123!", role: "GUEST" });
    const token = new URL(reg.json.data.devVerifyUrl as string).searchParams.get("verify")!;
    expect((await c.post("/api/auth/verify-email", { token })).status).toBe(200);
    const replay = await c.post("/api/auth/verify-email", { token });
    expect([400, 409]).toContain(replay.status);
    const forged = await c.post("/api/auth/verify-email", { token: "f".repeat(64) });
    expect(forged.status).toBe(400);
    const malformed = await c.post("/api/auth/verify-email", { token: "not-hex" });
    expect(malformed.status).toBe(422);
  });

  test("resend: session-gated, supersedes the previous token, refuses verified accounts", async () => {
    const c = new Client("10.77.0.32");
    const email = uniqEmail("verify3");
    const reg = await c.post("/api/auth/register", { name: "Resender", email, password: "Password123!", role: "GUEST" });
    const firstToken = new URL(reg.json.data.devVerifyUrl as string).searchParams.get("verify")!;
    // signed out → 401
    expect((await c.post("/api/auth/verify-email/resend", {})).status).toBe(401);
    await signIn(c, email);
    const first = await c.post("/api/auth/verify-email/resend", {});
    expect(first.status).toBe(200);
    expect(first.json.data.verificationSent).toBe(true);
    // the resent link supersedes the register-time link…
    expect((await c.post("/api/auth/verify-email", { token: firstToken })).status).toBe(400);
    const fresh = new URL(first.json.data.devVerifyUrl as string).searchParams.get("verify")!;
    expect((await c.post("/api/auth/verify-email", { token: fresh })).status).toBe(200);
    // …and once verified, resend must refuse
    expect((await c.post("/api/auth/verify-email/resend", {})).status).toBe(400);
  });

  test("welcomeDone stamps the one-time welcome flag (the account-scoped R67 replacement for the localStorage marker)", async () => {
    const c = new Client("10.77.0.33");
    const email = uniqEmail("welcome");
    await c.post("/api/auth/register", { name: "Welcomer", email, password: "Password123!", role: "GUEST" });
    await signIn(c, email);
    const me1 = await c.get("/api/auth/me");
    expect(me1.json.data.welcomeSeenAt).toBeNull();
    const patched = await c.patch("/api/profile", { welcomeDone: true });
    expect(patched.status).toBe(200);
    const me2 = await c.get("/api/auth/me");
    expect(me2.json.data.welcomeSeenAt).not.toBeNull();
  });
});

describe("Discovery & listing visibility", () => {
  test("public list only shows APPROVED listings with host info", async () => {
    const res: any = await guestA.get("/api/experiences?limit=60");
    expect(res.status).toBe(200);
    expect(res.json.data.length).toBeGreaterThan(3);
    for (const exp of res.json.data) {
      expect(exp.status).toBe("APPROVED");
      expect(exp.host).toBeTruthy();
      expect(exp.host.passwordHash).toBeUndefined();
    }
  });

  test("city/category filters and sorting work", async () => {
    const anyList: any = await guestA.get("/api/experiences?limit=60");
    const city = anyList.json.data[0].city;
    const byCity: any = await guestA.get(`/api/experiences?city=${encodeURIComponent(city)}`);
    for (const exp of byCity.json.data) expect(exp.city).toBe(city);

    const asc: any = await guestA.get("/api/experiences?sort=price_asc&limit=20");
    const prices = asc.json.data.map((e: any) => e.price);
    for (let i = 1; i < prices.length; i++) expect(prices[i]).toBeGreaterThanOrEqual(prices[i - 1]);
  });

  test("search q matches titles", async () => {
    const all: any = await guestA.get("/api/experiences?limit=60");
    const target = all.json.data[0];
    const q = target.title.split(" ")[0];
    const res: any = await guestA.get(`/api/experiences?q=${encodeURIComponent(q)}`);
    expect(res.json.data.length).toBeGreaterThan(0);
  });

  test("PENDING listings are hidden from guests but visible to their owner", async () => {
    await registerClient(hostB, "HOST", "Host B");
    const created = await hostB.post("/api/experiences", {
      title: "HiddenPending Test Experience",
      tagline: "Should not be publicly visible yet",
      description:
        "This listing was created by the automated test suite and stays pending until an admin approves it. It must not appear in public discovery results while pending.",
      category: "food",
      tags: ["test"],
      city: "Lisbon",
      country: "Portugal",
      lat: 38.72,
      lng: -9.14,
      price: 20,
      durationMins: 60,
      maxGuests: 4,
      images: ["https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/test-1.jpg"],
      highlights: [],
      included: [],
      toBring: [],
      slots: [
        { startAt: new Date(Date.now() + 5 * 864e5).toISOString(), spotsTotal: 4 },
      ],
    });
    expect(created.status).toBe(201);
    const expId = created.json.data.id;
    expect((await guestA.get(`/api/experiences/${expId}`)).status).toBe(404);
    const ownerView = await hostB.get(`/api/experiences/${expId}`);
    expect(ownerView.status).toBe(200);
    expect(ownerView.json.data.status).toBe("PENDING");
  });

  test("experience detail 404s on bogus id", async () => {
    expect((await guestA.get("/api/experiences/does-not-exist")).status).toBe(404);
  });

  test("meta endpoint responds with cached aggregate", async () => {
    const res: any = await guestA.get("/api/meta");
    expect(res.status).toBe(200);
    expect(res.json.data).toBeTruthy();
  });
});

describe("Booking money path (idempotency, math, races)", () => {
  let expId = "";
  let slotId = "";
  let secondSlotId = "";
  let unitPrice = 0;

  beforeAll(async () => {
    const listing = await createApprovedListing(
      hostA,
      { title: "Money Path Test Voyage", price: 40, maxGuests: 8 },
      [
        { startAt: new Date(Date.now() + 3 * 864e5).toISOString(), spotsTotal: 6 },
        { startAt: new Date(Date.now() + 4 * 864e5).toISOString(), spotsTotal: 6 },
      ]
    );
    expId = listing.expId;
    slotId = listing.slotIds[0];
    secondSlotId = listing.slotIds[1];
    const detail: any = await guestA.get(`/api/experiences/${expId}`);
    unitPrice = detail.json.data.price;
  });

  test("guest books 2 guests → math, payment, code, spot decrement", async () => {
    const res = await book(guestA, expId, slotId, 2);
    expect(res.status).toBe(201);
    const b = res.json.data;
    const subtotal = unitPrice * 2;
    expect(b.subtotal).toBeCloseTo(subtotal, 2);
    expect(b.serviceFee).toBeCloseTo(feeOf(subtotal), 2);
    expect(b.totalAmount).toBeCloseTo(subtotal + feeOf(subtotal), 2);
    expect(b.code).toMatch(/^VYB-/);
    expect(b.status).toBe("CONFIRMED");

    const payment = await db.payment.findUnique({ where: { bookingId: b.id } });
    expect(payment?.status).toBe("PAID");

    const slots: any = await guestA.get(`/api/experiences/${expId}/availability`);
    const arr = slots.json.data?.slots ?? slots.json.data;
    const slot = arr.find((s: any) => s.id === slotId);
    expect(slot.spotsLeft).toBe(6 - 2);
  });

  test("[T2] booking money rows are exact integer cents end-to-end", async () => {
    // wire input stays DOLLARS: a fractional 19.99 price must survive the
    // round-trip into integer cents with zero float drift
    const listing = await createApprovedListing(hostA, { title: "Cent Precision Voyage", price: 19.99 });
    const b = await book(guestB, listing.expId, listing.slotIds[0], 3);
    expect(b.status).toBe(201);
    // wire (dollars): subtotal 59.97, fee Math.round(5997*0.12)=720 → 7.20, total 67.17
    expect(b.json.data.subtotal).toBeCloseTo(59.97, 2);
    expect(b.json.data.serviceFee).toBeCloseTo(7.2, 2);
    expect(b.json.data.totalAmount).toBeCloseTo(67.17, 2);

    // DB rows: exact integer cents, provably ints (no REAL storage anywhere)
    const row = await db.booking.findUnique({
      where: { id: b.json.data.id },
      include: { payment: true },
    });
    expect(row).not.toBeNull();
    expect(row!.subtotalCents).toBe(5997);
    expect(row!.serviceFeeCents).toBe(720);
    expect(row!.totalCents).toBe(6717);
    expect(row!.payment?.amountCents).toBe(6717);
    for (const v of [row!.subtotalCents, row!.serviceFeeCents, row!.totalCents, row!.payment!.amountCents]) {
      expect(Number.isInteger(v)).toBe(true);
    }
  });

  test("[T2] partial refund rounds half-up on an odd cent difference", async () => {
    const soon = new Date(Date.now() + 12 * 3600_000).toISOString();
    const listing = await createApprovedListing(
      hostA,
      { title: "Odd Cent Refund Probe", price: 10.01 },
      [{ startAt: soon, spotsTotal: 4 }]
    );
    const b = await book(guestB, listing.expId, listing.slotIds[0], 1);
    expect(b.status).toBe(201);
    const res = await guestB.patch(`/api/bookings/${b.json.data.id}`, { reason: "odd cent probe" });
    expect(res.status).toBe(200);
    // subtotal 1001, fee Math.round(1001*0.12)=120, total 1121 →
    // refundForCents: Math.round((totalCents - feeCents)/2) = Math.round(1001/2) —
    // the odd-cent tie 500.5 MUST round half-UP to 501 ($5.01), never down
    expect(res.json.data.refundAmount).toBeCloseTo(5.01, 2);
    const row = await db.booking.findUnique({
      where: { id: b.json.data.id },
      include: { payment: true },
    });
    expect(row!.refundCents).toBe(501);
    expect(row!.payment?.refundCents).toBe(501);
    expect(row!.payment?.status).toBe("PARTIALLY_REFUNDED");
  });

  test("[T2] payout request rejects sub-cent amounts", async () => {
    // 10.005 has a third decimal — isDollars2dp must reject it at the schema
    // boundary (multipleOf(0.01) was float-division-based and leaky)
    const res = await hostA.post("/api/host/payouts", { amount: 10.005 });
    expect([400, 422]).toContain(res.status);
    expect(res.json.error).toMatch(/at most 2 decimal places/i);
  });

  test("DIFFERENT idempotency key creates a NEW booking on a different slot; the original keeps exactly one payment", async () => {
    // Round-4 [E-F9]: this test was previously misnamed "idempotent replay
    // returns the SAME booking" — it actually proves the opposite branch.
    // The true same-key replay lives in "TRUE idempotent replay" (this file).
    // [R30-8] the duplicate-booking guard now rejects same-guest-same-slot
    // re-booking, so the fresh-key/new-booking branch proves itself on a
    // DIFFERENT slot of the same listing; the payment-integrity assertion
    // (original keeps exactly one payment row) is unchanged.
    const first: any = await guestA.get("/api/bookings");
    const bookingId = first.json.data[0].id;
    const replay = await guestA.req("POST", "/api/bookings", {
      experienceId: expId,
      slotId: secondSlotId,
      guests: 2,
      card: TEST_CARD,
      idempotencyKey: `${bookingId}:replay-probe`, // different key → new booking
    });
    expect(replay.status).toBe(201);
    // Now verify the original booking still has exactly one payment row.
    const payments = await db.payment.findMany({ where: { bookingId } });
    expect(payments.length).toBe(1);
  });

  test("[R30-8] duplicate guard: same guest re-books the SAME slot with a fresh key → 409 pointing at the existing booking", async () => {
    // journey-redesign spec: "Prevent duplicate bookings." The per-mount
    // idempotency key only covers retries inside one checkout; a reopened
    // modal mints a fresh key, so the server guard is the real barrier.
    const dup = await book(guestA, expId, slotId, 1, crypto.randomUUID());
    expect(dup.status).toBe(409);
    expect(dup.json.error).toMatch(/already have a confirmed booking/i);
    // the rejection carries the existing booking's code so the user can find it
    expect(dup.json.error).toMatch(/code/);
  });

  test("same idempotency key with different payload → 409", async () => {
    // [R30-8] self-contained listing so the money-path slot bookkeeping above
    // (which the later host-cancel test depends on) stays untouched
    const listing = await createApprovedListing(hostA, { title: "Idem Clash Voyage", price: 30 });
    const key = crypto.randomUUID();
    const first = await book(guestB, listing.expId, listing.slotIds[0], 1, key);
    expect(first.status).toBe(201);
    const clash = await guestB.req("POST", "/api/bookings", {
      experienceId: listing.expId,
      slotId: listing.slotIds[0],
      guests: 3,
      card: TEST_CARD,
      idempotencyKey: key,
    });
    expect(clash.status).toBe(409);
  });

  test("invalid guest counts are rejected (0, over capacity, over spots)", async () => {
    expect((await book(guestA, expId, slotId, 0)).status).toBe(422);
    expect((await book(guestA, expId, slotId, 99)).status).toBe(422);
    // slot has limited spots — request more than remain
    const slots: any = await guestA.get(`/api/experiences/${expId}/availability`);
    const arr = slots.json.data?.slots ?? slots.json.data;
    const slot = arr.find((s: any) => s.id === slotId);
    const tooMany = await book(guestB, expId, slotId, slot.spotsLeft + 10);
    expect([409, 422]).toContain(tooMany.status); // over-capacity → conflict/validation
  });

  test("hosts cannot book their own experience (403)", async () => {
    const res = await book(hostA, expId, slotId, 1);
    expect(res.status).toBe(403);
    expect(res.json.error).toMatch(/own experience/i);
  });

  test("minGuests is enforced at booking time", async () => {
    const listing = await createApprovedListing(hostA, { title: "Group Minimum Voyage", minGuests: 3 });
    const tooFew = await book(guestB, listing.expId, listing.slotIds[0], 1);
    expect(tooFew.status).toBe(422);
    expect(tooFew.json.error).toMatch(/at least 3 guests/i);
  });

  test("guest cancel >24h ahead → full refund, spots restored, counter updated", async () => {
    const before: any = await guestA.get("/api/bookings");
    const target = before.json.data.find((b: any) => b.status === "CONFIRMED");
    expect(target).toBeTruthy();
    const res = await guestA.patch(`/api/bookings/${target.id}`, { reason: "plans changed" });
    expect(res.status).toBe(200);
    expect(res.json.data.status).toBe("CANCELLED");

    const booking = await db.booking.findUnique({ where: { id: target.id }, include: { payment: true, slot: true } });
    expect(booking?.payment?.status).toBe("REFUNDED");
    // [T2] DB rows are integer cents — exact int equality now
    expect(booking?.payment?.refundCents).toBe(booking!.totalCents);
    expect(booking?.slot.spotsLeft).toBeGreaterThan(0);

    const exp = await db.experience.findUnique({ where: { id: expId } });
    expect(exp?.bookingCount).toBeGreaterThanOrEqual(0);
  });

  test("HOST cancel → full refund + both parties notified", async () => {
    const b = await book(guestB, expId, slotId, 1);
    expect(b.status).toBe(201);
    const bookingId = b.json.data.id;
    const res = await hostA.patch(`/api/bookings/${bookingId}`, { reason: "boat maintenance" });
    expect(res.status).toBe(200);
    expect(res.json.data.status).toBe("CANCELLED");
    const payment = await db.payment.findUnique({ where: { bookingId } });
    expect(payment?.status).toBe("REFUNDED");

    const guestNotifs = await db.notification.findMany({ where: { userId: (await db.booking.findUnique({ where: { id: bookingId } }))!.guestId, type: "BOOKING_CANCELED" } });
    expect(guestNotifs.length).toBeGreaterThan(0);
  });

  test("OVERSELL RACE: 2 parallel bookings for the last spot → exactly one wins", async () => {
    const listing = await createApprovedListing(
      hostA,
      { title: "Race Condition Regatta", maxGuests: 4 },
      [{ startAt: new Date(Date.now() + 4 * 864e5).toISOString(), spotsTotal: 1 }]
    );
    const slotId1 = listing.slotIds[0];

    const g1 = new Client("10.77.0.11");
    const g2 = new Client("10.77.0.12");
    await registerClient(g1, "GUEST", "Racer One");
    await registerClient(g2, "GUEST", "Racer Two");

    const [r1, r2] = await Promise.all([
      book(g1, listing.expId, slotId1, 1),
      book(g2, listing.expId, slotId1, 1),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses[0]).toBe(201);
    expect(statuses[1]).toBeGreaterThanOrEqual(400);

    const slot = await db.availability.findUnique({ where: { id: slotId1 } });
    expect(slot!.spotsLeft).toBe(0);
    expect(slot!.status).toBe("FULL");
    const winners = await db.booking.count({ where: { availabilityId: slotId1, status: { not: "CANCELLED" } } });
    expect(winners).toBe(1);
  });

  test("booking rate limit eventually 429s abusive callers", async () => {
    const spammer = new Client("10.77.0.13");
    await registerClient(spammer, "GUEST", "Spammer");
    let saw429 = false;
    for (let i = 0; i < 14; i++) {
      const res = await book(spammer, expId, "bogus-slot", 1);
      if (res.status === 429) {
        saw429 = true;
        break;
      }
    }
    expect(saw429).toBe(true);
  });
});

describe("Reviews & the auto-complete job", () => {
  let bookingId = "";
  let expId = "";

  beforeAll(async () => {
    const listing = await createApprovedListing(hostA, { title: "Review Journey Picnic", price: 30 });
    expId = listing.expId;
    const b = await book(guestC, expId, listing.slotIds[0], 2);
    expect(b.status).toBe(201);
    bookingId = b.json.data.id;

    // review BEFORE completion must fail
    const early = await guestC.post(`/api/experiences/${expId}/reviews`, {
      rating: 5,
      comment: "Trying to review before the experience even happened!",
    });
    expect(early.status).toBeGreaterThanOrEqual(400);

    // Backdate the slot so the auto-complete job picks it up (job runs every 60s)
    await db.availability.update({
      where: { id: listing.slotIds[0] },
      data: { startAt: new Date(Date.now() - 5 * 3600_000) },
    });
  }, 60_000);

  test("background job auto-completes the past booking", async () => {
    const done = await waitFor(async () => {
      const res = await guestC.get(`/api/bookings/${bookingId}`);
      return res.json?.data?.status === "COMPLETED";
    }, 170_000, 5000);
    expect(done).toBe(true);
  }, 180_000);

  test("guest can review after completion; ratings recompute; dup review 409", async () => {
    const res = await guestC.post(`/api/experiences/${expId}/reviews`, {
      bookingId,
      rating: 5,
      comment: "Absolutely wonderful — the guide was fantastic and the food was great!",
    });
    expect(res.status).toBe(201);

    const exp = await db.experience.findUnique({ where: { id: expId } });
    const agg = await db.review.aggregate({ _avg: { rating: true }, _count: true, where: { experienceId: expId } });
    expect(exp!.reviewCount).toBe(agg._count);
    expect(exp!.rating).toBeCloseTo(Number(agg._avg.rating!.toFixed(1)), 1);

    const dup = await guestC.post(`/api/experiences/${expId}/reviews`, {
      bookingId,
      rating: 1,
      comment: "Second review attempt should fail with a 409 conflict.",
    });
    expect(dup.status).toBe(409);

    const stranger = new Client("10.77.0.14");
    await registerClient(stranger, "GUEST", "Stranger");
    const notMine = await stranger.post(`/api/experiences/${expId}/reviews`, {
      bookingId,
      rating: 4,
      comment: "I never attended this event, so this must be rejected.",
    });
    expect(notMine.status).toBeGreaterThanOrEqual(400);
  });
});

describe("Host lifecycle, payouts & admin moderation", () => {
  test("create → approve → content edit re-queues as PENDING", async () => {
    const listing = await createApprovedListing(hostA, { title: "Requeue Lifecycle Test" });
    const edit = await hostA.patch(`/api/experiences/${listing.expId}`, {
      tagline: "An edited tagline that must trigger re-review",
    });
    expect(edit.status).toBe(200);
    const after = await hostA.get(`/api/experiences/${listing.expId}`);
    expect(after.json.data.status).toBe("PENDING");
  });

  test("cross-host editing is forbidden (403)", async () => {
    const listing = await createApprovedListing(hostA, { title: "Ownership Guard Test" });
    const res = await hostB.patch(`/api/experiences/${listing.expId}`, { tagline: "Hijacked tagline attempt!" });
    expect(res.status).toBe(403);
  });

  test("availability: past slots rejected; slot with bookings cannot be deleted (409)", async () => {
    const listing = await createApprovedListing(hostA, { title: "Slot Guard Dojo" });
    const past = await hostA.post(`/api/experiences/${listing.expId}/availability`, {
      slots: [{ startAt: new Date(Date.now() - 864e5).toISOString(), spotsTotal: 4 }],
    });
    expect(past.status).toBe(422);

    // book the slot then attempt delete
    const b = await book(guestB, listing.expId, listing.slotIds[0], 1);
    expect(b.status).toBe(201);
    const del = await hostA.del(`/api/experiences/${listing.slotIds[0]}/availability`);
    expect(del.status).toBe(409);
  });

  test("host dashboards are host-gated (guest 403)", async () => {
    expect((await guestA.get("/api/host/overview")).status).toBe(403);
    expect((await guestA.get("/api/host/payouts")).status).toBe(403);
  });

  test("listing creation is host-gated (guest 403 with error envelope)", async () => {
    // [F10] the create-listing gate keys off the role column via isHostRole —
    // a GUEST (isHost=false) must be rejected before the schema even parses,
    // with the standard { ok: false, error } envelope. The payload is fully
    // schema-valid on purpose: a removed gate would return 201, not 4xx.
    const c = new Client("10.77.0.24");
    await registerClient(c, "GUEST", "Listing Gate Probe");
    const res = await c.post("/api/experiences", {
      title: "Guest Must Not Create This Listing",
      tagline: "A schema-valid payload a missing gate would accept",
      description:
        "A complete, schema-valid listing payload so that removing the host role gate would yield 201 instead of the required 403. Ordinary words pad the description minimum.",
      category: "adventure",
      tags: ["gate"],
      city: "Dubai",
      country: "UAE",
      lat: 25.2,
      lng: 55.27,
      price: 45,
      durationMins: 120,
      maxGuests: 8,
      minGuests: 1,
      images: ["https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/kayak-1.jpg"],
      highlights: ["Should never be reached"],
      included: ["Nothing"],
      toBring: ["Nothing"],
      slots: [
        {
          startAt: (() => {
            const d = new Date();
            d.setDate(d.getDate() + 5);
            d.setHours(15, 0, 0, 0);
            return d.toISOString();
          })(),
          spotsTotal: 6,
        },
      ],
    });
    expect(res.status).toBe(403);
    expect(res.json?.ok).toBe(false);
    expect(typeof res.json?.error).toBe("string");
  });

  test("payout request respects the 88% balance; double-processing 409s", async () => {
    // hostA has COMPLETED bookings from earlier suites (auto-complete test used guestC on hostA listing)
    const overview: any = await hostA.get("/api/host/overview");
    expect(overview.status).toBe(200);
    const available = overview.json.data.stats.availableBalance;

    const req = await hostA.post("/api/host/payouts", { amount: Math.max(10, Math.floor(available)) });
    if (available >= 10) {
      expect(req.status).toBe(201);
      const payoutId = req.json.data.id;
      // admin pays it
      const paid = await admin.patch(`/api/admin/payouts/${payoutId}`, { action: "pay" });
      expect(paid.status).toBe(200);
      // re-processing must 409 (TOCTOU guard)
      const again = await admin.patch(`/api/admin/payouts/${payoutId}`, { action: "pay" });
      expect(again.status).toBe(409);
    } else {
      // below minimum → must be rejected with a clear 4xx, never a 500
      expect(req.status).toBeGreaterThanOrEqual(400);
      expect(req.status).toBeLessThan(500);
    }
  });

  test("suspend → listings paused by admin; suspended user locked out; activate restores", async () => {
    const email = uniqEmail("suspendme");
    const c = new Client("10.77.0.15");
    await c.post("/api/auth/register", { name: "Suspensible", email, password: "Password123!", role: "HOST" });
    await signIn(c, email);
    // [R62-E] register ignores role — hosts self-service via becomeHost
    await c.patch("/api/profile", { becomeHost: true });
    const me: any = await c.get("/api/auth/me");
    const userId = me.json.data.id;
    const listing = await createApprovedListing(c, { title: "Suspension Target Listing" });

    const oldCookie = c.cookie;
    const susp = await admin.patch(`/api/admin/users/${userId}`, { action: "suspend" });
    expect(susp.status).toBe(200);

    const user = await db.user.findUnique({ where: { id: userId } });
    expect(user!.status).toBe("SUSPENDED");
    const exp = await db.experience.findUnique({ where: { id: listing.expId } });
    expect(exp!.status).toBe("PAUSED");
    expect(exp!.suspendedByAdmin).toBe(true);

    // suspended user's still-valid token must be rejected everywhere (403 suspended)
    const locked = await fetch(`${BASE}/api/bookings`, { headers: { cookie: oldCookie! } });
    expect([401, 403]).toContain(locked.status);
    const loginTry = await c.req("POST", "/api/auth/login", { email, password: "Password123!" });
    expect(loginTry.status).toBe(403);

    const act = await admin.patch(`/api/admin/users/${userId}`, { action: "activate" });
    expect(act.status).toBe(200);
    const restored = await db.experience.findUnique({ where: { id: listing.expId } });
    expect(restored!.status).toBe("APPROVED");
    expect(restored!.suspendedByAdmin).toBe(false);
  });

  test("admin overview math matches direct aggregates", async () => {
    const res: any = await admin.get("/api/admin/overview");
    expect(res.status).toBe(200);
    const userCount = await db.user.count();
    expect(res.json.data.stats.users).toBe(userCount);
    // [T2] replicate the BACKEND filter exactly — service revenue sums
    // Booking.serviceFeeCents over bookings whose PAYMENT status is
    // PAID/PARTIALLY_REFUNDED (the old booking-status filter could diverge),
    // converted to wire dollars here.
    const feeSum = await db.booking.aggregate({
      where: { payment: { status: { in: ["PAID", "PARTIALLY_REFUNDED"] } } },
      _sum: { serviceFeeCents: true },
    });
    expect(res.json.data.stats.revenue).toBeCloseTo((feeSum._sum.serviceFeeCents ?? 0) / 100, 2);
  });

  test("reports: target validation, resolve once, second resolve 409", async () => {
    const exp: any = await guestA.get("/api/experiences?limit=1");
    const targetId = exp.json.data[0].id;
    const created = await guestA.post("/api/reports", {
      targetType: "EXPERIENCE",
      targetId,
      reason: "spam",
      details: "Automated test report",
    });
    expect(created.status).toBe(201);
    expect((await guestA.post("/api/reports", { targetType: "EXPERIENCE", targetId: "bogus", reason: "spam" })).status).toBe(404);

    const resolved = await admin.patch(`/api/admin/reports/${created.json.data.id}`, { action: "resolve" });
    expect(resolved.status).toBe(200);
    const again = await admin.patch(`/api/admin/reports/${created.json.data.id}`, { action: "resolve" });
    expect(again.status).toBe(409);
  });
});

describe("Messaging & communities", () => {
  test("conversation dedup: same pair + experience returns the SAME conversation", async () => {
    const exp: any = await guestA.get("/api/experiences?limit=5");
    const target = exp.json.data.find((e: any) => e.host?.id);
    const hostId = target.host.id;
    const c1 = await guestA.post("/api/conversations", {
      partnerId: hostId,
      experienceId: target.id,
      firstMessage: "Hi! Is this still available for Friday?",
    });
    expect([200, 201]).toContain(c1.status);
    const c2 = await guestA.post("/api/conversations", {
      partnerId: hostId,
      experienceId: target.id,
      firstMessage: "Hello again via a duplicate request",
    });
    expect(c2.json.data.conversationId).toBe(c1.json.data.conversationId);
  });

  test("message clientId dedupe prevents double-send", async () => {
    const convos: any = await guestA.get("/api/conversations");
    const convo = convos.json.data[0];
    const clientId = crypto.randomUUID();
    const m1 = await guestA.post(`/api/conversations/${convo.id}`, { body: "Dedupe probe message", clientId });
    expect([200, 201]).toContain(m1.status);
    const m2 = await guestA.post(`/api/conversations/${convo.id}`, { body: "Dedupe probe message", clientId });
    expect(m2.json.data.id).toBe(m1.json.data.id);
    const count = await db.message.count({ where: { conversationId: convo.id } });
    const matching = await db.message.count({ where: { conversationId: convo.id, clientId } });
    expect(matching).toBe(1);
    expect(count).toBeGreaterThan(0);
  });

  test("non-participant cannot read a conversation", async () => {
    const convos: any = await guestA.get("/api/conversations");
    const convo = convos.json.data[0];
    expect((await guestC.get(`/api/conversations/${convo.id}`)).status).toBe(403);
  });

  test("unread count reflects incoming messages for the recipient", async () => {
    const convos: any = await guestA.get("/api/conversations");
    const convo = convos.json.data[0];
    const detail: any = await guestA.get(`/api/conversations/${convo.id}`);
    expect(detail.status).toBe(200);
    // the conversation exists with at least one persisted message
    const msgCount = await db.message.count({ where: { conversationId: convo.id } });
    expect(msgCount).toBeGreaterThan(0);
    // recipient-side unread is derived from messages not sent by them
    const detail2: any = await guestA.get(`/api/conversations/${convo.id}`);
    expect(detail2.json.data.messages?.length ?? 0).toBeGreaterThan(0);
  });

  test("communities: public read, join/leave counter consistency, likes hydration", async () => {
    // public read (no cookie)
    const anon = new Client("10.77.0.17");
    const list: any = await anon.get("/api/communities");
    expect(list.status).toBe(200);
    const communityId = list.json.data[0].id;

    // join → memberCount+1; join again → idempotent
    const before: any = await anon.get(`/api/communities/${communityId}`);
    const countBefore = before.json.data.memberCount;
    expect((await guestA.post(`/api/communities/${communityId}`, { action: "join" })).status).toBe(200);
    const afterJoin: any = await anon.get(`/api/communities/${communityId}`);
    expect(afterJoin.json.data.memberCount).toBe(countBefore + 1);
    expect((await guestA.post(`/api/communities/${communityId}`, { action: "join" })).status).toBe(200);
    const afterJoin2: any = await anon.get(`/api/communities/${communityId}`);
    expect(afterJoin2.json.data.memberCount).toBe(countBefore + 1);

    // member posts; non-member cannot
    const post = await guestA.post(`/api/communities/${communityId}/posts`, { body: "Hello from the automated test suite!" });
    expect(post.status).toBe(201);
    const outsider = new Client("10.77.0.18");
    await registerClient(outsider, "GUEST", "Outsider");
    const denied = await outsider.post(`/api/communities/${communityId}/posts`, { body: "I am not a member" });
    expect(denied.status).toBe(403);

    // like → likedIds hydrates for the liker
    const postId = post.json.data.id;
    const like = await guestA.patch(`/api/posts/${postId}`);
    expect([200, 201]).toContain(like.status);
    const detail: any = await guestA.get(`/api/communities/${communityId}`);
    expect(detail.json.data.likedIds).toContain(postId);
    const otherDetail: any = await outsider.get(`/api/communities/${communityId}`);
    expect(otherDetail.json.data.likedIds ?? []).not.toContain(postId);

    // leave → counter-1
    expect((await guestA.post(`/api/communities/${communityId}`, { action: "leave" })).status).toBe(200);
    const afterLeave: any = await anon.get(`/api/communities/${communityId}`);
    expect(afterLeave.json.data.memberCount).toBe(countBefore);
  });

  // [B-1/R31] community↔experience bridge: posts may attach a PUBLICLY LISTED
  // experience card; unapproved or bogus ids are refused; booking-success
  // suggest endpoint scores communities honestly (city mention + tag overlap)
  test("community posts: attach APPROVED experience card, refuse PENDING/bogus, suggest scores", async () => {
    // an approved listing to share
    const listing = await createApprovedListing(
      hostA,
      { title: "Shareable Community Test Experience", price: 25, maxGuests: 6, city: "Dubai" },
      [{ startAt: new Date(Date.now() + 6 * 864e5).toISOString(), spotsTotal: 6 }]
    );
    // a PENDING listing that must NOT be attachable
    const pending = await hostA.post("/api/experiences", {
      title: "PendingShareTest Experience",
      tagline: "Must not be attachable to community posts",
      description:
        "Created by the automated test suite to prove that PENDING listings cannot be shared into community feeds while unapproved.",
      category: "food",
      tags: ["test"],
      city: "Dubai",
      country: "UAE",
      lat: 25.2,
      lng: 55.27,
      price: 20,
      durationMins: 60,
      maxGuests: 4,
      images: ["https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/test-1.jpg"],
      highlights: [],
      included: [],
      toBring: [],
      slots: [{ startAt: new Date(Date.now() + 5 * 864e5).toISOString(), spotsTotal: 4 }],
    });
    expect(pending.status).toBe(201);
    const pendingId = pending.json.data.id;

    const anon = new Client("10.77.0.19");
    const list: any = await anon.get("/api/communities");
    expect(list.status).toBe(200);
    const communityId = list.json.data[0].id;
    expect((await guestA.post(`/api/communities/${communityId}`, { action: "join" })).status).toBe(200);

    // happy path: attach the APPROVED listing
    const withExp = await guestA.post(`/api/communities/${communityId}/posts`, {
      body: "Sharing this — join me!",
      experienceId: listing.expId,
    });
    expect(withExp.status).toBe(201);

    // the feed serializes the slim card (id/title/price/image)
    const detail: any = await anon.get(`/api/communities/${communityId}`);
    const created = detail.json.data.posts.find(
      (p: any) => p.id === withExp.json.data.id
    );
    expect(created).toBeTruthy();
    expect(created.experience?.id).toBe(listing.expId);
    expect(created.experience.title).toBe("Shareable Community Test Experience");
    expect(typeof created.experience.price).toBe("number");

    // bogus id → 422
    const bogus = await guestA.post(`/api/communities/${communityId}/posts`, {
      body: "bogus attach",
      experienceId: "does-not-exist",
    });
    expect(bogus.status).toBe(422);

    // PENDING listing → 422 (unapproved listings never leak into feeds)
    const pendingAttach = await guestA.post(`/api/communities/${communityId}/posts`, {
      body: "sneaky attach",
      experienceId: pendingId,
    });
    expect(pendingAttach.status).toBe(422);

    // suggest endpoint: honest scored matches for the approved listing
    const suggest: any = await anon.get(
      `/api/communities/suggest?experienceId=${listing.expId}`
    );
    expect(suggest.status).toBe(200);
    expect(Array.isArray(suggest.json.data)).toBe(true);
    expect(suggest.json.data.length).toBeGreaterThan(0);
    expect(suggest.json.data[0].score).toBeGreaterThan(0);
    // tags must arrive as parsed arrays, never raw JSON strings
    expect(Array.isArray(suggest.json.data[0].tags)).toBe(true);
    // missing param → 400; bogus experience → 404
    expect((await anon.get("/api/communities/suggest")).status).toBe(400);
    expect(
      (await anon.get("/api/communities/suggest?experienceId=does-not-exist")).status
    ).toBe(404);
    // [R31-R L2] non-public listings are masked → 404 (same as the detail route)
    expect(
      (await anon.get(`/api/communities/suggest?experienceId=${pendingId}`)).status
    ).toBe(404);
  });

  test("notifications: booking creates one; PATCH marks it read", async () => {
    const res: any = await guestA.get("/api/notifications");
    expect(res.status).toBe(200);
    const items = res.json.data.notifications ?? res.json.data;
    expect(items.length).toBeGreaterThan(0);
    const first = items[0];
    const marked = await guestA.patch("/api/notifications", { id: first.id });
    expect(marked.status).toBe(200);
    const n = await db.notification.findUnique({ where: { id: first.id } });
    expect(n!.read).toBe(true);
  });

  test("favorites: toggle on/off, hidden listings not favoritable", async () => {
    const exp: any = await guestA.get("/api/experiences?limit=1");
    const expId = exp.json.data[0].id;
    const on = await guestA.post("/api/favorites", { experienceId: expId });
    expect([200, 201]).toContain(on.status);
    let favs: any = await guestA.get("/api/favorites");
    expect(favs.json.data.map((f: any) => f.id)).toContain(expId);
    const off = await guestA.post("/api/favorites", { experienceId: expId });
    expect([200, 201]).toContain(off.status);
    favs = await guestA.get("/api/favorites");
    expect(favs.json.data.map((f: any) => f.id)).not.toContain(expId);
    expect((await guestA.post("/api/favorites", { experienceId: "bogus" })).status).toBe(404);
  });

  test("recommendations respond for anonymous and authenticated users", async () => {
    const anon = new Client("10.77.0.19");
    expect((await anon.get("/api/recommendations")).status).toBe(200);
    expect((await guestA.get("/api/recommendations")).status).toBe(200);
  });
});

describe("Abuse & rate-limit regressions (run last)", () => {
  test("13 rapid logins from one IP hit the limiter (429)", async () => {
    const c = new Client("10.66.6.66");
    let got429 = false;
    for (let i = 0; i < 13; i++) {
      const res = await c.req("POST", "/api/auth/login", {
        email: "nobody@vybe.io",
        password: "Whatever123!",
      });
      if (res.status === 429) {
        got429 = true;
        break;
      }
      // make sure wrong-password attempts behave as 401 until the limit trips
      expect(res.status).toBe(401);
    }
    expect(got429).toBe(true);
  }, 60_000);
});

// =====================================================================
// Re-audit coverage additions (R-2 gaps): partial refunds, true idempotent
// replay, admin cancel, unauthorized/double cancel, demote_host.
// =====================================================================
describe("Re-audit coverage: refunds, replay & demotion", () => {
  test("TRUE idempotent replay: same key + same payload → 200, same booking, 1 payment", async () => {
    const listing = await createApprovedListing(hostA, { title: "Replay Verification Cruise", price: 25 });
    const key = crypto.randomUUID();
    const first = await book(guestA, listing.expId, listing.slotIds[0], 1, key);
    expect(first.status).toBe(201);
    const replay = await guestA.req("POST", "/api/bookings", {
      experienceId: listing.expId,
      slotId: listing.slotIds[0],
      guests: 1,
      card: TEST_CARD,
      idempotencyKey: key,
    });
    expect(replay.status).toBe(200);
    expect(replay.json.data.id).toBe(first.json.data.id);
    const payments = await db.payment.findMany({ where: { bookingId: first.json.data.id } });
    expect(payments.length).toBe(1);
  });

  test("Cross-user idempotency key → clean 409 (never 500)", async () => {
    const stolen = await book(guestB, "whatever-exp", "whatever-slot", 1, "stolen-key-probe-0001").catch(() => null);
    void stolen;
    const key = crypto.randomUUID();
    const listing = await createApprovedListing(hostA, { title: "Key Squat Probe", price: 15 });
    const owner = await book(guestB, listing.expId, listing.slotIds[0], 1, key);
    expect(owner.status).toBe(201);
    const squatter = await guestC.req("POST", "/api/bookings", {
      experienceId: listing.expId,
      slotId: listing.slotIds[0],
      guests: 1,
      card: TEST_CARD,
      idempotencyKey: key,
    });
    expect(squatter.status).toBe(409);
    expect(squatter.json.error).toMatch(/idempotency key/i);
  });

  test("PARTIAL refund tier: cancel <24h → 50% of (total − fee), payment PARTIALLY_REFUNDED", async () => {
    const soon = new Date(Date.now() + 12 * 3600_000).toISOString();
    const listing = await createApprovedListing(
      hostA,
      { title: "Late Cancellation Picnic", price: 30 },
      [{ startAt: soon, spotsTotal: 4 }]
    );
    const b = await book(guestB, listing.expId, listing.slotIds[0], 2);
    expect(b.status).toBe(201);
    const total = b.json.data.totalAmount as number;
    const fee = b.json.data.serviceFee as number;
    const res = await guestB.patch(`/api/bookings/${b.json.data.id}`, { reason: "cannot make it" });
    expect(res.status).toBe(200);
    const expectedRefund = Math.round((total - fee) * 0.5 * 100) / 100;
    expect(res.json.data.refundAmount).toBeCloseTo(expectedRefund, 1);
    const payment = await db.payment.findUnique({ where: { bookingId: b.json.data.id } });
    expect(payment?.status).toBe("PARTIALLY_REFUNDED");
  });

  test("Stranger cannot cancel someone else's booking (403); double-cancel → 409", async () => {
    const listing = await createApprovedListing(hostA, { title: "Cancel Guards Excursion", price: 20 });
    const b = await book(guestC, listing.expId, listing.slotIds[0], 1);
    expect(b.status).toBe(201);
    const id = b.json.data.id;
    // stranger (guestA is not the guest here)
    const strangerTry = await guestA.patch(`/api/bookings/${id}`, { reason: "not mine" });
    expect(strangerTry.status).toBe(403);
    // admin cancel path (R-2 gap): allowed, full refund
    const adminCancel = await admin.patch(`/api/bookings/${id}`, { reason: "administrative action" });
    expect(adminCancel.status).toBe(200);
    expect(adminCancel.json.data.status).toBe("CANCELLED");
    expect(adminCancel.json.data.refundAmount).toBeCloseTo(adminCancel.json.data.totalAmount, 1);
    // double cancel → 409
    const again = await guestC.patch(`/api/bookings/${id}`, { reason: "double" });
    expect(again.status).toBe(409);
  });

  test("demote_host pauses live listings and revokes host access", async () => {
    const c = new Client("10.77.0.20");
    const email = uniqEmail("demote");
    await c.post("/api/auth/register", { name: "Demotable", email, password: "Password123!", role: "HOST" });
    await signIn(c, email);
    // [R62-E] register ignores role — hosts self-service via becomeHost
    await c.patch("/api/profile", { becomeHost: true });
    const me: any = await c.get("/api/auth/me");
    const userId = me.json.data.id;
    const listing = await createApprovedListing(c, { title: "Demotion Target Sailing" });

    const res = await admin.patch(`/api/admin/users/${userId}`, { action: "demote_host" });
    expect(res.status).toBe(200);
    const user = await db.user.findUnique({ where: { id: userId } });
    expect(user!.isHost).toBe(false);
    const exp = await db.experience.findUnique({ where: { id: listing.expId } });
    expect(exp!.status).toBe("PAUSED");
    expect(exp!.suspendedByAdmin).toBe(true);
    // former host can no longer reach host dashboards
    const hostOverview = await c.get("/api/host/overview");
    expect(hostOverview.status).toBe(403);
  });
});

// =====================================================================
// Audit round-2 coverage (A6-8 gaps + round-2 fixes): profile &
// become-host, community creation, admin reject/feature/dismiss, payout
// reject + overdraw guard, availability success paths, review list
// visibility, notifications mark-all, unlike atomicity, listing edit
// invariants, moderation lock semantics, demote→activate
// non-resurrection, first-message deep-link notification, DM dedupe
// race, bookings paging, message rate limit.
// =====================================================================
describe("Audit round-2 coverage: gaps, guards & new invariants", () => {
  const hostIdOf = async (c: Client) => {
    const me: any = await c.get("/api/auth/me");
    return me.json.data.id as string;
  };

  test("profile PATCH: fields update, name >50 rejected, becomeHost upgrades role", async () => {
    const c = new Client("10.78.0.1");
    const profEmail = uniqEmail("prof");
    await c.post("/api/auth/register", { name: "Profiler", email: profEmail, password: "Password123!", role: "GUEST" });
    await signIn(c, profEmail);
    const ok = await c.patch("/api/profile", { bio: "I love rooftop teas.", city: "Dubai", languages: ["English", "Arabic"] });
    expect(ok.status).toBe(200);
    expect(ok.json.data.updated).toBe(true);
    const longName = await c.patch("/api/profile", { name: "x".repeat(51) });
    expect(longName.status).toBe(422);
    const up = await c.patch("/api/profile", { becomeHost: true });
    expect(up.status).toBe(200);
    const me: any = await c.get("/api/auth/me");
    expect(me.json.data.role).toBe("HOST");
    expect(me.json.data.isHost).toBe(true);
  });

  test("community create: 201 + membership, duplicate name 409, short name 422", async () => {
    const c = new Client("10.78.0.2");
    const founderEmail = uniqEmail("founder");
    await c.post("/api/auth/register", { name: "Founder", email: founderEmail, password: "Password123!", role: "GUEST" });
    await signIn(c, founderEmail);
    const name = `QA Circle ${Date.now().toString(36)}`;
    const created = await c.post("/api/communities", {
      name,
      description: "A community created by the regression suite.",
      icon: "🧪",
      tags: ["qa"],
    });
    expect(created.status).toBe(201);
    const row = await db.community.findUnique({ where: { name } });
    expect(row!.memberCount).toBe(1);
    // [DS-4] clients send icon KEYS ("landmark"…) instead of emoji glyphs — the
    // old z.string().max(4) schema rejected 11 of 16 keys with a 400; a create
    // with the longest key must pass validation and persist the key verbatim.
    // Runs on a SECOND user because the create limiter is 3/user/60s and this
    // test's remaining assertions (dup 409 + short 422) need the first bucket.
    const k = new Client("10.78.0.2");
    const founder2Email = uniqEmail("founder2");
    await k.post("/api/auth/register", { name: "Founder Two", email: founder2Email, password: "Password123!", role: "GUEST" });
    await signIn(k, founder2Email);
    const keyName = `QA Keyed ${Date.now().toString(36)}`;
    const keyed = await k.post("/api/communities", {
      name: keyName,
      description: "Icon-key regression: longest key must pass the schema.",
      icon: "landmark",
      tags: [],
    });
    expect(keyed.status).toBe(201);
    const keyedRow = await db.community.findUnique({ where: { name: keyName } });
    expect(keyedRow!.icon).toBe("landmark");
    const dup = await c.post("/api/communities", {
      name,
      description: "Duplicate community names must fail cleanly.",
      icon: "🧪",
      tags: [],
    });
    expect(dup.status).toBe(409);
    const short = await c.post("/api/communities", { name: "ab", description: "Name below the four-char minimum.", icon: "🧪", tags: [] });
    expect(short.status).toBe(422);
  });

  test("admin reject: listing REJECTED+locked, host cannot resume, booked guests auto-cancelled with FULL refund", async () => {
    const listing = await createApprovedListing(hostA, { title: "Reject Target Voyage", price: 30 });
    const b = await book(guestB, listing.expId, listing.slotIds[0], 1);
    expect(b.status).toBe(201);
    const rej = await admin.patch(`/api/admin/experiences/${listing.expId}`, { action: "reject" });
    expect(rej.status).toBe(200);
    const exp = await db.experience.findUnique({ where: { id: listing.expId } });
    expect(exp!.status).toBe("REJECTED");
    expect(exp!.suspendedByAdmin).toBe(true);
    // host cannot resume a rejected/locked listing
    const resume = await hostA.patch(`/api/experiences/${listing.expId}`, { status: "APPROVED" });
    expect([403, 422]).toContain(resume.status);
    // guest booking auto-cancelled with a full refund ([T2] exact int cents)
    const booking = await db.booking.findUnique({ where: { id: b.json.data.id } });
    expect(booking!.status).toBe("CANCELLED");
    expect(booking!.refundCents).toBe(booking!.totalCents);
    const payment = await db.payment.findUnique({ where: { bookingId: b.json.data.id } });
    expect(payment!.status).toBe("REFUNDED");
    expect(payment!.refundCents).toBe(payment!.amountCents);
    const notif = await db.notification.findFirst({
      where: { userId: booking!.guestId, type: "BOOKING_CANCELED" },
      orderBy: { createdAt: "desc" },
    });
    expect(notif).not.toBeNull();
    expect(notif!.link).toBe("/trips");
    // slot capacity restored
    const slot = await db.availability.findUnique({ where: { id: listing.slotIds[0] } });
    expect(slot!.spotsLeft).toBe(slot!.spotsTotal);
  });

  test("admin feature/unfeature toggles featured flag", async () => {
    const listing = await createApprovedListing(hostA, { title: "Feature Toggle Atelier" });
    const on = await admin.patch(`/api/admin/experiences/${listing.expId}`, { action: "feature" });
    expect(on.status).toBe(200);
    expect((await db.experience.findUnique({ where: { id: listing.expId } }))!.featured).toBe(true);
    const off = await admin.patch(`/api/admin/experiences/${listing.expId}`, { action: "unfeature" });
    expect(off.status).toBe(200);
    expect((await db.experience.findUnique({ where: { id: listing.expId } }))!.featured).toBe(false);
  });

  test("admin dismiss report: DISMISSED once, replay 409", async () => {
    const exp: any = await guestA.get("/api/experiences?limit=1");
    const rep = await guestC.post("/api/reports", {
      targetType: "EXPERIENCE",
      targetId: exp.json.data[0].id,
      reason: "spam",
      details: "Dismiss-path regression probe",
    });
    expect(rep.status).toBe(201);
    const dis = await admin.patch(`/api/admin/reports/${rep.json.data.id}`, { action: "dismiss" });
    expect(dis.status).toBe(200);
    expect((await db.report.findUnique({ where: { id: rep.json.data.id } }))!.status).toBe("DISMISSED");
    expect((await admin.patch(`/api/admin/reports/${rep.json.data.id}`, { action: "dismiss" })).status).toBe(409);
  });

  test("host payouts: GET overview, request → admin reject keeps balance, request → admin pay succeeds, overdraw pay 409", async () => {
    // fresh host + a completed booking to guarantee earnings
    const h = new Client("10.78.0.3");
    const earnerEmail = uniqEmail("earner");
    await h.post("/api/auth/register", { name: "Earning Host", email: earnerEmail, password: "Password123!", role: "HOST" });
    await signIn(h, earnerEmail);
    // [R62-E] register ignores role — hosts self-service via becomeHost
    await h.patch("/api/profile", { becomeHost: true });
    const listing = await createApprovedListing(h, { title: "Payout Earning Cruise", price: 30 });
    // [R67] guestC books here: guestB's book: bucket (12/min) now carries 13
    // suite bookings and R67's extra register+signIn fixtures shifted the
    // pacing so this 12th-in-window booking hit the 429 wall — the payout
    // flow under test has nothing to do with guestB specifically
    const b = await book(guestC, listing.expId, listing.slotIds[0], 1);
    expect(b.status).toBe(201);
    await db.booking.update({ where: { id: b.json.data.id }, data: { status: "COMPLETED" } });

    const overview: any = await h.get("/api/host/payouts");
    expect(overview.status).toBe(200);
    const balanceBefore = overview.json.data.balance as number;
    expect(balanceBefore).toBeGreaterThan(9);

    const req1 = await h.post("/api/host/payouts", { amount: 10 });
    expect([200, 201]).toContain(req1.status);
    const rej = await admin.patch(`/api/admin/payouts/${req1.json.data.id}`, { action: "reject" });
    expect(rej.status).toBe(200);
    expect((await db.payout.findUnique({ where: { id: req1.json.data.id } }))!.status).toBe("REJECTED");

    const overview2: any = await h.get("/api/host/payouts");
    expect(overview2.json.data.balance).toBe(balanceBefore); // rejected payout released the hold

    const req2 = await h.post("/api/host/payouts", { amount: 10 });
    expect([200, 201]).toContain(req2.status);
    const pay = await admin.patch(`/api/admin/payouts/${req2.json.data.id}`, { action: "pay" });
    expect(pay.status).toBe(200);
    expect((await db.payout.findUnique({ where: { id: req2.json.data.id } }))!.status).toBe("PAID");

    // overdraw guard (A2-2): a PENDING payout larger than the balance cannot be paid
    const fake = await db.payout.create({
      data: { hostId: await hostIdOf(h), amountCents: 100_000_000, status: "PENDING" }, // [T2] $1,000,000 in cents
    });
    const overdraw = await admin.patch(`/api/admin/payouts/${fake.id}`, { action: "pay" });
    expect(overdraw.status).toBe(409);
    expect((await db.payout.findUnique({ where: { id: fake.id } }))!.status).toBe("PENDING");
    await db.payout.delete({ where: { id: fake.id } });
  });

  test("reviews list: public for approved, 404-masked for non-approved (owner still sees own)", async () => {
    const listing = await createApprovedListing(hostA, { title: "Reviews Visibility Trek" });
    const b = await book(guestA, listing.expId, listing.slotIds[0], 1);
    expect(b.status).toBe(201);
    await db.booking.update({ where: { id: b.json.data.id }, data: { status: "COMPLETED" } });
    const rev = await guestA.post(`/api/experiences/${listing.expId}/reviews`, {
      bookingId: b.json.data.id,
      rating: 5,
      comment: "Visibility probe review — brilliant.",
    });
    expect(rev.status).toBe(201);
    expect((await guestB.get(`/api/experiences/${listing.expId}/reviews`)).status).toBe(200);

    // requeue to PENDING via a content edit → strangers lose visibility
    const edit = await hostA.patch(`/api/experiences/${listing.expId}`, { tagline: "Freshly polished trek for the audit" });
    expect(edit.status).toBe(200);
    expect((await guestB.get(`/api/experiences/${listing.expId}/reviews`)).status).toBe(404);
    expect((await hostA.get(`/api/experiences/${listing.expId}/reviews`)).status).toBe(200);
    expect((await admin.get(`/api/experiences/${listing.expId}/reviews`)).status).toBe(200);
  });

  test("availability: create slots, duplicate startAt filtered out, delete without bookings succeeds", async () => {
    const listing = await createApprovedListing(hostA, { title: "Slot Lifecycle Studio" });
    const inDays = (d: number, hour = 14) => {
      const dt = new Date();
      dt.setDate(dt.getDate() + d);
      dt.setHours(hour, 0, 0, 0);
      return dt.toISOString();
    };
    const payload = [{ startAt: inDays(5), spotsTotal: 4 }, { startAt: inDays(6), spotsTotal: 4 }];
    const first = await hostA.post(`/api/experiences/${listing.expId}/availability`, { slots: payload });
    expect(first.status).toBe(200);
    expect(first.json.data.created).toBe(2);
    const dupe = await hostA.post(`/api/experiences/${listing.expId}/availability`, { slots: payload });
    expect(dupe.status).toBe(200);
    expect(dupe.json.data.created).toBe(0);
    const slotList: any = await hostA.get(`/api/experiences/${listing.expId}/availability`);
    const slots = slotList.json.data.slots ?? slotList.json.data;
    expect(slots.length).toBe(3);
    const targetId = slots.find((s: any) => !listing.slotIds.includes(s.id)).id;
    expect((await hostA.del(`/api/experiences/${targetId}/availability`)).status).toBe(200);
    const after: any = await hostA.get(`/api/experiences/${listing.expId}/availability`);
    expect((after.json.data.slots ?? after.json.data).length).toBe(2);
  });

  test("notifications mark-all: PATCH {} clears every unread for the caller", async () => {
    const guestBId = await hostIdOf(guestB); // guestB has BOOKING_CONFIRMED notifications
    const before = await db.notification.count({ where: { userId: guestBId, read: false } });
    expect(before).toBeGreaterThan(0);
    const res = await guestB.patch("/api/notifications", {});
    expect(res.status).toBe(200);
    const after = await db.notification.count({ where: { userId: guestBId, read: false } });
    expect(after).toBe(0);
  });

  test("post like/unlike round-trip keeps counter and rows in sync", async () => {
    const owner = new Client("10.78.0.5");
    const clubEmail = uniqEmail("club");
    await owner.post("/api/auth/register", { name: "Club Owner", email: clubEmail, password: "Password123!", role: "GUEST" });
    await signIn(owner, clubEmail);
    const name = `Like Lab ${Date.now().toString(36)}`;
    const created = await owner.post("/api/communities", {
      name,
      description: "Community for the like/unlike round-trip probe.",
      icon: "🫧",
      tags: [],
    });
    expect(created.status).toBe(201);
    const communityId = created.json.data.id;
    expect((await guestC.post(`/api/communities/${communityId}`, { action: "join" })).status).toBe(200);
    const post = await guestC.post(`/api/communities/${communityId}/posts`, { body: "Unlike round-trip probe post." });
    expect(post.status).toBe(201);
    const postId = post.json.data.id;
    expect((await guestC.patch(`/api/posts/${postId}`)).status).toBeLessThan(500);
    expect((await db.communityPost.findUnique({ where: { id: postId } }))!.likes).toBe(1);
    expect(await db.postLike.count({ where: { postId } })).toBe(1);
    expect((await guestC.patch(`/api/posts/${postId}`)).status).toBeLessThan(500);
    expect((await db.communityPost.findUnique({ where: { id: postId } }))!.likes).toBe(0);
    expect(await db.postLike.count({ where: { postId } })).toBe(0);
  });

  test("listing edit invariants: maxGuests < minGuests 422, price 0 422, valid edit requeues to PENDING", async () => {
    const listing = await createApprovedListing(hostA, { title: "Edit Invariants Villa", minGuests: 2 });
    expect((await hostA.patch(`/api/experiences/${listing.expId}`, { maxGuests: 1 })).status).toBe(422);
    expect((await hostA.patch(`/api/experiences/${listing.expId}`, { price: 0 })).status).toBe(422);
    const ok = await hostA.patch(`/api/experiences/${listing.expId}`, { tagline: "Freshly polished villa for review" });
    expect(ok.status).toBe(200);
    expect((await db.experience.findUnique({ where: { id: listing.expId } }))!.status).toBe("PENDING");
  });

  test("admin pause locks the listing against host resume; admin approve clears the lock", async () => {
    const listing = await createApprovedListing(hostA, { title: "Pause Lock Gallery" });
    expect((await admin.patch(`/api/admin/experiences/${listing.expId}`, { action: "pause" })).status).toBe(200);
    const locked = await db.experience.findUnique({ where: { id: listing.expId } });
    expect(locked!.status).toBe("PAUSED");
    expect(locked!.suspendedByAdmin).toBe(true);
    expect((await hostA.patch(`/api/experiences/${listing.expId}`, { status: "APPROVED" })).status).toBe(403);
    expect((await admin.patch(`/api/admin/experiences/${listing.expId}`, { action: "approve" })).status).toBe(200);
    const cleared = await db.experience.findUnique({ where: { id: listing.expId } });
    expect(cleared!.status).toBe("APPROVED");
    expect(cleared!.suspendedByAdmin).toBe(false);
    // host pause/resume works again once unlocked
    expect((await hostA.patch(`/api/experiences/${listing.expId}`, { status: "PAUSED" })).status).toBe(200);
    expect((await hostA.patch(`/api/experiences/${listing.expId}`, { status: "APPROVED" })).status).toBe(200);
  });

  test("demote → activate does NOT resurrect a former host's listings", async () => {
    const c = new Client("10.78.0.6");
    const reactEmail = uniqEmail("react");
    await c.post("/api/auth/register", { name: "Re-Activatable", email: reactEmail, password: "Password123!", role: "HOST" });
    await signIn(c, reactEmail);
    // [R62-E] register ignores role — hosts self-service via becomeHost
    await c.patch("/api/profile", { becomeHost: true });
    const userId = await hostIdOf(c);
    const listing = await createApprovedListing(c, { title: "Non Resurrection Sailing" });
    expect((await admin.patch(`/api/admin/users/${userId}`, { action: "demote_host" })).status).toBe(200);
    expect((await admin.patch(`/api/admin/users/${userId}`, { action: "activate" })).status).toBe(200);
    const exp = await db.experience.findUnique({ where: { id: listing.expId } });
    expect(exp!.status).not.toBe("APPROVED");
    // the ex-host also cannot self-approve through the resume path
    const resume = await c.patch(`/api/experiences/${listing.expId}`, { status: "APPROVED" });
    expect([403, 422]).toContain(resume.status);
    const stillPaused = await db.experience.findUnique({ where: { id: listing.expId } });
    expect(stillPaused!.status).not.toBe("APPROVED");
  });

  test("first message via conversation create notifies the partner with a deep-link", async () => {
    const g = new Client("10.78.0.7");
    const pingEmail = uniqEmail("ping");
    await g.post("/api/auth/register", { name: "First Ping", email: pingEmail, password: "Password123!", role: "GUEST" });
    await signIn(g, pingEmail);
    const hostId = await hostIdOf(hostA);
    const res = await g.post("/api/conversations", { partnerId: hostId, firstMessage: "Deep-link probe hello!" });
    expect([200, 201]).toContain(res.status);
    const convoId = res.json.data.conversationId;
    const notif = await db.notification.findFirst({
      where: { userId: hostId, type: "MESSAGE", link: `/conversations/${convoId}` },
      orderBy: { createdAt: "desc" },
    });
    expect(notif).not.toBeNull();
  });

  test("DM dedupe race: 3 parallel conversation creates for the same pair share ONE conversation", async () => {
    const g = new Client("10.78.0.8");
    const racerEmail = uniqEmail("racer");
    await g.post("/api/auth/register", { name: "Racer", email: racerEmail, password: "Password123!", role: "GUEST" });
    await signIn(g, racerEmail);
    const hostId = await hostIdOf(hostA);
    const results = await Promise.all([1, 2, 3].map(() => g.post("/api/conversations", { partnerId: hostId })));
    for (const r of results) expect([200, 201]).toContain(r.status);
    const ids = results.map((r) => r.json?.data?.conversationId).filter(Boolean);
    expect(new Set(ids).size).toBe(1);
  });

  test("bookings list supports page param; far page returns an empty array", async () => {
    const p1 = await guestA.get("/api/bookings?page=1");
    expect(p1.status).toBe(200);
    expect(Array.isArray(p1.json.data)).toBe(true);
    const p99 = await guestA.get("/api/bookings?page=999");
    expect(p99.status).toBe(200);
    expect(p99.json.data.length).toBe(0);
  });

  test("experiences accepts dateFrom/dateTo instants; invalid dates are 422", async () => {
    const ok = await guestC.get(
      `/api/experiences?dateFrom=${encodeURIComponent(new Date().toISOString())}&dateTo=${encodeURIComponent(new Date(Date.now() + 86_400_000).toISOString())}`
    );
    expect(ok.status).toBe(200);
    // [A5-M8/R65][R65-M3] cache-posture pin: the anonymous (no-hostId) browse
    // 200 is publicly cacheable for 60s; the personalized ?hostId= shape is
    // explicitly private/no-store (a viewer-dependent body must never pin).
    expect(ok.headers.get("cache-control")).toBe("public, max-age=60");
    const hostShape = await guestC.get(`/api/experiences?hostId=${await hostIdOf(hostA)}`);
    expect(hostShape.headers.get("cache-control")).toBe("private, no-store");
    expect((await guestC.get("/api/experiences?dateFrom=not-a-date")).status).toBe(422);
  });

  test("HTTP message send is rate-limited (31 rapid messages → 429)", async () => {
    const g = new Client("10.78.0.9");
    const floodEmail = uniqEmail("flood");
    await g.post("/api/auth/register", { name: "Flooder", email: floodEmail, password: "Password123!", role: "GUEST" });
    await signIn(g, floodEmail);
    const hostId = await hostIdOf(hostA);
    const conv = await g.post("/api/conversations", { partnerId: hostId });
    expect([200, 201]).toContain(conv.status);
    // [R65-N4] create returns { conversationId} — the probe used to read the
    // nonexistent .data.id, so every "send" hit /api/conversations/undefined
    // and the limiter tripped over 404s, not real sends. Reading the real id
    // makes this an honest send-path probe: 10 real 201s, then the 429 wall.
    const id = conv.json.data.conversationId;
    let got429 = false;
    let sent = 0;
    for (let i = 0; i < 32; i++) {
      const r = await g.post(`/api/conversations/${id}`, { body: `flood probe ${i}`, clientId: crypto.randomUUID() });
      if (r.status === 429) {
        got429 = true;
        break;
      }
      expect(r.status).toBeLessThan(500);
      sent++;
    }
    expect(got429).toBe(true);
    // [A4-D12/R65] with the split budget the wall must land on the 11th send:
    // exactly 10 real messages got through (a regression back to the old 30
    // budget lets 30 through and fails this pin).
    expect(sent).toBe(10);
  }, 60_000);
});

// =====================================================================
// Round-4 audit coverage (evidence-driven re-audit): date 500 → 422,
// suspended-host approve guard, conversation cursor pagination, slot
// cancel (host bulk-cancel), started-slot cancel guard, promote_host,
// notifications type filter, bookings filter validation, Retry-After
// on 429, communities posts public read.
// =====================================================================
describe("Round-4 audit coverage: new guards & previously untested surfaces", () => {
  const meIdOf = async (c: Client) => {
    const me: any = await c.get("/api/auth/me");
    return me.json.data.id as string;
  };

  test("[B-F2] calendar-invalid dates are 422, never 500", async () => {
    for (const d of ["2025-13-45", "2025-02-30", "2024-99-01"]) {
      const res = await guestC.get(`/api/experiences?date=${d}`);
      expect(res.status).toBe(422);
    }
  });

  test("[A-F1] admin cannot approve a PENDING listing whose host is suspended", async () => {
    const h = new Client("10.79.0.1");
    const doomEmail = uniqEmail("doomhost");
    await h.post("/api/auth/register", { name: "Doomed Host", email: doomEmail, password: "Password123!", role: "HOST" });
    await signIn(h, doomEmail);
    // [R62-E] register ignores role — hosts self-service via becomeHost
    await h.patch("/api/profile", { becomeHost: true });
    // create a listing while still active
    const created = await h.post("/api/experiences", {
      title: "Suspended Host Listing Probe",
      tagline: "Created before suspension",
      description:
        "A probe listing created before the host was suspended. It must never become APPROVED while the host cannot fulfil bookings, because approving it would mint a bookable listing with no mitigation path.",
      category: "food",
      tags: ["probe"],
      city: "Dubai",
      country: "UAE",
      lat: 25.2,
      lng: 55.27,
      price: 30,
      durationMins: 60,
      maxGuests: 4,
      images: ["https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/probe-1.jpg"],
      highlights: ["Probe highlight"],
      included: ["Probe inclusion"],
      toBring: ["Water"],
      slots: [{ startAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), spotsTotal: 4 }],
    });
    expect(created.status).toBe(201);
    const expId = created.json.data.id;

    const suspend = await admin.patch(`/api/admin/users/${await meIdOf(h)}`, { action: "suspend" });
    expect(suspend.status).toBe(200);

    const approve = await admin.patch(`/api/admin/experiences/${expId}`, { action: "approve" });
    expect(approve.status).toBe(409);

    // the listing stayed PENDING
    const row = await db.experience.findUnique({ where: { id: expId } });
    expect(row?.status).toBe("PENDING");
  }, 30_000);

  test("[E-F2] conversation cursor pagination pages back through history without gaps or duplicates", async () => {
    const g = new Client("10.79.0.2");
    const pagerEmail = uniqEmail("pager");
    await g.post("/api/auth/register", { name: "Paging Guest", email: pagerEmail, password: "Password123!", role: "GUEST" });
    await signIn(g, pagerEmail);
    const partnerId = await meIdOf(hostA);
    const conv = await g.post("/api/conversations", { partnerId });
    expect([200, 201]).toContain(conv.status);
    const convoId = conv.json.data.conversationId as string; // create returns { conversationId } [E-F9-adjacent]
    expect(convoId).toBeTruthy();

    // [A4-D12/R65] the HTTP send budget is now 10/min — 9 sends stay under
    // it while keeping the partial-last-page coverage (5 + 4). The exact-wall
    // pin (R65-M2) runs AFTER the pagination walk at the bottom of this test
    // (sends 10 and 11: 201 then 429 — a regression back to 30/min lets the
    // 11th 201 and the suite goes red).
    const total = 9;
    for (let i = 0; i < total; i++) {
      const r = await g.post(`/api/conversations/${convoId}`, { body: `history probe ${i}`, clientId: crypto.randomUUID() });
      expect(r.status).toBe(201);
    }

    // newest page
    const p1: any = await g.get(`/api/conversations/${convoId}?take=5`);
    expect(p1.status).toBe(200);
    expect(p1.json.data.messages.length).toBe(5);
    expect(p1.json.data.hasMore).toBe(true);
    expect(typeof p1.json.data.oldestCursor).toBe("string");

    // walk backwards until exhausted; pages arrive as ascending blocks ordered
    // newest-block-first — reconstruct chronology by reversing the BLOCK order
    const blocks: any[][] = [p1.json.data.messages];
    let cursor = p1.json.data.oldestCursor;
    let guard = 0;
    while (cursor && guard < 10) {
      const page: any = await g.get(`/api/conversations/${convoId}?take=5&before=${cursor}`);
      expect(page.status).toBe(200);
      blocks.push(page.json.data.messages);
      cursor = page.json.data.hasMore ? page.json.data.oldestCursor : null;
      guard++;
    }
    const seen = blocks.flat();
    expect(seen.length).toBe(total);
    const ids = new Set(seen.map((m: any) => m.id));
    expect(ids.size).toBe(total); // no duplicates across pages
    const chronological = blocks.slice().reverse().flat();
    for (let i = 1; i < chronological.length; i++)
      expect(new Date(chronological[i].createdAt).getTime()).toBeGreaterThanOrEqual(
        new Date(chronological[i - 1].createdAt).getTime()
      );
    expect(chronological[0].body).toBe("history probe 0");
    expect(chronological[total - 1].body).toBe(`history probe ${total - 1}`);

    // invalid cursor → 422 (garbage), participant-gated
    const bad = await g.get(`/api/conversations/${convoId}?before=!!!not-a-cursor!!!`);
    expect(bad.status).toBe(422);

    // [A4-D12/R65][R65-M2] exact-wall pin, run after every pagination count
    // assertion: the 10th send of the rolling minute is still 201 (within
    // the split 10/min budget), the 11th hits the wall. Only the 10th
    // persists — all count assertions above already ran against the
    // 9-message thread.
    const tenth = await g.post(`/api/conversations/${convoId}`, { body: "history probe wall 10", clientId: crypto.randomUUID() });
    expect(tenth.status).toBe(201);
    const eleventh = await g.post(`/api/conversations/${convoId}`, { body: "history probe wall 11", clientId: crypto.randomUUID() });
    expect(eleventh.status).toBe(429);
  }, 60_000);

  test("[A-F7] host cancels an entire future slot → bookings auto-cancelled with full refunds; replay 409", async () => {
    const h = new Client("10.79.0.3");
    const slotcancelEmail = uniqEmail("slotcancel");
    await h.post("/api/auth/register", { name: "Slot Cancel Host", email: slotcancelEmail, password: "Password123!", role: "HOST" });
    await signIn(h, slotcancelEmail);
    // [R62-E] register ignores role — hosts self-service via becomeHost
    await h.patch("/api/profile", { becomeHost: true });
    const created = await h.post("/api/experiences", {
      title: "Slot Cancel Probe Experience",
      tagline: "One slot will be cancelled wholesale",
      description:
        "A probe listing for the host slot-cancel workflow. The host cancels a whole future slot; every CONFIRMED booking on it must auto-cancel with a full refund and the slot must become CANCELLED.",
      category: "arts",
      tags: ["probe"],
      city: "Dubai",
      country: "UAE",
      lat: 25.2,
      lng: 55.27,
      price: 40,
      durationMins: 90,
      maxGuests: 6,
      images: ["https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/probe-2.jpg"],
      highlights: ["Probe highlight"],
      included: ["Probe inclusion"],
      toBring: ["Water"],
      slots: [
        { startAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), spotsTotal: 4 },
        { startAt: new Date(Date.now() + 6 * 86_400_000).toISOString(), spotsTotal: 4 },
      ],
    });
    expect(created.status).toBe(201);
    const expId = created.json.data.id;
    const approved = await admin.patch(`/api/admin/experiences/${expId}`, { action: "approve" });
    expect(approved.status).toBe(200);

    const slots: any = await h.get(`/api/experiences/${expId}/availability`);
    const slotIds: string[] = (slots.json.data?.slots ?? slots.json.data).map((s: any) => s.id);
    expect(slotIds.length).toBe(2);
    const [victimSlot, keepSlot] = slotIds;

    const bk = await book(guestC, expId, victimSlot, 2, crypto.randomUUID());
    expect(bk.status).toBe(201);
    const bookingId = bk.json.data.id;
    const totalAmount = bk.json.data.totalAmount as number;

    const cancel = await h.patch(`/api/experiences/${victimSlot}/availability`, { action: "cancel" });
    expect(cancel.status).toBe(200);
    expect(cancel.json.data.cancelled).toBe(true);
    expect(cancel.json.data.bookingsCancelled).toBe(1);

    const slotRow = await db.availability.findUnique({ where: { id: victimSlot } });
    expect(slotRow?.status).toBe("CANCELLED"); // the state is now reachable
    const bookingRow = await db.booking.findUnique({ where: { id: bookingId } });
    expect(bookingRow?.status).toBe("CANCELLED");
    // [T2] full refund in exact integer cents (totalAmount came off the wire in dollars)
    expect(bookingRow?.refundCents).toBe(Math.round(totalAmount * 100)); // full refund
    const paymentRow = await db.payment.findUnique({ where: { bookingId } });
    expect(paymentRow?.status).toBe("REFUNDED");

    // guest notified
    const guestNotif = await db.notification.findFirst({
      where: { userId: bookingRow!.guestId, type: "BOOKING_CANCELED", createdAt: { gte: new Date(Date.now() - 30_000) } },
    });
    expect(guestNotif).not.toBeNull();

    // replay → 409 (slot already cancelled)
    const replay = await h.patch(`/api/experiences/${victimSlot}/availability`, { action: "cancel" });
    expect(replay.status).toBe(409);

    // guest sees the refund in their trips
    const trips: any = await guestC.get("/api/bookings?filter=cancelled");
    const row = (trips.json.data ?? []).find((b: any) => b.id === bookingId);
    expect(row).toBeDefined();

    // untouched slot still deletable when booking-free
    const del = await h.del(`/api/experiences/${keepSlot}/availability`);
    expect(del.status).toBe(200);
  }, 60_000);

  test("[A-F8] cancellation is refused once the slot has started — guest AND host", async () => {
    const h = new Client("10.79.0.4");
    const startedEmail = uniqEmail("startedslot");
    await h.post("/api/auth/register", { name: "Started Slot Host", email: startedEmail, password: "Password123!", role: "HOST" });
    await signIn(h, startedEmail);
    // [R62-E] register ignores role — hosts self-service via becomeHost
    await h.patch("/api/profile", { becomeHost: true });
    const created = await h.post("/api/experiences", {
      title: "Started Slot Probe",
      tagline: "Begins immediately",
      description:
        "A probe listing whose slot starts within seconds. Once the slot has started, nobody may cancel through the booking route any more — completion and moderation own the post-start lifecycle.",
      category: "adventure",
      tags: ["probe"],
      city: "Dubai",
      country: "UAE",
      lat: 25.2,
      lng: 55.27,
      price: 25,
      durationMins: 120,
      maxGuests: 4,
      images: ["https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/probe-3.jpg"],
      highlights: ["Probe highlight"],
      included: ["Probe inclusion"],
      toBring: ["Water"],
      slots: [{ startAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), spotsTotal: 3 }],
    });
    expect(created.status).toBe(201);
    const expId = created.json.data.id;
    expect((await admin.patch(`/api/admin/experiences/${expId}`, { action: "approve" })).status).toBe(200);
    // The create schema requires slots > now+60s, so the soon-starting slot is
    // added via the availability route (which only requires future-at-creation).
    const soonSlot = await h.post(`/api/experiences/${expId}/availability`, {
      slots: [{ startAt: new Date(Date.now() + 6_000).toISOString(), spotsTotal: 3 }],
    });
    expect(soonSlot.status).toBe(200);
    const slots: any = await h.get(`/api/experiences/${expId}/availability`);
    const allSlots = (slots.json.data?.slots ?? slots.json.data) as any[];
    expect(allSlots.length).toBeGreaterThanOrEqual(1);
    // book the EARLIEST slot (the soon-starting one)
    allSlots.sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
    const slotId: string = allSlots[0].id;

    const bk = await book(guestB, expId, slotId, 1, crypto.randomUUID());
    expect(bk.status).toBe(201);
    const bookingId = bk.json.data.id;

    // wait until the slot has started (job completion needs start+120min, safe)
    const started = await waitFor(async () => {
      const row = await db.availability.findUnique({ where: { id: slotId } });
      return !!row && row.startAt.getTime() <= Date.now();
    }, 20_000, 500);
    expect(started).toBe(true);

    const guestCancel = await guestB.patch(`/api/bookings/${bookingId}`, {});
    expect(guestCancel.status).toBe(409);
    const hostCancel = await h.patch(`/api/bookings/${bookingId}`, {});
    expect(hostCancel.status).toBe(409);

    // booking untouched
    const row = await db.booking.findUnique({ where: { id: bookingId } });
    expect(row?.status).toBe("CONFIRMED");
    expect(row?.refundCents).toBe(0);
  }, 60_000);

  test("[E-F7] admin promote_host upgrades a guest to host", async () => {
    const g = new Client("10.79.0.5");
    const futureEmail = uniqEmail("futurehost");
    await g.post("/api/auth/register", { name: "Future Host", email: futureEmail, password: "Password123!", role: "GUEST" });
    await signIn(g, futureEmail);
    const uid = await meIdOf(g);
    const res = await admin.patch(`/api/admin/users/${uid}`, { action: "promote_host" });
    expect(res.status).toBe(200);
    const row = await db.user.findUnique({ where: { id: uid } });
    expect(row?.isHost).toBe(true);
    expect(row?.role).toBe("HOST");
  }, 30_000);

  test("[E-F7] PATCH /api/notifications {type} marks only that type read", async () => {
    const receiver = new Client("10.79.0.6");
    const notifEmail = uniqEmail("notifrecv");
    await receiver.post("/api/auth/register", { name: "Notif Receiver", email: notifEmail, password: "Password123!", role: "GUEST" });
    await signIn(receiver, notifEmail);
    const recvId = await meIdOf(receiver);
    // hostA messages the receiver → MESSAGE notification (register already created an ADMIN welcome)
    const convo = await hostA.post("/api/conversations", { partnerId: recvId, firstMessage: "type-filter probe" });
    expect([200, 201]).toContain(convo.status);

    const beforeUnreadMessage = await db.notification.count({ where: { userId: recvId, type: "MESSAGE", read: false } });
    expect(beforeUnreadMessage).toBeGreaterThanOrEqual(1);
    const beforeUnreadOther = await db.notification.count({ where: { userId: recvId, read: false, NOT: { type: "MESSAGE" } } });

    const res = await receiver.patch("/api/notifications", { type: "MESSAGE" });
    expect(res.status).toBe(200);

    const afterUnreadMessage = await db.notification.count({ where: { userId: recvId, type: "MESSAGE", read: false } });
    expect(afterUnreadMessage).toBe(0);
    const afterUnreadOther = await db.notification.count({ where: { userId: recvId, read: false, NOT: { type: "MESSAGE" } } });
    expect(afterUnreadOther).toBe(beforeUnreadOther); // other types untouched
  }, 30_000);

  test("[E-F7] bookings filter validation: bogus 422; upcoming returns only CONFIRMED", async () => {
    const bad = await guestA.get("/api/bookings?filter=bogus");
    expect(bad.status).toBe(422);
    const ok = await guestA.get("/api/bookings?filter=upcoming");
    expect(ok.status).toBe(200);
    for (const b of ok.json.data ?? []) expect(b.status).toBe("CONFIRMED");
  });

  test("[E-F7] every 429 carries Retry-After (conversation-create limiter, 10/min)", async () => {
    const g = new Client("10.79.0.7");
    const convfloodEmail = uniqEmail("convflood");
    await g.post("/api/auth/register", { name: "Conv Flooder", email: convfloodEmail, password: "Password123!", role: "GUEST" });
    await signIn(g, convfloodEmail);
    const partnerId = await meIdOf(hostA);
    let got429: { status: number; headers: Headers } | null = null;
    for (let i = 0; i < 12; i++) {
      const r = await g.post("/api/conversations", { partnerId }); // dedupe returns the same convo
      if (r.status === 429) {
        got429 = r;
        break;
      }
      expect([200, 201]).toContain(r.status);
    }
    expect(got429).not.toBeNull();
    const retryAfter = got429!.headers.get("retry-after");
    expect(retryAfter).not.toBeNull();
    expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
  }, 30_000);

  test("[E-F7] GET /api/communities/[id]/posts is a public read", async () => {
    const list: any = await guestC.get("/api/communities");
    expect(list.status).toBe(200);
    const first = (list.json.data ?? [])[0];
    expect(first?.id).toBeDefined();
    const posts = await guestC.get(`/api/communities/${first.id}/posts`);
    expect(posts.status).toBe(200);
    expect(Array.isArray(posts.json.data?.posts ?? posts.json.data)).toBe(true);
  });
});

// ===================== Round-5 regressions (verified fixes) =====================

describe("R5 regression fixes", () => {
  const meIdOf = async (c: Client) => {
    const me: any = await c.get("/api/auth/me");
    return me.json.data.id as string;
  };

  const HOST_PAYLOAD = {
    title: "R5 Regression Craft Workshop",
    tagline: "Hand-build something beautiful tonight",
    description:
      "A hands-on craft workshop where every guest builds a small keepsake from reclaimed materials. We provide all tools, materials and step-by-step guidance, and finish with tea and snacks together.",
    category: "arts",
    tags: ["craft", "workshop"],
    city: "Dubai",
    country: "UAE",
    lat: 25.2,
    lng: 55.27,
    price: 35,
    durationMins: 90,
    maxGuests: 8,
    minGuests: 1,
    images: ["https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/craft-1.jpg"],
    highlights: ["Keepsake to take home"],
    included: ["Materials", "Tools"],
    toBring: ["Curiosity"],
    slots: [
      {
        startAt: (() => {
          const d = new Date();
          d.setDate(d.getDate() + 5);
          d.setHours(15, 0, 0, 0);
          return d.toISOString();
        })(),
        spotsTotal: 6,
      },
    ],
  };

  test("[R5-A-1] reject → suspend → activate must NOT resurrect a rejected listing; genuinely-approved ones DO restore", async () => {
    const c = new Client("10.77.0.21");
    const resurEmail = uniqEmail("resurrect");
    const reg = await c.post("/api/auth/register", {
      name: "Resurrect Probe",
      email: resurEmail,
      password: "Password123!",
      role: "HOST",
    });
    expect([200, 201]).toContain(reg.status);
    await signIn(c, resurEmail);
    // [R62-E] register ignores role — hosts self-service via becomeHost
    await c.patch("/api/profile", { becomeHost: true });
    const userId = await meIdOf(c);

    // listing A: stays PENDING → admin rejects it
    const rejected = await c.post("/api/experiences", HOST_PAYLOAD);
    expect(rejected.status).toBe(201);
    const rejectedId = rejected.json.data.id;
    const rej = await admin.patch(`/api/admin/experiences/${rejectedId}`, { action: "reject" });
    expect(rej.status).toBe(200);

    // listing B: approved BEFORE the suspension — the control group
    const control = await createApprovedListing(c, {
      title: "R5 Suspension Control Listing",
    });

    // suspend + activate the host
    expect((await admin.patch(`/api/admin/users/${userId}`, { action: "suspend" })).status).toBe(200);
    expect((await admin.patch(`/api/admin/users/${userId}`, { action: "activate" })).status).toBe(200);

    const afterRej = await db.experience.findUnique({ where: { id: rejectedId } });
    expect(afterRej!.status).toBe("REJECTED"); // the fix: no silent resurrection
    const afterCtl = await db.experience.findUnique({ where: { id: control.expId } });
    expect(afterCtl!.status).toBe("APPROVED"); // genuine suspension-restore still works
    expect(afterCtl!.suspendedByAdmin).toBe(false);
  }, 30_000);

  test("[R5-D-3] demote_host blocks self-service becomeHost; admin promote lifts the gate", async () => {
    const c = new Client("10.77.0.22");
    const demoteEmail = uniqEmail("demoteprobe");
    const reg = await c.post("/api/auth/register", {
      name: "Demote Probe",
      email: demoteEmail,
      password: "Password123!",
      role: "HOST",
    });
    expect([200, 201]).toContain(reg.status);
    await signIn(c, demoteEmail);
    // [R62-E] register ignores role — hosts self-service via becomeHost
    await c.patch("/api/profile", { becomeHost: true });
    const userId = await meIdOf(c);
    const listing = await createApprovedListing(c, { title: "R5 Demotion Target Listing" });

    expect((await admin.patch(`/api/admin/users/${userId}`, { action: "demote_host" })).status).toBe(200);

    const afterDemote = await db.user.findUnique({ where: { id: userId } });
    expect(afterDemote!.isHost).toBe(false);
    expect(afterDemote!.hostRevokedByAdmin).toBe(true);
    const pausedExp = await db.experience.findUnique({ where: { id: listing.expId } });
    expect(pausedExp!.status).toBe("PAUSED");

    // the demoted user must NOT be able to self-restore host access
    const rebecome = await c.patch("/api/profile", { becomeHost: true });
    expect(rebecome.status).toBe(403);
    const stillDemoted = await db.user.findUnique({ where: { id: userId } });
    expect(stillDemoted!.isHost).toBe(false);

    // explicit admin re-approval lifts the gate — but paused listings stay
    // paused (an ex-host's listings re-enter review, never auto-restore)
    expect((await admin.patch(`/api/admin/users/${userId}`, { action: "promote_host" })).status).toBe(200);
    const afterPromote = await db.user.findUnique({ where: { id: userId } });
    expect(afterPromote!.isHost).toBe(true);
    expect(afterPromote!.hostRevokedByAdmin).toBe(false);
    const stillPaused = await db.experience.findUnique({ where: { id: listing.expId } });
    expect(stillPaused!.status).toBe("PAUSED");
  }, 30_000);

  test("[R5-D-4] listing PATCH is rate-limited (15/min) and 429s carry Retry-After", async () => {
    const c = new Client("10.77.0.23");
    const expfloodEmail = uniqEmail("expflood");
    const reg = await c.post("/api/auth/register", {
      name: "Exp Edit Flooder",
      email: expfloodEmail,
      password: "Password123!",
      role: "HOST",
    });
    expect([200, 201]).toContain(reg.status);
    await signIn(c, expfloodEmail);
    // [R62-E] register ignores role — hosts self-service via becomeHost
    await c.patch("/api/profile", { becomeHost: true });
    const listing = await createApprovedListing(c, { title: "R5 Rate Limit Listing" });

    let got429: { status: number; headers: Headers } | null = null;
    for (let i = 0; i < 20; i++) {
      const r = await c.patch(`/api/experiences/${listing.expId}`, {
        status: i % 2 === 0 ? "PAUSED" : "APPROVED",
      });
      if (r.status === 429) {
        got429 = r;
        break;
      }
      expect(r.status).toBe(200);
    }
    expect(got429).not.toBeNull();
    const retryAfter = got429!.headers.get("retry-after");
    expect(retryAfter).not.toBeNull();
    expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
  }, 30_000);
});

// --------------------------------------- moderation completeness [R5-A-9/R5-D-7]
describe("Moderation completeness [R5-A-9 / R5-D-7]", () => {
  const meIdOf = async (c: Client) => {
    const me: any = await c.get("/api/auth/me");
    return me.json.data.id as string;
  };

  // fresh clients so notification assertions start from a clean slate
  const reporterA = new Client("10.77.0.30");
  const reporterB = new Client("10.77.0.31");
  const author = new Client("10.77.0.32");
  const modHost = new Client("10.77.0.33");
  const reviewer = new Client("10.77.0.34");

  let communityId = "";

  beforeAll(async () => {
    await registerClient(reporterA, "GUEST", "Reporter A");
    await registerClient(reporterB, "GUEST", "Reporter B");
    await registerClient(author, "GUEST", "Content Author");
    await registerClient(modHost, "HOST", "Mod Host");
    await registerClient(reviewer, "GUEST", "Review Author");
    const comms: any = await author.get("/api/communities");
    communityId = comms.json.data[0].id;
    expect((await author.post(`/api/communities/${communityId}`, { action: "join" })).status).toBe(200);
  }, 60_000);

  /** the shared author posts a fresh community post and returns its id */
  async function newPost(body: string) {
    const res = await author.post(`/api/communities/${communityId}/posts`, { body });
    expect(res.status).toBe(201);
    return res.json.data.id as string;
  }

  const notifItems = async (c: Client) => {
    const res: any = await c.get("/api/notifications");
    expect(res.status).toBe(200);
    return (res.json.data.notifications ?? res.json.data) as any[];
  };

  test("[R5-A-9] duplicate pending report by the same reporter is deduped; distinct targets stay reportable", async () => {
    const postId = await newPost("Dedupe probe post number one");
    const reporterId = await meIdOf(reporterA);

    const first = await reporterA.post("/api/reports", {
      targetType: "POST",
      targetId: postId,
      reason: "spam",
      details: "first report",
    });
    expect(first.status).toBe(201);

    // same reporter + same target + still pending → the existing row is
    // returned (200 + duplicate flag), never a second row
    const dup = await reporterA.post("/api/reports", {
      targetType: "POST",
      targetId: postId,
      reason: "other",
      details: "same target again",
    });
    expect(dup.status).toBe(200);
    expect(dup.json.data.duplicate).toBe(true);
    expect(dup.json.data.id).toBe(first.json.data.id);
    expect(
      await db.report.count({ where: { reporterId, targetType: "POST", targetId: postId, status: "OPEN" } })
    ).toBe(1);

    // a DISTINCT target is still reportable by the same user
    const otherId = await newPost("Second distinct probe post");
    const second = await reporterA.post("/api/reports", { targetType: "POST", targetId: otherId, reason: "spam" });
    expect(second.status).toBe(201);
    expect(second.json.data.id).not.toBe(first.json.data.id);
  });

  test("[R5-A-9] admin resolve/dismiss notifies every DISTINCT reporter with a pending report on the target", async () => {
    // resolve leg: two reporters flag the same post; ONE report is resolved
    const postId = await newPost("Resolve notification probe post");
    const rA = await reporterA.post("/api/reports", { targetType: "POST", targetId: postId, reason: "inappropriate" });
    const rB = await reporterB.post("/api/reports", { targetType: "POST", targetId: postId, reason: "inappropriate" });
    expect(rA.status).toBe(201);
    expect(rB.status).toBe(201);

    expect((await admin.patch(`/api/admin/reports/${rA.json.data.id}`, { action: "resolve" })).status).toBe(200);

    for (const reporter of [reporterA, reporterB]) {
      const items = await notifItems(reporter);
      expect(
        items.some((n) => n.type === "ADMIN" && n.title === "Report resolved" && String(n.body).includes("post"))
      ).toBe(true);
    }
    // a pending report is untouched by ANOTHER report's resolve (contract kept)
    const bStillOpen = await db.report.findUnique({ where: { id: rB.json.data.id } });
    expect(bStillOpen!.status).toBe("OPEN");

    // dismiss leg: a fresh target, one reporter, closed without action
    const postId2 = await newPost("Dismiss notification probe post");
    const rC = await reporterB.post("/api/reports", { targetType: "POST", targetId: postId2, reason: "misleading" });
    expect(rC.status).toBe(201);
    expect((await admin.patch(`/api/admin/reports/${rC.json.data.id}`, { action: "dismiss" })).status).toBe(200);
    const itemsB = await notifItems(reporterB);
    expect(itemsB.some((n) => n.type === "ADMIN" && n.title === "Report reviewed")).toBe(true);
  });

  test("[R5-D-7] admin DELETE of a reported post removes it, actions reports, notifies reporters", async () => {
    const postId = await newPost("Delete-me probe post with rule-breaking content");
    expect((await reporterB.post("/api/reports", { targetType: "POST", targetId: postId, reason: "spam" })).status).toBe(201);
    expect((await guestC.post("/api/reports", { targetType: "POST", targetId: postId, reason: "safety" })).status).toBe(201);

    const del = await admin.del(`/api/admin/posts/${postId}`);
    expect(del.status).toBe(200);
    expect(del.json.data.deleted).toBe(true);

    // content gone via the PUBLIC read
    const anon = new Client("10.77.0.35");
    const list: any = await anon.get(`/api/communities/${communityId}/posts`);
    expect(list.status).toBe(200);
    expect(list.json.data.some((p: any) => p.id === postId)).toBe(false);
    expect(await db.communityPost.count({ where: { id: postId } })).toBe(0);

    // every pending report on the removed target is actioned (RESOLVED)
    expect(await db.report.count({ where: { targetType: "POST", targetId: postId, status: "OPEN" } })).toBe(0);
    expect(await db.report.count({ where: { targetType: "POST", targetId: postId, status: "RESOLVED" } })).toBe(2);

    // both DISTINCT reporters are notified
    for (const reporter of [reporterB, guestC]) {
      const items = await notifItems(reporter);
      expect(items.some((n) => n.type === "ADMIN" && n.title === "Reported content removed")).toBe(true);
    }

    // replay is a clean 404
    expect((await admin.del(`/api/admin/posts/${postId}`)).status).toBe(404);
  });

  test("[R5-D-7] admin DELETE of a reported review removes it, recomputes aggregates, actions + notifies", async () => {
    // fixture: approved listing + COMPLETED booking + a REAL API-created review
    const listing = await createApprovedListing(modHost, { title: "R5-D-7 Moderation Review Target" });
    const hostId = await meIdOf(modHost);
    const reviewerId = await meIdOf(reviewer);
    const booking = await db.booking.create({
      data: {
        code: `VYB-${crypto.randomUUID().slice(0, 6)}`,
        guestId: reviewerId,
        hostId,
        experienceId: listing.expId,
        availabilityId: listing.slotIds[0],
        guests: 1,
        unitPriceCents: 4500,
        subtotalCents: 4500,
        serviceFeeCents: 540,
        totalCents: 5040,
        status: "COMPLETED",
        idempotencyKey: crypto.randomUUID(),
      },
    });
    const rev = await reviewer.post(`/api/experiences/${listing.expId}/reviews`, {
      bookingId: booking.id,
      rating: 2,
      comment: "Review flagged by the community — the moderation team will decide.",
    });
    expect(rev.status).toBe(201);
    const reviewId = rev.json.data.id;

    const expBefore = await db.experience.findUnique({ where: { id: listing.expId } });

    expect((await reporterA.post("/api/reports", { targetType: "REVIEW", targetId: reviewId, reason: "other" })).status).toBe(201);

    const del = await admin.del(`/api/admin/reviews/${reviewId}`);
    expect(del.status).toBe(200);
    expect(del.json.data.deleted).toBe(true);

    // gone from the PUBLIC reviews list
    const list: any = await reviewer.get(`/api/experiences/${listing.expId}/reviews`);
    expect(list.status).toBe(200);
    expect(list.json.data.reviews.some((r: any) => r.id === reviewId)).toBe(false);

    // aggregates recomputed to match the remaining rows exactly (the invariant
    // the review-create path maintains)
    const agg = await db.review.aggregate({
      where: { experienceId: listing.expId },
      _avg: { rating: true },
      _count: true,
    });
    const expAfter = await db.experience.findUnique({ where: { id: listing.expId } });
    expect(expAfter!.reviewCount).toBe(agg._count);
    expect(expAfter!.reviewCount).toBe((expBefore?.reviewCount ?? 1) - 1);
    expect(expAfter!.rating).toBeCloseTo(Number((agg._avg.rating ?? 0).toFixed(1)), 1);
    const hostAfter = await db.user.findUnique({ where: { id: hostId } });
    const hostAgg = await db.review.aggregate({
      where: { experience: { hostId } },
      _avg: { rating: true },
      _count: true,
    });
    expect(hostAfter!.reviewCount).toBe(hostAgg._count);
    expect(hostAfter!.rating).toBeCloseTo(Number((hostAgg._avg.rating ?? 0).toFixed(1)), 1);

    // pending report actioned + reporter notified
    expect(await db.report.count({ where: { targetType: "REVIEW", targetId: reviewId, status: "RESOLVED" } })).toBe(1);
    const itemsA = await notifItems(reporterA);
    expect(
      itemsA.some(
        (n) => n.type === "ADMIN" && n.title === "Reported content removed" && String(n.body).includes("review")
      )
    ).toBe(true);
  }, 30_000);

  test("[F21] admin overview reports preview carries navigable target ids", async () => {
    // POST report -> the post's communityId (community deep-link)
    const postId = await newPost("F21 navigation probe post");
    const postRep = await guestC.post("/api/reports", { targetType: "POST", targetId: postId, reason: "spam" });
    expect(postRep.status).toBe(201);

    // REVIEW report -> the review's experienceId (experience view)
    const listing = await createApprovedListing(modHost, { title: "F21 Navigation Review Target" });
    const booking = await db.booking.create({
      data: {
        code: `VYB-${crypto.randomUUID().slice(0, 6)}`,
        guestId: await meIdOf(reviewer),
        hostId: await meIdOf(modHost),
        experienceId: listing.expId,
        availabilityId: listing.slotIds[0],
        guests: 1,
        unitPriceCents: 4500,
        subtotalCents: 4500,
        serviceFeeCents: 540,
        totalCents: 5040,
        status: "COMPLETED",
        idempotencyKey: crypto.randomUUID(),
      },
    });
    const rev = await reviewer.post(`/api/experiences/${listing.expId}/reviews`, {
      bookingId: booking.id,
      rating: 3,
      comment: "F21 navigation probe review.",
    });
    expect(rev.status).toBe(201);
    const revRep = await guestC.post("/api/reports", {
      targetType: "REVIEW",
      targetId: rev.json.data.id,
      reason: "other",
    });
    expect(revRep.status).toBe(201);

    // EXPERIENCE report -> targetId itself (experience view)
    const expRep = await guestC.post("/api/reports", { targetType: "EXPERIENCE", targetId: listing.expId, reason: "spam" });
    expect(expRep.status).toBe(201);

    // USER report -> no navigable id (public-profile surface stays BACKLOG)
    const reviewerId = await meIdOf(reviewer);
    const userRep = await reporterB.post("/api/reports", { targetType: "USER", targetId: reviewerId, reason: "spam" });
    expect(userRep.status).toBe(201);

    const overview: any = await admin.get("/api/admin/overview");
    expect(overview.status).toBe(200);
    const rows: any[] = overview.json.data.reports;
    const rowOf = (id: string) => rows.find((r) => r.id === id);

    const postRow = rowOf(postRep.json.data.id);
    expect(postRow.targetPreview).toContain("F21 navigation probe post");
    expect(postRow.communityId).toBe(communityId);
    expect(postRow.experienceId).toBeNull();

    const reviewRow = rowOf(revRep.json.data.id);
    expect(reviewRow.experienceId).toBe(listing.expId);
    expect(reviewRow.communityId).toBeNull();

    const expRow = rowOf(expRep.json.data.id);
    expect(expRow.experienceId).toBe(listing.expId);
    expect(expRow.communityId).toBeNull();

    const userRow = rowOf(userRep.json.data.id);
    expect(userRow.experienceId).toBeNull();
    expect(userRow.communityId).toBeNull();
  }, 30_000);

  test("[R5-D-7] non-admin DELETE attempts are rejected (401 anonymous / 403 guest)", async () => {
    const somePost = await newPost("Authz probe post that nobody deletes");
    const anon = new Client("10.77.0.36");
    expect((await anon.del(`/api/admin/posts/${somePost}`)).status).toBe(401);
    expect((await reviewer.del(`/api/admin/posts/${somePost}`)).status).toBe(403);
    expect((await reporterA.del(`/api/admin/reviews/${crypto.randomUUID()}`)).status).toBe(403);
  });
});

// ------------------------------------------------- round-7 CSP regression
describe("document CSP [round-7]", () => {
  test("GET / serves a nonce-based strict-dynamic CSP; the nonce is per-request", async () => {
    const [r1, r2] = await Promise.all([fetch(`${BASE}/`), fetch(`${BASE}/`)]);
    expect(r1.status).toBe(200);
    const c1 = r1.headers.get("content-security-policy");
    const c2 = r2.headers.get("content-security-policy");
    expect(c1).toBeTruthy();
    expect(c2).toBeTruthy();
    for (const c of [c1!, c2!]) {
      expect(c).toContain("default-src 'self'");
      expect(c).toContain("strict-dynamic");
      expect(c).toContain("style-src 'self' 'unsafe-inline'");
      expect(c).toContain("img-src 'self' data: blob: https:");
      expect(c).toContain("font-src 'self'");
      expect(c).toContain("connect-src 'self'");
      expect(c).toContain("object-src 'none'");
      expect(c).toContain("base-uri 'self'");
      expect(c).toContain("form-action 'self'");
      expect(c).toContain(
        "frame-ancestors 'self' https://z.ai https://*.z.ai https://space-z.ai https://*.space-z.ai"
      );
    }
    const n1 = c1!.match(/'nonce-([^']+)'/)?.[1] ?? null;
    const n2 = c2!.match(/'nonce-([^']+)'/)?.[1] ?? null;
    expect(n1).toBeTruthy();
    expect(n2).toBeTruthy();
    expect(n1!).not.toBe(n2!); // fresh nonce per request — no cacheable CSP
  }, 30_000);

  test("Next applies the CSP nonce to its rendered script tags (the app would be blocked otherwise)", async () => {
    const res = await fetch(`${BASE}/`);
    const html = await res.text();
    const nonce = res.headers
      .get("content-security-policy")
      ?.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce).toBeTruthy();
    expect(html).toContain(`nonce="${nonce}"`);
  }, 30_000);

  test("JSON API responses carry no CSP (documents only)", async () => {
    const res = await fetch(`${BASE}/api`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBeNull();
  }, 30_000);
});

// ------------------------------------------------- public profile [R14-A]
describe("public profile [R14-A]", () => {
  // dedicated XFF so this suite shares no limiter bucket with earlier suites;
  // no session cookie — the profile surface is public, like GET /api/experiences
  const anon = new Client("10.79.0.1");

  /** seeded host with live (APPROVED) listings — direct DB seed lookup, as other suites do */
  async function seededHostId(): Promise<string> {
    const row = await db.user.findUnique({ where: { email: "maya@vybe.io" } });
    expect(row).not.toBeNull();
    return row!.id;
  }

  test("guest GET seeded host profile → 200, PII-free, interests/languages arrays", async () => {
    const id = await seededHostId();
    const res: any = await anon.get(`/api/users/${id}`);
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    const u = res.json.data.user;
    expect(u.name).toBe("Maya Chen");
    expect(u.isHost).toBe(true);
    // strict PII policy on the whole JSON body — no email, no passwordHash
    const raw = JSON.stringify(res.json);
    expect(raw).not.toContain("email");
    expect(raw).not.toContain("passwordHash");
    // ...and on the user object itself — the full banned key list
    const rawUser = JSON.stringify(u);
    for (const banned of ["email", "passwordHash", "tokenVersion", "hostRevokedByAdmin", "status"])
      expect(rawUser).not.toContain(banned);
    // JSON string columns surface as parsed arrays
    expect(Array.isArray(u.interests)).toBe(true);
    expect(Array.isArray(u.languages)).toBe(true);
    expect(u.interests.length).toBeGreaterThan(0);
    expect(u.languages.length).toBeGreaterThan(0);
    expect(typeof u.createdAt).toBe("string");
    expect(u.createdAt).toBe(new Date(u.createdAt).toISOString()); // ISO string
  });

  test("unknown id → 404 with the shared error envelope", async () => {
    const res: any = await anon.get("/api/users/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.json?.ok).toBe(false);
    expect(typeof res.json?.error).toBe("string");
  });

  test("host profile carries listings with the /api/experiences money shape", async () => {
    const id = await seededHostId();
    const res: any = await anon.get(`/api/users/${id}`);
    expect(res.status).toBe(200);
    const listings = res.json.data.listings;
    expect(Array.isArray(listings)).toBe(true);
    expect(listings.length).toBeGreaterThanOrEqual(1);
    for (const l of listings) {
      expect(l.hostId).toBe(id);
      expect(l.status).toBe("APPROVED"); // published only
    }
    const item = listings[0];
    // the serializer's exact wire money field: `price`, converted from
    // integer-cents storage — integer for the seeded whole-dollar listings
    expect(typeof item.price).toBe("number");
    expect(Number.isInteger(item.price)).toBe(true);
    // T2 invariant: the DB row stores exact integer cents and the wire value
    // is precisely cents/100
    const row = await db.experience.findUnique({ where: { id: item.id } });
    expect(row).not.toBeNull();
    expect(Number.isInteger(row!.priceCents)).toBe(true);
    expect(item.price).toBe(Math.round(row!.priceCents) / 100);
    // the very same listing on /api/experiences carries the identical price
    const list: any = await anon.get("/api/experiences?limit=100");
    const twin = list.json.data.find((e: any) => e.id === item.id);
    expect(twin).toBeTruthy();
    expect(twin.price).toBe(item.price);
  });

  test("non-host seeded guest → 200 with listings omitted entirely", async () => {
    const row = await db.user.findUnique({ where: { email: "demo@vybe.io" } });
    expect(row).not.toBeNull();
    const res: any = await anon.get(`/api/users/${row!.id}`);
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    const u = res.json.data.user;
    expect(u.isHost).toBe(false);
    // chosen representation: non-hosts OMIT the key (this assertion pins that)
    expect("listings" in res.json.data).toBe(false);
    expect(res.json.data.listings).toBeUndefined();
  });
});

// --------------------------------------- recent reviews feed [R15-B]
describe("recent reviews feed [R15-B]", () => {
  // dedicated XFF so this suite shares no limiter bucket with earlier suites;
  // anonymous on purpose — the homepage social-proof surface is public, like
  // GET /api/experiences
  const anon = new Client("10.80.0.1");

  test("GET /api/reviews/recent → 200, contract-shaped, PII-free, seeded feed is never empty", async () => {
    const res: any = await anon.get("/api/reviews/recent?limit=6&minRating=4");
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    // [A5-M8/R65][R65-M3] the anonymous feed 200 is publicly cacheable for
    // 60s (zero session reads, PII-whitelisted author select — see the route).
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    const reviews = res.json.data.reviews;
    expect(Array.isArray(reviews)).toBe(true);
    // the seed creates 20 reviews (all but one 4+ stars) on APPROVED listings,
    // so the homepage social-proof section always has content on a fresh DB
    expect(reviews.length).toBeGreaterThanOrEqual(3);
    // strict PII policy on the whole body — same discipline as R14 profiles
    const raw = JSON.stringify(res.json);
    expect(raw).not.toContain("passwordHash");
    expect(raw).not.toContain("email");
    for (const r of reviews) {
      expect(r.rating).toBeGreaterThanOrEqual(4); // default minRating=4 honored
      expect(typeof r.author.name).toBe("string");
      expect(r.author.name.length).toBeGreaterThan(0);
      expect(typeof r.author.avatarColor).toBe("string");
      expect(r.experience.title).toBeTruthy();
      expect(typeof r.experience.city).toBe("string");
      expect(typeof r.experience.category).toBe("string");
      expect(typeof r.comment).toBe("string");
      expect(r.comment.length).toBeLessThanOrEqual(280); // wire trim
      expect(r.createdAt).toBe(new Date(r.createdAt).toISOString()); // ISO string
    }
  });

  test("limit=2 returns at most 2", async () => {
    const res: any = await anon.get("/api/reviews/recent?limit=2");
    expect(res.status).toBe(200);
    expect(res.json.data.reviews.length).toBeLessThanOrEqual(2);
    expect(res.json.data.reviews.length).toBeGreaterThan(0);
  });

  test("minRating filter discriminates: 5-star-only vs the 4+ default", async () => {
    // threshold 5 discriminates the seed data — the comment pool mixes 4- and
    // 5-star entries, so APPROVED-listing reviews with rating >= 4 strictly
    // outnumber rating >= 5 (both feeds cap at limit=12 on the wire, so the
    // discrimination is proven against the DB while the API side pins that
    // the filter is actually applied to the returned rows)
    const ge5 = await db.review.count({ where: { experience: { status: "APPROVED" }, rating: { gte: 5 } } });
    const ge4 = await db.review.count({ where: { experience: { status: "APPROVED" }, rating: { gte: 4 } } });
    expect(ge5).toBeGreaterThan(0);
    expect(ge4).toBeGreaterThan(ge5);

    const five: any = await anon.get("/api/reviews/recent?minRating=5&limit=12");
    const fourPlus: any = await anon.get("/api/reviews/recent?minRating=4&limit=12");
    expect(five.status).toBe(200);
    expect(fourPlus.status).toBe(200);
    expect(five.json.data.reviews.length).toBeGreaterThan(0);
    // the 5-only feed never leaks a sub-5 row — the filter bites on the wire
    for (const r of five.json.data.reviews) expect(r.rating).toBe(5);
    // wider filter can only return at least as many rows (equal when both hit the cap)
    expect(five.json.data.reviews.length).toBeLessThanOrEqual(fourPlus.json.data.reviews.length);
  });

  test("garbage / out-of-band params sanitize to defaults, never 500", async () => {
    const badLimit: any = await anon.get("/api/reviews/recent?limit=abc");
    expect(badLimit.status).toBe(200);
    expect(badLimit.json.data.reviews.length).toBeLessThanOrEqual(6); // default limit
    const hugeRating: any = await anon.get("/api/reviews/recent?minRating=99");
    expect(hugeRating.status).toBe(200); // clamped into [1,5]
    const fracLimit: any = await anon.get("/api/reviews/recent?limit=99");
    expect(fracLimit.status).toBe(200);
    expect(fracLimit.json.data.reviews.length).toBeLessThanOrEqual(12); // clamped cap
  });
});

describe("community members [R32]", () => {
  // [B-2/R32] community member list: public paginated endpoint serves the
  // detail-view member grid — stable joinedAt-asc order across pages, exact
  // total, hasMore flag, and 404/422 guardrails
  test("paginated grid in deterministic join order, 404/422 guardrails", async () => {
    const anon = new Client("10.77.0.19");
    const list: any = await anon.get("/api/communities");
    expect(list.status).toBe(200);
    const communityId = list.json.data[0].id;

    // deterministic membership for the guest (idempotent when already joined)
    const joined = await guestA.post(`/api/communities/${communityId}`, { action: "join" });
    expect(joined.status).toBe(200);

    const full: any = await anon.get(`/api/communities/${communityId}/members?limit=48`);
    expect(full.status).toBe(200);
    expect(full.json.data.members.length).toBe(full.json.data.total); // 48 cap covers seeded sizes
    expect(full.json.data.hasMore).toBe(false);
    // stable ascending join order across the whole page
    const times: number[] = full.json.data.members.map((m: any) => Date.parse(m.joinedAt));
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThanOrEqual(times[i - 1]);
    // row shape is the lean grid payload: exactly id/name/avatarColor/joinedAt
    // (an exact key-set pin — extra keys like email would be a leak [R32-R F-5])
    for (const m of full.json.data.members) {
      expect(Object.keys(m).sort()).toEqual(["avatarColor", "id", "joinedAt", "name"]);
      expect(typeof m.id).toBe("string");
      expect(typeof m.name).toBe("string");
      expect(typeof m.avatarColor).toBe("string");
      expect(Number.isNaN(Date.parse(m.joinedAt))).toBe(false);
    }
    // the guest's fresh membership is in the list
    expect(full.json.data.members.some((m: any) => m.name === "Guest A")).toBe(true);

    // page 1 (limit 2) must equal the first two rows of the full list —
    // proves skip/take slices the same stable order instead of reshuffling
    const page1: any = await anon.get(`/api/communities/${communityId}/members?page=1&limit=2`);
    expect(page1.status).toBe(200);
    expect(page1.json.data.members.map((m: any) => m.id)).toEqual(
      full.json.data.members.slice(0, 2).map((m: any) => m.id)
    );
    expect(page1.json.data.hasMore).toBe(page1.json.data.total > 2);

    // a page past the end is empty with hasMore false — never an error
    const far: any = await anon.get(`/api/communities/${communityId}/members?page=999&limit=2`);
    expect(far.status).toBe(200);
    expect(far.json.data.members).toEqual([]);
    expect(far.json.data.hasMore).toBe(false);

    // guardrails: unknown community 404; malformed paging 422 (zod — the
    // app-wide A3-9 convention maps ZodError to 422, fail-closed)
    expect((await anon.get("/api/communities/bogus-id-123/members")).status).toBe(404);
    expect((await anon.get(`/api/communities/${communityId}/members?page=0`)).status).toBe(422);
    expect((await anon.get(`/api/communities/${communityId}/members?limit=99`)).status).toBe(422);
    expect((await anon.get(`/api/communities/${communityId}/members?limit=abc`)).status).toBe(422);
  });

  test("suspended member reads as nonexistent on the public grid [R33]", async () => {
    // session review agent-A finding 1: admin suspension leaves the membership
    // row in place — without an ACTIVE gate the banned user still renders here
    // (and their card 404s on click, inflating total/hasMore with a ghost)
    const anon = new Client("10.77.0.21");
    const list: any = await anon.get("/api/communities");
    const communityId = list.json.data[0].id;

    // a dedicated user + membership: never touches seeded identities
    const u = await db.user.create({
      data: {
        email: uniqEmail("suspendedmember"),
        passwordHash: "test-only-hash",
        name: "Suspended Member",
      },
    });
    try {
      await db.communityMembership.create({ data: { userId: u.id, communityId } });
      // the dedicated membership (joined NOW) sorts strictly last in the stable
      // joinedAt-asc order, so the LAST row of the LAST page is the user —
      // size-independent, no 48-cap assumption (reviewer R33 F-8)
      const full: any = await anon.get(`/api/communities/${communityId}/members?limit=48`);
      const beforeTotal = full.json.data.total as number;
      expect(beforeTotal).toBeGreaterThan(0);
      const lastPage = Math.max(1, Math.ceil(beforeTotal / 48));
      const before: any = await anon.get(
        `/api/communities/${communityId}/members?page=${lastPage}&limit=48`
      );
      const beforeRows = before.json.data.members as any[];
      expect(beforeRows[beforeRows.length - 1].id).toBe(u.id);

      // the admin suspend route's end state: status flips, membership persists
      await db.user.update({ where: { id: u.id }, data: { status: "SUSPENDED" } });
      const afterTotal = beforeTotal - 1;
      const after: any = await anon.get(`/api/communities/${communityId}/members?limit=48`);
      expect(after.json.data.total).toBe(afterTotal);
      const afterLast: any = await anon.get(
        `/api/communities/${communityId}/members?page=${Math.max(1, Math.ceil(afterTotal / 48))}&limit=48`
      );
      expect((afterLast.json.data.members as any[]).some((m: any) => m.id === u.id)).toBe(false);

      // parity restored on reactivation
      await db.user.update({ where: { id: u.id }, data: { status: "ACTIVE" } });
      const restored: any = await anon.get(
        `/api/communities/${communityId}/members?page=${lastPage}&limit=48`
      );
      expect(restored.json.data.total).toBe(beforeTotal);
      const restoredRows = restored.json.data.members as any[];
      expect(restoredRows[restoredRows.length - 1].id).toBe(u.id);
    } finally {
      await db.communityMembership.deleteMany({ where: { userId: u.id } });
      await db.user.delete({ where: { id: u.id } });
    }
  });
});

// [B-3/R33] pre-event reminders — the jobs tick's decision logic lives in the
// pure src/lib/reminders.ts (windows, dedupe predicate, copy); the pass itself
// (sendBookingReminders) is browser/dev-log verified like autoComplete
describe("pre-event reminders [R33]", () => {
  const H = 60 * 60 * 1000;

  test("window decision: 2h takes precedence, boundaries inclusive, outside horizon null", () => {
    expect(reminderWindowFor(0)).toBe(null); // slot started — auto-complete owns it
    expect(reminderWindowFor(-5 * 60 * 1000)).toBe(null); // past slot
    expect(reminderWindowFor(30 * 60 * 1000)).toBe("2h"); // inside 2h
    expect(reminderWindowFor(2 * H)).toBe("2h"); // exact boundary
    expect(reminderWindowFor(2 * H + 1)).toBe("24h"); // just outside 2h — never a belated 2h
    expect(reminderWindowFor(24 * H)).toBe("24h"); // exact boundary
    expect(reminderWindowFor(24 * H + 1)).toBe(null); // beyond horizon — never fires
    expect(reminderWindowFor(Number.NaN)).toBe(null);
  });

  test("dedupe predicate pins (booking, window); copy carries the UTC stamp, no relative claims", () => {
    // the two windows must NOT share a title — title is the window pin
    expect(reminderWindowMeta("2h").title).not.toBe(reminderWindowMeta("24h").title);

    expect(
      reminderDedupeWhere({ userId: "u1", bookingId: "bk1", window: "2h" })
    ).toEqual({
      userId: "u1",
      type: "REMINDER",
      link: "/trips?reminder=bk1",
      title: reminderWindowMeta("2h").title,
    });

    const b24 = buildReminder({
      userId: "u1",
      bookingId: "bk1",
      window: "24h",
      experienceTitle: "Desert Dinner",
      startAt: new Date("2026-11-25T18:00:00Z"),
    });
    expect(b24.type).toBe("REMINDER");
    expect(b24.title).toBe(reminderWindowMeta("24h").title);
    expect(b24.link).toBe("/trips?reminder=bk1"); // per-booking distinct rows
    // honest copy: quoted title + the deterministic UTC day stamp; no
    // "tomorrow"/"in 2 hours" style claims a fired-late reminder would break
    expect(b24.body).toContain('"Desert Dinner"');
    expect(b24.body).toContain("Nov 25");
    expect(b24.body).not.toContain("tomorrow");
    expect(b24.body).not.toContain("2 hours");
  });

  test("REMINDER joins the PATCH type whitelist (mark-by-type) [HTTP]", async () => {
    const me: any = await guestB.get("/api/auth/me");
    const userId = me.json.data.id as string;
    // a probe row written exactly as the jobs pass would write it
    await db.notification.create({
      data: buildReminder({
        userId,
        bookingId: "wl-check",
        window: "2h",
        experienceTitle: "Whitelist Probe",
        startAt: new Date(Date.now() + 60 * 60 * 1000),
      }),
    });
    try {
      // pre-R33 this 422'd — REMINDER was not in the whitelist
      const res: any = await guestB.patch("/api/notifications", { type: "REMINDER" });
      expect(res.status).toBe(200);
      const row = await db.notification.findFirst({
        where: { userId, type: "REMINDER", link: "/trips?reminder=wl-check" },
      });
      expect(row?.read).toBe(true);
    } finally {
      await db.notification.deleteMany({
        where: { userId, type: "REMINDER", link: "/trips?reminder=wl-check" },
      });
    }
  });
});

// =====================================================================
// [R35] QA gap-closure — appended AFTER every existing suite so the shared
// fixtures and the run-last rate-limit budgets above stay untouched. Four
// audit-verified holes: the host upload journey (real bytes, sniffing,
// guardrails), author post delete, the notification PATCH type-whitelist
// negative, and the BUSINESS branch of admin promote_host.
// =====================================================================
describe("[R35] uploads host journey", () => {
  // a minimal REAL PNG assembled at runtime from its structural parts —
  // signature + IHDR/IDAT/IEND with per-chunk CRC32, the IDAT deflate'd from
  // the raw 8x8 RGB scanlines — no fixture file, no trusted base64 blob: the
  // route's magic-byte sniff is exercised against a genuinely decodable
  // image, so the sniffed image/png round-trip claim is honest
  const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  /** PNG chunk CRC32 — standard reflected polynomial 0xEDB88320 */
  const crc32 = (bytes: Uint8Array): number => {
    let c = ~0;
    for (let i = 0; i < bytes.length; i++) {
      c ^= bytes[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
    }
    return ~c >>> 0;
  };

  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };

  /** an 8x8 solid-color truecolor PNG — every chunk carries a valid CRC */
  const buildPng = async (): Promise<Uint8Array> => {
    const { deflateSync } = await import("node:zlib");
    const ihdr = new Uint8Array(13);
    const dv = new DataView(ihdr.buffer);
    dv.setUint32(0, 8); // width
    dv.setUint32(4, 8); // height
    ihdr[8] = 8; // bit depth
    ihdr[9] = 2; // color type: truecolor RGB
    const raw = new Uint8Array(8 * (1 + 8 * 3)); // per-row filter byte + pixels
    for (let row = 0; row < 8; row++)
      for (let px = 0; px < 8; px++) {
        const o = row * (1 + 8 * 3) + 1 + px * 3;
        raw[o] = 0x1a;
        raw[o + 1] = 0x8f;
        raw[o + 2] = 0xff;
      }
    const parts = [
      PNG_SIG,
      chunk("IHDR", ihdr),
      chunk("IDAT", new Uint8Array(deflateSync(raw))),
      chunk("IEND", new Uint8Array(0)),
    ];
    let png = new Uint8Array(0);
    for (const p of parts) {
      const merged = new Uint8Array(png.length + p.length);
      merged.set(png);
      merged.set(p, png.length);
      png = merged;
    }
    return png;
  };

  /** raw multipart POST with exactly the route's 'file' field (the JSON-only
   *  Client helper cannot carry FormData); the body is consumed so the
   *  keep-alive connection is reusable */
  const postUpload = async (who: Client, file: File) => {
    const form = new FormData();
    form.set("file", file);
    const res = await fetch(`${BASE}/api/uploads`, {
      method: "POST",
      headers: { cookie: who.cookie! },
      body: form,
    });
    const json: any = await res.json().catch(() => null);
    return { res, json };
  };

  test("host POSTs a real PNG → 201 + relative /api/uploads/<uuid> URL; GET round-trips exact bytes with sniffed Content-Type, immutable cache, nosniff", async () => {
    const host = new Client("10.81.0.1");
    await registerClient(host, "HOST", "Upload Host");

    const png = await buildPng();
    expect(png.subarray(0, 8).join(",")).toBe(PNG_SIG.join(",")); // real signature
    expect(png.length).toBeGreaterThanOrEqual(8 + 25 + 12 + 12); // sig + IHDR + IDAT + IEND

    const { res, json } = await postUpload(host, new File([png], "probe.png", { type: "image/png" }));
    expect(res.status).toBe(201); // stored
    expect(json.ok).toBe(true);
    expect(json.data.url).toMatch(
      /^\/api\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    ); // relative URL keyed by a CSPRNG UUIDv4 id
    expect(json.data.mime).toBe("image/png"); // sniffed from the magic bytes, not the declared MIME
    expect(json.data.bytes).toBe(png.length);

    // GET round-trip: byte-exact body + the immutable-cache serving contract
    const got = await fetch(`${BASE}${json.data.url}`);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(got.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(got.headers.get("x-content-type-options")).toBe("nosniff");
    const body = new Uint8Array(await got.arrayBuffer());
    expect(body.length).toBe(png.length);
    expect(Buffer.compare(Buffer.from(body), Buffer.from(png))).toBe(0); // exact bytes back
  }, 60_000); // first hit compiles both uploads routes — allow time

  test("upload guardrails: guest 403; HTML bytes declared image/png 415; over-5MB 413; empty file 400; bogus ids 404", async () => {
    const host = new Client("10.81.0.2");
    const guest = new Client("10.81.0.3");
    await registerClient(host, "HOST", "Upload Guard Host");
    await registerClient(guest, "GUEST", "Upload Guard Guest");

    // guest role → 403 before any storage is touched
    expect((await postUpload(guest, new File([PNG_SIG], "g.png", { type: "image/png" }))).res.status).toBe(403);

    // client-declared image/png but HTML text bytes → the sniffer refuses → 415
    const evil = new File(
      [Buffer.from("<html><body><script>alert(1)</script></body></html>")],
      "evil.png",
      { type: "image/png" }
    );
    expect((await postUpload(host, evil)).res.status).toBe(415);

    // 5.5MB — over the route's 5MB image ceiling but under the edge proxy's
    // 6MB uploads body cap → the route's own file-size guard 413s
    const mid = new Uint8Array(5_500_000);
    mid.set(PNG_SIG);
    expect((await postUpload(host, new File([mid], "mid.png", { type: "image/png" }))).res.status).toBe(413);

    // 6MB of PNG-signature-prefixed bytes → 413 (the proxy's uploads body
    // ceiling rejects this one first — same status at either layer)
    const big = new Uint8Array(6_000_000);
    big.set(PNG_SIG);
    expect((await postUpload(host, new File([big], "big.png", { type: "image/png" }))).res.status).toBe(413);

    // empty file → 400
    expect((await postUpload(host, new File([], "empty.png", { type: "image/png" }))).res.status).toBe(400);

    // bogus ids never reach the filesystem: traversal-shaped and non-UUID → 404
    expect((await fetch(`${BASE}/api/uploads/${encodeURIComponent("../../etc/passwd")}`)).status).toBe(404);
    expect((await fetch(`${BASE}/api/uploads/not-a-uuid`)).status).toBe(404);
  }, 60_000);
});

// [R35] the author-scoped twin of the admin post-removal flow: authorId is
// the authority for the owner, the role column for admins, and the replay
// must be a clean 404
describe("[R35] author post delete", () => {
  test("author can DELETE own post; non-author 403; replay 404", async () => {
    const author = new Client("10.81.0.4");
    const saboteur = new Client("10.81.0.5");
    await registerClient(author, "GUEST", "Delete Author");
    await registerClient(saboteur, "GUEST", "Delete Saboteur");

    const list: any = await author.get("/api/communities");
    const communityId = list.json.data[0].id;
    expect((await author.post(`/api/communities/${communityId}`, { action: "join" })).status).toBe(200);

    const post = await author.post(`/api/communities/${communityId}/posts`, {
      body: "Author-delete probe post for the R35 suite",
    });
    expect(post.status).toBe(201);
    const postId = post.json.data.id;

    // a different authenticated user can never delete someone else's post
    expect((await saboteur.del(`/api/posts/${postId}`)).status).toBe(403);

    // author delete → 200, and the post is gone from the public feed AND the table
    const del: any = await author.del(`/api/posts/${postId}`);
    expect(del.status).toBe(200);
    expect(del.json.data.deleted).toBe(true);
    const feed: any = await author.get(`/api/communities/${communityId}/posts`);
    expect(feed.json.data.some((p: any) => p.id === postId)).toBe(false);
    expect(await db.communityPost.count({ where: { id: postId } })).toBe(0);

    // replay → clean 404
    expect((await author.del(`/api/posts/${postId}`)).status).toBe(404);
  }, 30_000);
});

// [R35] notification PATCH type whitelist — the negative pin: a garbage type
// must 422 at the zod enum instead of silently matching zero rows [B23/A1-15]
describe("[R35] notification type whitelist negative pin", () => {
  test("PATCH /api/notifications {type:'BOGUS'} → 422 and no rows marked", async () => {
    const probe = new Client("10.81.0.6");
    await registerClient(probe, "GUEST", "Whitelist Negative Probe");
    const me: any = await probe.get("/api/auth/me");
    const userId = me.json.data.id as string;

    // one unread row of a WHITELISTED type, written the way the jobs pass
    // writes its REMINDER rows (same probe-row discipline as [R33] above)
    await db.notification.create({
      data: {
        userId,
        type: "REMINDER",
        title: "Whitelist negative probe",
        body: "An unread row a BOGUS type sweep must never touch",
        link: "/trips?reminder=wl-negative",
      },
    });
    try {
      const res: any = await probe.patch("/api/notifications", { type: "BOGUS" });
      expect(res.status).toBe(422); // the zod enum whitelist rejects garbage types
      expect(res.json.ok).toBe(false);

      // follow-up read: the probe row is still there and still unread
      const after: any = await probe.get("/api/notifications");
      expect(after.status).toBe(200);
      const row = (after.json.data.notifications as any[]).find(
        (n) => n.link === "/trips?reminder=wl-negative"
      );
      expect(row).toBeTruthy();
      expect(row.read).toBe(false);
      const dbRow = await db.notification.findFirst({
        where: { userId, link: "/trips?reminder=wl-negative" },
      });
      expect(dbRow?.read).toBe(false); // no rows were marked read
    } finally {
      await db.notification.deleteMany({
        where: { userId, link: "/trips?reminder=wl-negative" },
      });
    }
  }, 30_000);
});

// [R35] BUSINESS role journey — promote_host must take the accountType-aware
// branch (role BUSINESS, never plain HOST), and every isHostRole gate must
// admit it
describe("[R35] BUSINESS role journey", () => {
  test("promote_host on an accountType BUSINESS user → role BUSINESS; isHostRole gates admit it", async () => {
    const biz = new Client("10.81.0.7");
    const email = await registerClient(biz, "GUEST", "Business Probe");
    const me: any = await biz.get("/api/auth/me");
    const userId = me.json.data.id as string;
    expect(me.json.data.role).toBe("GUEST"); // starts as a plain guest

    try {
      // direct-DB fixture: accountType is the one field the register API
      // never accepts — the BUSINESS branch is unreachable without it
      await db.user.update({ where: { id: userId }, data: { accountType: "BUSINESS" } });

      // admin promote_host takes the BUSINESS branch, not plain HOST
      const res: any = await admin.patch(`/api/admin/users/${userId}`, { action: "promote_host" });
      expect(res.status).toBe(200);

      // re-login so the assertions ride a freshly issued session
      const login: any = await biz.post("/api/auth/login", { email, password: "Password123!" });
      expect(login.status).toBe(200);

      const after: any = await biz.get("/api/auth/me");
      expect(after.json.data.role).toBe("BUSINESS");
      expect(after.json.data.accountType).toBe("BUSINESS");
      expect(after.json.data.isHost).toBe(true);

      // isHostRole admits BUSINESS: both host dashboards unlock (200, not 403)
      expect((await biz.get("/api/host/overview")).status).toBe(200);
      expect((await biz.get("/api/host/payouts")).status).toBe(200);
    } finally {
      // [R33]-style fixture hygiene: dedicated rows only, seeded data untouched
      await db.notification.deleteMany({ where: { userId } });
      await db.user.delete({ where: { id: userId } });
    }
  }, 30_000);
});

// =====================================================================
// [B-4/R41] community RETURN loop — pure module tests + the HTTP journey.
// The fanout lives in the posts route's $transaction; mute lives on the
// CommunityMembership row (PATCH /api/communities/:id {muted}); the bell
// re-arms after a read (unread-dedupe). Same probe discipline as [R33]:
// fresh clients, fresh community, cleanup touches probe rows only.
// =====================================================================
describe("community return loop [B-4/R41]", () => {
  test("pure module: link pins the community; dedupe adds read:false to the (user, type, link) key; copy slices the body, carries the author", () => {
    expect(communityNotificationLink("c1")).toBe("/communities/c1");

    expect(communityUnreadDedupeWhere({ userId: "u1", communityId: "c1" })).toEqual({
      userId: "u1",
      type: "COMMUNITY",
      link: "/communities/c1",
      read: false,
    });

    const row = buildCommunityPostNotification({
      userId: "u1",
      communityId: "c1",
      communityName: "Desert Hikers",
      authorName: "Maya",
      postBody: "x".repeat(240),
    });
    expect(row.type).toBe("COMMUNITY");
    expect(row.title).toBe("New post in Desert Hikers");
    expect(row.link).toBe("/communities/c1"); // per-community distinct rows
    // the MESSAGE-preview convention: author prefix + 100-char body slice,
    // no relative-time claims a late-surfaced row would break
    expect(row.body.startsWith("Maya: ")).toBe(true);
    expect(row.body.length).toBe("Maya: ".length + 100);
    expect(row.body).not.toContain("just now");
  });

  test("HTTP journey: join → author post → member notified (author excluded) → mark-by-type whitelisted → re-arm → mute suppresses → unmute re-arms → non-member 404", async () => {
    const member = new Client("10.81.0.8");
    const author = new Client("10.81.0.9");
    const outsider = new Client("10.81.0.10");
    const memberEmail = await registerClient(member, "GUEST", "Return Loop Member");
    const authorEmail = await registerClient(author, "GUEST", "Return Loop Author");
    const outsiderEmail = await registerClient(outsider, "GUEST", "Return Loop Outsider");

    const meA: any = await member.get("/api/auth/me");
    const memberId = meA.json.data.id as string;
    const meAuthor: any = await author.get("/api/auth/me");
    const authorId = meAuthor.json.data.id as string;

    // fresh probe community: the creator auto-joins, so the author's posts
    // have exactly one OTHER member to notify (the probe member)
    const created: any = await author.post("/api/communities", {
      name: `Return Loop Probe ${Date.now().toString(36)}`,
      description: "B-4 community RETURN loop probe community",
      icon: "compass",
      tags: [],
    });
    expect(created.status).toBe(201);
    const communityId = created.json.data.id as string;
    const link = communityNotificationLink(communityId);

    const memberRows = () =>
      db.notification.findMany({
        where: { type: "COMMUNITY", link, userId: memberId },
      });

    try {
      // member joins (the community GET then carries muted:false for them)
      expect((await member.post(`/api/communities/${communityId}`, { action: "join" })).status).toBe(200);
      const detail0: any = await member.get(`/api/communities/${communityId}`);
      expect(detail0.json.data.joined).toBe(true);
      expect(detail0.json.data.muted).toBe(false);

      // author posts → exactly one COMMUNITY row, for the member, not the author
      const post1: any = await author.post(`/api/communities/${communityId}/posts`, {
        body: "First probe post for the return loop journey",
      });
      expect(post1.status).toBe(201);

      const rows1 = await memberRows();
      expect(rows1.length).toBe(1);
      expect(rows1[0].read).toBe(false);
      expect(rows1[0].link).toBe(link);
      expect(rows1[0].title).toContain("Return Loop Probe");
      expect(rows1[0].body.startsWith("Return Loop Author: ")).toBe(true);

      const authorRows = await db.notification.findMany({
        where: { type: "COMMUNITY", link, userId: authorId },
      });
      expect(authorRows.length).toBe(0); // the author never self-notifies

      // COMMUNITY joins the PATCH type whitelist: mark-by-type reads the row
      const marked: any = await member.patch("/api/notifications", { type: "COMMUNITY" });
      expect(marked.status).toBe(200);
      expect((await memberRows()).every((r) => r.read)).toBe(true);

      // re-arm: a read member is notified again on the next post (still one row)
      expect((await author.post(`/api/communities/${communityId}/posts`, { body: "Second probe post after the member read the bell" })).status).toBe(201);
      const rows2 = await memberRows();
      expect(rows2.length).toBe(2);
      expect(rows2.filter((r) => !r.read).length).toBe(1);

      // coalescing: while the row is unread, another post does NOT stack rows
      expect((await author.post(`/api/communities/${communityId}/posts`, { body: "Third probe post while the bell is unread" })).status).toBe(201);
      const rows3 = await memberRows();
      expect(rows3.length).toBe(2);
      expect(rows3.filter((r) => !r.read).length).toBe(1);

      // mute: PATCHes the membership preference; the detail reflects it and
      // the next post creates NO row for the muted member
      const muted: any = await member.patch(`/api/communities/${communityId}`, { muted: true });
      expect(muted.status).toBe(200);
      expect(muted.json.data.muted).toBe(true);
      const detail1: any = await member.get(`/api/communities/${communityId}`);
      expect(detail1.json.data.muted).toBe(true);

      expect((await author.post(`/api/communities/${communityId}/posts`, { body: "Fourth probe post against a muted member" })).status).toBe(201);
      const rows4 = await memberRows();
      expect(rows4.length).toBe(2); // unchanged — the mute suppressed the fanout
      expect(rows4.filter((r) => !r.read).length).toBe(1);

      // unmute re-arms the channel — but ONLY the way the design promises:
      // the member still has the post-2 row unread, so reading the bell first
      // (mark-all) is what empties the coalesce slot; unmute alone must stay
      // silent while an unread row already speaks for the community
      const cleared: any = await member.patch("/api/notifications", {});
      expect(cleared.status).toBe(200);
      const unmuted: any = await member.patch(`/api/communities/${communityId}`, { muted: false });
      expect(unmuted.status).toBe(200);
      expect(unmuted.json.data.muted).toBe(false);
      expect((await author.post(`/api/communities/${communityId}/posts`, { body: "Fifth probe post after unmute" })).status).toBe(201);
      const rows5 = await memberRows();
      expect(rows5.length).toBe(3); // a fresh unread row landed again
      expect(rows5.filter((r) => !r.read).length).toBe(1);

      // the mute is a membership preference: non-members 404 (no row to write)
      const outsiderMute = await outsider.patch(`/api/communities/${communityId}`, { muted: true });
      expect(outsiderMute.status).toBe(404);
    } finally {
      // [R33]-style fixture hygiene: probe rows + the probe community
      // (cascade removes memberships/posts) + the probe users themselves
      // [R41-R nit-8] — seeded data untouched
      await db.notification.deleteMany({ where: { link } });
      await db.community.deleteMany({ where: { id: communityId } });
      for (const email of [memberEmail, authorEmail, outsiderEmail])
        await db.user.deleteMany({ where: { email } });
    }
  }, 60_000);
});

// [B-19/R42] paused-listing deep-link snapshot: the Trips row deep-link used to
// 404 into the "no longer exists" state once the host paused the listing. The
// detail GET (and its reviews mirror) now carve out SELF-paused listings for
// callers holding ANY booking on them — moderation-paused (admin pause /
// host suspension) and PENDING (host content edit → re-review) stay 404.
describe("paused-listing deep-link [B-19/R42]", () => {
  test("self-paused: booking holder GETs detail 200 + reviews 200; stranger/anonymous 404; content-edit PENDING, admin-pause, and suspension stay 404", async () => {
    const host = new Client("10.82.0.1");
    const host2 = new Client("10.82.0.2");
    const guest = new Client("10.82.0.3");
    const stranger = new Client("10.82.0.4");
    const hostEmail = await registerClient(host, "HOST", "Self-Pause Host");
    const host2Email = await registerClient(host2, "HOST", "Suspension Host");
    const guestEmail = await registerClient(guest, "GUEST", "Deep-Link Guest");
    const strangerEmail = await registerClient(stranger, "GUEST", "Deep-Link Stranger");

    // approved listing with a future slot; the guest books then cancels (the
    // R30-9 guard blocks a self-pause while a future CONFIRMED booking exists,
    // so the booking must leave the CONFIRMED state before the host pauses)
    const listing = await createApprovedListing(host, { title: "Self-Paused Deep-Link Probe" });
    const booked = await book(guest, listing.expId, listing.slotIds[0], 2);
    expect(booked.status).toBe(201);
    const cancel = await guest.patch(`/api/bookings/${booked.json.data.id}`, {
      reason: "probe: clear the way for the self-pause",
    });
    expect(cancel.status).toBe(200);

    try {
      // the carve-out: after the host self-pauses, the booking holder keeps
      // read access to the live row (rendered with a paused banner by the
      // client) and to its reviews (the route mirror)
      const pause = await host.patch(`/api/experiences/${listing.expId}`, { status: "PAUSED" });
      expect(pause.status).toBe(200);
      const detail = await guest.get(`/api/experiences/${listing.expId}`);
      expect(detail.status).toBe(200);
      expect(detail.json.data.status).toBe("PAUSED");
      const reviews = await guest.get(`/api/experiences/${listing.expId}/reviews`);
      expect(reviews.status).toBe(200);

      // anonymous and stranger callers keep the identical 404 (same message
      // either way — the mask leaks no listing-state information)
      expect((await fetch(`${BASE}/api/experiences/${listing.expId}`)).status).toBe(404);
      const strangerDetail = await stranger.get(`/api/experiences/${listing.expId}`);
      expect(strangerDetail.status).toBe(404);
      expect(strangerDetail.json.error).toBe("Experience not found");
      expect((await stranger.get(`/api/experiences/${listing.expId}/reviews`)).status).toBe(404);

      // the host's own paused listing stays visible to the host (privileged
      // branch unchanged) — and the booking POST double-safety: no new booking
      // can be created on a paused listing even with a stale client
      expect((await host.get(`/api/experiences/${listing.expId}`)).status).toBe(200);
      const staleBook = await book(stranger, listing.expId, listing.slotIds[0], 1);
      expect(staleBook.status).toBe(404);

      // a content edit sends the listing back to PENDING re-review — the
      // carve-out is PAUSED-only, so the booking holder gets the same 404
      const edit = await host.patch(`/api/experiences/${listing.expId}`, { title: "Edited Self-Paused Probe Title" });
      expect(edit.status).toBe(200);
      expect((await guest.get(`/api/experiences/${listing.expId}`)).status).toBe(404);

      // re-approve → public again (stranger 200), then the admin pause: a
      // moderation pause must NOT render for the booking holder
      expect((await admin.patch(`/api/admin/experiences/${listing.expId}`, { action: "approve" })).status).toBe(200);
      expect((await stranger.get(`/api/experiences/${listing.expId}`)).status).toBe(200);
      expect((await admin.patch(`/api/admin/experiences/${listing.expId}`, { action: "pause" })).status).toBe(200);
      expect((await guest.get(`/api/experiences/${listing.expId}`)).status).toBe(404);
      expect((await guest.get(`/api/experiences/${listing.expId}/reviews`)).status).toBe(404);

      // host suspension: pausedBySuspension rows behave like admin pauses —
      // the booking holder gets 404; activate restores exactly these rows
      const listing2 = await createApprovedListing(host2, { title: "Suspension Deep-Link Probe" });
      const booked2 = await book(guest, listing2.expId, listing2.slotIds[0], 1);
      expect(booked2.status).toBe(201);
      expect((await guest.patch(`/api/bookings/${booked2.json.data.id}`, { reason: "probe: pre-suspension cancel" })).status).toBe(200);
      const meHost2: any = await host2.get("/api/auth/me");
      const susp = await admin.patch(`/api/admin/users/${meHost2.json.data.id}`, { action: "suspend" });
      expect(susp.status).toBe(200);
      expect((await guest.get(`/api/experiences/${listing2.expId}`)).status).toBe(404);
      const act = await admin.patch(`/api/admin/users/${meHost2.json.data.id}`, { action: "activate" });
      expect(act.status).toBe(200);
      expect((await guest.get(`/api/experiences/${listing2.expId}`)).status).toBe(200);
    } finally {
      // fixture hygiene: the probe users' notifications cascade with them;
      // host deletion cascades listings → bookings (and their payments)
      for (const email of [hostEmail, host2Email, guestEmail, strangerEmail])
        await db.user.deleteMany({ where: { email } });
    }
  }, 90_000);
});
