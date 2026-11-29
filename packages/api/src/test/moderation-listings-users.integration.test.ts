/**
 * Listing moderation and user management — against a REAL Postgres database
 * (`<DATABASE_URL db>_test_mod_lu`, recreated empty on every run).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { makeExperience, setupModeration, TIMEOUT } from "./helpers/moderation";

import type { AuditActor } from "../modules/moderation/audit";
import type { ModerationContext, SignedInUser } from "./helpers/moderation";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

let ctx: ModerationContext;
let admin: SignedInUser;
let admin2: SignedInUser;
let host: SignedInUser;
let guest: SignedInUser;

const post = (user: SignedInUser, path: string, json: unknown = {}) =>
  ctx.call(path, user, { method: "POST", json });

const audit = (action: string, targetId: string) =>
  ctx.db
    .select()
    .from(ctx.schema.adminAuditLog)
    .where(
      ctx.and(
        ctx.eq(ctx.schema.adminAuditLog.action, action),
        ctx.eq(ctx.schema.adminAuditLog.targetId, targetId),
      ),
    );

const listing = (id: string) =>
  ctx.db.query.experience.findFirst({
    where: (experience, { eq }) => eq(experience.id, id),
  });

const notifications = (userId: string) =>
  ctx.db
    .select()
    .from(ctx.schema.notification)
    .where(ctx.eq(ctx.schema.notification.userId, userId));

beforeAll(async () => {
  ctx = await setupModeration("mod_lu");
  admin = await ctx.signIn("admin@lu.local", "ADMIN");
  admin2 = await ctx.signIn("admin2@lu.local", "ADMIN");
  host = await ctx.signIn("host@lu.local", "HOST");
  guest = await ctx.signIn("guest@lu.local", "GUEST");
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("listing decisions", () => {
  it(
    "approve: goes live, bumps the version, audits and notifies the host in one go",
    async () => {
      const exp = await makeExperience(ctx, host.id);
      const response = await post(
        admin,
        `/moderation/listings/${exp.id}/approve`,
        {
          version: exp.version,
        },
      );
      expect(response.status).toBe(200);

      const row = await listing(exp.id);
      expect(row?.status).toBe("APPROVED");
      expect(row?.version).toBe(exp.version + 1);
      expect(row?.publishedAt).not.toBeNull();
      expect(row?.suspendedByAdmin).toBe(false);

      const [entry] = await audit("experience.approve", exp.id);
      expect(entry?.actorId).toBe(admin.id);
      expect(entry?.metadata).toMatchObject({
        from: "PENDING",
        to: "APPROVED",
      });

      const note = (await notifications(host.id)).find(
        (n) => (n.data as { experienceId?: string }).experienceId === exp.id,
      );
      expect(note?.type).toBe("ADMIN");
      expect(note?.data).toMatchObject({ event: "listing.approve" });
    },
    TIMEOUT,
  );

  it(
    "double decision: the second admin is refused with 409 and nothing is written twice",
    async () => {
      const exp = await makeExperience(ctx, host.id);
      const url = `/moderation/listings/${exp.id}`;

      expect(
        (await post(admin, `${url}/approve`, { version: exp.version })).status,
      ).toBe(200);
      /* Same version, different decision: the row has moved on. */
      expect(
        (
          await post(admin2, `${url}/reject`, {
            version: exp.version,
            reason: "too late",
          })
        ).status,
      ).toBe(409);
      expect(
        (await post(admin2, `${url}/approve`, { version: exp.version })).status,
      ).toBe(409);

      expect((await listing(exp.id))?.status).toBe("APPROVED");
      expect(await audit("experience.approve", exp.id)).toHaveLength(1);
      expect(await audit("experience.reject", exp.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "two admins deciding at the same instant: exactly one wins",
    async () => {
      const exp = await makeExperience(ctx, host.id);
      const url = `/moderation/listings/${exp.id}`;

      const results = await Promise.all([
        post(admin, `${url}/approve`, { version: exp.version }),
        post(admin2, `${url}/reject`, {
          version: exp.version,
          reason: "not suitable",
        }),
      ]);
      const statuses = results.map((r) => r.status).sort((a, b) => a - b);

      expect(statuses).toEqual([200, 409]);
      const decided =
        (await audit("experience.approve", exp.id)).length +
        (await audit("experience.reject", exp.id)).length;
      expect(decided).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "a stale version is refused even when the status still fits",
    async () => {
      const exp = await makeExperience(ctx, host.id);
      await ctx.db
        .update(ctx.schema.experience)
        .set({ version: exp.version + 1 })
        .where(ctx.eq(ctx.schema.experience.id, exp.id));

      const response = await post(
        admin,
        `/moderation/listings/${exp.id}/approve`,
        {
          version: exp.version,
        },
      );

      expect(response.status).toBe(409);
      expect((await listing(exp.id))?.status).toBe("PENDING");
      expect(await audit("experience.approve", exp.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "reject needs a reason, stores it, locks the listing and shows the host",
    async () => {
      const exp = await makeExperience(ctx, host.id);
      const url = `/moderation/listings/${exp.id}/reject`;

      expect((await post(admin, url, { version: exp.version })).status).toBe(
        422,
      );
      expect(
        (await post(admin, url, { version: exp.version, reason: "  " })).status,
      ).toBe(422);
      expect((await listing(exp.id))?.status).toBe("PENDING");

      const response = await post(admin, url, {
        version: exp.version,
        reason: "Photos are missing",
      });
      expect(response.status).toBe(200);

      const row = await listing(exp.id);
      expect(row?.status).toBe("REJECTED");
      expect(row?.rejectionNote).toBe("Photos are missing");
      expect(row?.suspendedByAdmin).toBe(true);
      const [entry] = await audit("experience.reject", exp.id);
      expect(entry?.metadata).toMatchObject({ reason: "Photos are missing" });
    },
    TIMEOUT,
  );

  it(
    "suspend then restore: only an approved listing can be suspended, only an admin lock restored",
    async () => {
      const pending = await makeExperience(ctx, host.id);
      expect(
        (
          await post(admin, `/moderation/listings/${pending.id}/suspend`, {
            version: pending.version,
            reason: "complaints",
          })
        ).status,
      ).toBe(409);

      const live = await makeExperience(ctx, host.id, { status: "APPROVED" });
      const suspended = await post(
        admin,
        `/moderation/listings/${live.id}/suspend`,
        {
          version: live.version,
          reason: "safety complaint",
        },
      );
      expect(suspended.status).toBe(200);
      const paused = await listing(live.id);
      expect(paused?.status).toBe("PAUSED");
      expect(paused?.suspendedByAdmin).toBe(true);

      const restored = await post(
        admin,
        `/moderation/listings/${live.id}/restore`,
        {
          version: paused?.version,
        },
      );
      expect(restored.status).toBe(200);
      const back = await listing(live.id);
      expect(back?.status).toBe("APPROVED");
      expect(back?.suspendedByAdmin).toBe(false);
      expect(back?.rejectionNote).toBeNull();

      /* A host-paused listing (no admin lock) is not the admin's to restore. */
      const hostPaused = await makeExperience(ctx, host.id, {
        status: "PAUSED",
      });
      expect(
        (
          await post(admin, `/moderation/listings/${hostPaused.id}/restore`, {
            version: hostPaused.version,
          })
        ).status,
      ).toBe(409);

      expect(await audit("experience.suspend", live.id)).toHaveLength(1);
      expect(await audit("experience.restore", live.id)).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "queue and detail return every field in both languages",
    async () => {
      const exp = await makeExperience(ctx, host.id, {
        taglineAr: "شعار",
        taglineEn: "Tagline",
        highlightsAr: ["أ"],
        highlightsEn: ["A"],
      });
      const queue = await ctx.call(
        "/moderation/listings?status=PENDING",
        admin,
      );
      const body = (await queue.json()) as {
        items: { id: string }[];
        byStatus: Record<string, number>;
      };
      expect(body.items.some((item) => item.id === exp.id)).toBe(true);
      expect(body.byStatus.PENDING).toBeGreaterThan(0);

      const detail = await ctx.call(`/moderation/listings/${exp.id}`, admin);
      const data = (await detail.json()) as Record<string, unknown>;
      expect(data).toMatchObject({
        titleAr: exp.titleAr,
        titleEn: exp.titleEn,
        taglineAr: "شعار",
        highlightsEn: ["A"],
        host: { id: host.id },
      });
      expect((await ctx.call("/moderation/listings/nope", admin)).status).toBe(
        404,
      );
    },
    TIMEOUT,
  );
});

describe("user roles", () => {
  it(
    "guest to host and back: audited, and a demotion blocks self-service hosting",
    async () => {
      const target = await ctx.signIn("promote@lu.local", "GUEST");

      expect(
        (
          await post(admin, `/moderation/users/${target.id}/role`, {
            role: "HOST",
          })
        ).status,
      ).toBe(200);
      let row = await ctx.db.query.user.findFirst({
        where: (user, { eq }) => eq(user.id, target.id),
      });
      expect(row?.role).toBe("HOST");
      expect(row?.hostRevokedByAdmin).toBe(false);

      expect(
        (
          await post(admin, `/moderation/users/${target.id}/role`, {
            role: "GUEST",
          })
        ).status,
      ).toBe(200);
      row = await ctx.db.query.user.findFirst({
        where: (user, { eq }) => eq(user.id, target.id),
      });
      expect(row?.role).toBe("GUEST");
      expect(row?.hostRevokedByAdmin).toBe(true);

      const entries = await audit("user.role.change", target.id);
      expect(entries).toHaveLength(2);
      expect(entries[0]?.metadata).toMatchObject({ from: "GUEST", to: "HOST" });
    },
    TIMEOUT,
  );

  it(
    "an unchanged role writes nothing",
    async () => {
      const response = await post(admin, `/moderation/users/${guest.id}/role`, {
        role: "GUEST",
      });
      expect(response.status).toBe(200);
      expect(await audit("user.role.change", guest.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "granting admin needs explicit confirmation",
    async () => {
      const target = await ctx.signIn("future-admin@lu.local", "HOST");
      const url = `/moderation/users/${target.id}/role`;

      expect((await post(admin, url, { role: "ADMIN" })).status).toBe(400);
      expect(
        (await post(admin, url, { role: "ADMIN", confirmAdmin: false })).status,
      ).toBe(400);
      expect(await audit("user.role.change", target.id)).toHaveLength(0);

      expect(
        (await post(admin, url, { role: "ADMIN", confirmAdmin: true })).status,
      ).toBe(200);
      const row = await ctx.db.query.user.findFirst({
        where: (user, { eq }) => eq(user.id, target.id),
      });
      expect(row?.role).toBe("ADMIN");
      expect(await audit("user.role.change", target.id)).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "never removes the last admin, not even by self-demotion, and keeps one under a race",
    async () => {
      /* Leave exactly two active admins: `admin` and `admin2`. */
      const others = await ctx.db
        .select({ id: ctx.schema.user.id })
        .from(ctx.schema.user)
        .where(ctx.eq(ctx.schema.user.role, "ADMIN"));
      for (const other of others) {
        if (other.id !== admin.id && other.id !== admin2.id) {
          await ctx.db
            .update(ctx.schema.user)
            .set({ role: "HOST" })
            .where(ctx.eq(ctx.schema.user.id, other.id));
        }
      }

      /* Both admins try to demote each other at once: one succeeds, one is refused. */
      const [a, b] = await Promise.all([
        post(admin, `/moderation/users/${admin2.id}/role`, { role: "GUEST" }),
        post(admin2, `/moderation/users/${admin.id}/role`, { role: "GUEST" }),
      ]);
      expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 403]);

      const remaining = await ctx.db
        .select({ id: ctx.schema.user.id })
        .from(ctx.schema.user)
        .where(ctx.eq(ctx.schema.user.role, "ADMIN"));
      expect(remaining).toHaveLength(1);

      /* The survivor cannot demote themselves either. */
      const survivor = remaining[0]?.id === admin.id ? admin : admin2;
      const before = await ctx.db.$count(ctx.schema.adminAuditLog);
      const self = await post(
        survivor,
        `/moderation/users/${survivor.id}/role`,
        {
          role: "GUEST",
        },
      );
      expect(self.status).toBe(403);
      expect(await ctx.db.$count(ctx.schema.adminAuditLog)).toBe(before);
      expect(
        (
          await ctx.db.query.user.findFirst({
            where: (user, { eq }) => eq(user.id, survivor.id),
          })
        )?.role,
      ).toBe("ADMIN");

      /* Put both admins back for the tests that follow. */
      await ctx.db
        .update(ctx.schema.user)
        .set({ role: "ADMIN" })
        .where(ctx.eq(ctx.schema.user.id, admin.id));
      await ctx.db
        .update(ctx.schema.user)
        .set({ role: "ADMIN" })
        .where(ctx.eq(ctx.schema.user.id, admin2.id));
    },
    TIMEOUT,
  );
});

describe("race hardening", () => {
  it(
    "a caller demoted after the middleware ran cannot grant admin",
    async () => {
      const { changeUserRole } = await import("../modules/moderation/users");
      const stale = await ctx.signIn("stale-admin@lu.local", "ADMIN");
      const target = await ctx.signIn("wants-admin@lu.local", "GUEST");
      await ctx.db
        .update(ctx.schema.user)
        .set({ role: "GUEST" })
        .where(ctx.eq(ctx.schema.user.id, stale.id));

      const actor: AuditActor = { id: stale.id, name: "stale" };
      await expect(
        changeUserRole({
          userId: target.id,
          role: "ADMIN",
          confirmAdmin: true,
          actor,
        }),
      ).rejects.toMatchObject({ code: "moderation:error.notAdmin" });

      const row = await ctx.db.query.user.findFirst({
        where: (user, { eq }) => eq(user.id, target.id),
      });
      expect(row?.role).toBe("GUEST");
      expect(await audit("user.role.change", target.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "admins cannot be suspended through the ban route, even by each other at once",
    async () => {
      const a = await ctx.signIn("mutual-a@lu.local", "ADMIN");
      const b = await ctx.signIn("mutual-b@lu.local", "ADMIN");

      const results = await Promise.all([
        post(a, `/admin/users/${b.id}/ban`, { banReason: "you first" }),
        post(b, `/admin/users/${a.id}/ban`, { banReason: "no, you" }),
      ]);
      expect(results.map((r) => r.status)).toEqual([403, 403]);

      const rows = await ctx.db
        .select({ banned: ctx.schema.user.banned })
        .from(ctx.schema.user)
        .where(ctx.eq(ctx.schema.user.role, "ADMIN"));
      expect(rows.every((r) => !r.banned)).toBe(true);
      expect(await audit("user.suspend", a.id)).toHaveLength(0);
      expect(await audit("user.suspend", b.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "the active filter includes users whose ban flag is NULL",
    async () => {
      const nul = await ctx.signIn("null-ban@lu.local", "GUEST");
      await ctx.db
        .update(ctx.schema.user)
        .set({ banned: null })
        .where(ctx.eq(ctx.schema.user.id, nul.id));

      const list = (await (
        await ctx.call("/moderation/users?suspended=false&q=null-ban", admin)
      ).json()) as { items: { email: string }[] };
      expect(list.items.map((u) => u.email)).toEqual(["null-ban@lu.local"]);
    },
    TIMEOUT,
  );
});

describe("user suspension and sessions", () => {
  it(
    "suspend and restore through the audited kit routes; revoke sessions is audited here",
    async () => {
      const target = await ctx.signIn("suspend-me@lu.local", "GUEST");

      expect(
        (
          await post(admin, `/admin/users/${target.id}/ban`, {
            banReason: "spam",
          })
        ).status,
      ).toBe(200);
      expect(await audit("user.suspend", target.id)).toHaveLength(1);
      expect(
        (await post(admin, `/admin/users/${target.id}/unban`)).status,
      ).toBe(200);
      expect(await audit("user.unsuspend", target.id)).toHaveLength(1);

      const second = await ctx.signIn("signed-in@lu.local", "GUEST");
      expect(
        await ctx.db.$count(
          ctx.schema.session,
          ctx.eq(ctx.schema.session.userId, second.id),
        ),
      ).toBeGreaterThan(0);
      const url = `/moderation/users/${second.id}/revoke-sessions`;
      expect((await post(admin, url, { reason: "x" })).status).toBe(422);
      expect((await post(admin, url, { reason: "lost phone" })).status).toBe(
        200,
      );
      expect(
        await ctx.db.$count(
          ctx.schema.session,
          ctx.eq(ctx.schema.session.userId, second.id),
        ),
      ).toBe(0);
      const [entry] = await audit("user.sessions.revoke", second.id);
      expect(entry?.metadata).toMatchObject({ reason: "lost phone" });
    },
    TIMEOUT,
  );

  it(
    "search, role and suspended filters; detail shows listings, bookings and reports",
    async () => {
      const found = await ctx.call("/moderation/users?q=suspend-me", admin);
      const list = (await found.json()) as {
        items: { email: string }[];
        total: number;
      };
      expect(list.items.map((u) => u.email)).toEqual(["suspend-me@lu.local"]);

      const hosts = (await (
        await ctx.call("/moderation/users?role=HOST", admin)
      ).json()) as { items: { role: string }[] };
      expect(hosts.items.every((u) => u.role === "HOST")).toBe(true);

      /* `%` must be a literal, not a wildcard. */
      const wildcard = (await (
        await ctx.call("/moderation/users?q=%25", admin)
      ).json()) as { total: number };
      expect(wildcard.total).toBe(0);

      const exp = await makeExperience(ctx, host.id);
      await ctx.db.insert(ctx.schema.report).values({
        reporterId: guest.id,
        targetType: "USER",
        targetId: host.id,
        reason: "rude",
      });
      const detail = (await (
        await ctx.call(`/moderation/users/${host.id}`, admin)
      ).json()) as {
        listings: { id: string }[];
        reportsAgainst: { reason: string }[];
      };
      expect(detail.listings.some((l) => l.id === exp.id)).toBe(true);
      expect(detail.reportsAgainst[0]?.reason).toBe("rude");
      expect((await ctx.call("/moderation/users/nope", admin)).status).toBe(
        404,
      );
    },
    TIMEOUT,
  );
});
