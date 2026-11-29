/**
 * Moderation access control, the audit log and the closed kit paths — against a REAL Postgres
 * database (`<DATABASE_URL db>_test_mod_access`, recreated empty on every run).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupModeration, TIMEOUT } from "./helpers/moderation";

import type { ModerationContext, SignedInUser } from "./helpers/moderation";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

let ctx: ModerationContext;
let admin: SignedInUser;
let guest: SignedInUser;
let host: SignedInUser;
let suspendedAdmin: SignedInUser;

/** Every moderation mutation. Ids are fake: the guards must refuse before any handler runs. */
const MUTATIONS: [string, string, unknown][] = [
  ["POST", "/moderation/listings/x/approve", { version: 1 }],
  ["POST", "/moderation/listings/x/reject", { version: 1, reason: "no good" }],
  ["POST", "/moderation/listings/x/suspend", { version: 1, reason: "no good" }],
  ["POST", "/moderation/listings/x/restore", { version: 1 }],
  ["POST", "/moderation/users/x/role", { role: "HOST" }],
  ["POST", "/moderation/users/x/revoke-sessions", { reason: "lost phone" }],
  [
    "POST",
    "/moderation/reports/x/resolve",
    { action: "DISMISS", reason: "not a problem" },
  ],
  ["POST", "/moderation/content/post/x/hide", { reason: "rude post" }],
  ["POST", "/moderation/content/review/x/restore", { reason: "was fine" }],
  ["POST", "/moderation/payouts/x/approve", { reference: "TRX-0001" }],
  ["POST", "/moderation/payouts/x/reject", { reason: "wrong iban" }],
  ["POST", "/admin/users/x/ban", {}],
  ["POST", "/admin/users/x/unban", undefined],
];

const READS = [
  "/moderation/overview",
  "/moderation/listings",
  "/moderation/users",
  "/moderation/reports",
  "/moderation/content",
  "/moderation/payouts",
  "/moderation/audit",
];

/** The refusal must be the disabled path (404), not a typo or a missing permission. */
const refusal = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return (error as { status?: string }).status;
  }
  return "ALLOWED";
};

const auditCount = () => ctx.db.$count(ctx.schema.adminAuditLog);

beforeAll(async () => {
  ctx = await setupModeration("mod_access");
  admin = await ctx.signIn("admin@mod.local", "ADMIN");
  guest = await ctx.signIn("guest@mod.local", "GUEST");
  host = await ctx.signIn("host@mod.local", "HOST");
  suspendedAdmin = await ctx.signIn("banned-admin@mod.local", "ADMIN");
  await ctx.db
    .update(ctx.schema.user)
    .set({ banned: true })
    .where(ctx.eq(ctx.schema.user.id, suspendedAdmin.id));
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("moderation guards", () => {
  it.each(MUTATIONS)(
    "%s %s: guest and host get 403, anonymous 401, suspended admin 403",
    async (method, path, json) => {
      const before = await auditCount();
      const init = { method, json };

      expect((await ctx.call(path, guest, init)).status).toBe(403);
      expect((await ctx.call(path, host, init)).status).toBe(403);
      expect((await ctx.call(path, null, init)).status).toBe(401);
      expect((await ctx.call(path, suspendedAdmin, init)).status).toBe(403);
      expect(await auditCount()).toBe(before);
    },
    TIMEOUT,
  );

  it.each(READS)(
    "GET %s is admin only",
    async (path) => {
      expect((await ctx.call(path, guest)).status).toBe(403);
      expect((await ctx.call(path, null)).status).toBe(401);
      expect((await ctx.call(path, suspendedAdmin)).status).toBe(403);
      expect((await ctx.call(path, admin)).status).toBe(200);
    },
    TIMEOUT,
  );

  it(
    "deny a demoted admin even while the cookie cache still says ADMIN",
    async () => {
      const temp = await ctx.signIn("demoted@mod.local", "ADMIN");
      expect((await ctx.call("/moderation/overview", temp)).status).toBe(200);

      await ctx.db
        .update(ctx.schema.user)
        .set({ role: "GUEST" })
        .where(ctx.eq(ctx.schema.user.id, temp.id));

      expect((await ctx.call("/moderation/overview", temp)).status).toBe(403);
    },
    TIMEOUT,
  );
});

describe("kit admin mutations that bypass the audit log are closed", () => {
  it(
    "refuse role, password, name, session, create and impersonation calls",
    async () => {
      const headers = new Headers({ cookie: admin.cookie });
      const results = await Promise.all([
        refusal(() =>
          ctx.auth.api.setRole({
            body: { userId: guest.id, role: "ADMIN" },
            headers,
          }),
        ),
        refusal(() =>
          ctx.auth.api.setUserPassword({
            body: { userId: guest.id, newPassword: "Another-Passw0rd!" },
            headers,
          }),
        ),
        refusal(() =>
          ctx.auth.api.adminUpdateUser({
            body: { userId: guest.id, data: { name: "Hacked" } },
            headers,
          }),
        ),
        refusal(() =>
          ctx.auth.api.revokeUserSessions({
            body: { userId: guest.id },
            headers,
          }),
        ),
        refusal(() =>
          ctx.auth.api.impersonateUser({
            body: { userId: guest.id },
            headers,
          }),
        ),
        refusal(() =>
          ctx.auth.api.createUser({
            body: {
              email: "made@mod.local",
              password: "Another-Passw0rd!",
              name: "Made",
              role: "ADMIN",
            },
            headers,
          }),
        ),
      ]);

      expect(results).toEqual(Array<string>(6).fill("NOT_FOUND"));

      const row = await ctx.db.query.user.findFirst({
        where: (user, { eq }) => eq(user.id, guest.id),
      });
      expect(row?.role).toBe("GUEST");
      expect(row?.name).toBe("guest");
    },
    TIMEOUT,
  );
});

describe("audit log", () => {
  it(
    "lists newest first, filters by actor, action, target and date, and is read only",
    async () => {
      const { adminAuditLog } = ctx.schema;
      await ctx.db.insert(adminAuditLog).values([
        {
          actorId: admin.id,
          actorName: "Layla",
          action: "payout.approve",
          targetType: "payout",
          targetId: "pay-1",
          createdAt: new Date("2026-01-10T10:00:00Z"),
        },
        {
          actorId: "someone-else",
          actorName: "Omar",
          action: "experience.reject",
          targetType: "experience",
          targetId: "exp-1",
          createdAt: new Date("2026-01-12T23:30:00Z"),
        },
      ]);

      const list = async (query: string) => {
        const response = await ctx.call(`/moderation/audit${query}`, admin);
        expect(response.status).toBe(200);
        return (await response.json()) as {
          items: { action: string; actorName: string }[];
          total: number;
        };
      };

      const all = await list("");
      expect(all.items[0]?.action).toBe("experience.reject");

      expect((await list("?actor=lay")).items.map((i) => i.action)).toEqual([
        "payout.approve",
      ]);
      expect((await list("?action=experience.")).total).toBe(1);
      expect((await list("?targetType=payout&targetId=pay-1")).total).toBe(1);
      expect((await list("?from=2026-01-11")).items[0]?.actorName).toBe("Omar");
      /* Days are Riyadh days (the zone the table shows): 23:30Z on the 12th is 02:30 on the 13th. */
      expect((await list("?from=2026-01-13&to=2026-01-13")).total).toBe(1);
      expect((await list("?from=2026-01-12&to=2026-01-12")).total).toBe(0);
      expect((await list("?from=2026-01-10&to=2026-01-10")).total).toBe(1);
      expect((await list("?to=2026-01-09")).total).toBe(0);

      expect(
        (
          await ctx.call("/moderation/audit", admin, {
            method: "POST",
            json: {},
          })
        ).status,
      ).toBeGreaterThanOrEqual(404);
      expect(
        (await ctx.call("/moderation/audit/x", admin, { method: "DELETE" }))
          .status,
      ).toBeGreaterThanOrEqual(404);
    },
    TIMEOUT,
  );
});

describe("overview", () => {
  it(
    "counts real rows: pending listings, open reports, pending payouts, new users and GMV",
    async () => {
      const { makeBooking, makeExperience } =
        await import("./helpers/moderation");
      const exp = await makeExperience(ctx, host.id, { status: "PENDING" });
      await makeExperience(ctx, host.id, { status: "APPROVED" });
      await makeBooking(ctx, { guestId: guest.id, experience: exp });
      await ctx.db.insert(ctx.schema.report).values({
        reporterId: guest.id,
        targetType: "EXPERIENCE",
        targetId: exp.id,
        reason: "misleading",
      });
      await ctx.db.insert(ctx.schema.payout).values({
        hostId: host.id,
        amountHalalas: 50_000,
        operationKey: "overview-1",
      });

      const response = await ctx.call("/moderation/overview", admin);
      const data = (await response.json()) as {
        pendingListings: number;
        openReports: number;
        pendingPayouts: number;
        pendingPayoutsHalalas: number;
        last7: { newUsers: number; bookings: number; gmvHalalas: number };
        last30: { newUsers: number; bookings: number; gmvHalalas: number };
      };

      expect(data.pendingListings).toBe(1);
      expect(data.openReports).toBe(1);
      expect(data.pendingPayouts).toBe(1);
      expect(data.pendingPayoutsHalalas).toBe(50_000);
      expect(data.last7.newUsers).toBeGreaterThanOrEqual(4);
      expect(data.last7.bookings).toBe(1);
      expect(data.last7.gmvHalalas).toBe(22_400);
      expect(data.last30.gmvHalalas).toBe(22_400);
    },
    TIMEOUT,
  );
});
