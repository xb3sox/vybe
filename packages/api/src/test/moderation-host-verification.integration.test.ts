/**
 * Admin-only "verified host" mark (#120) — against a REAL Postgres database
 * (`<DATABASE_URL db>_test_mod_hv`, recreated empty on every run).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupModeration, TIMEOUT } from "./helpers/moderation";

import type { ModerationContext, SignedInUser } from "./helpers/moderation";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

let ctx: ModerationContext;
let admin: SignedInUser;
let host: SignedInUser;
let guest: SignedInUser;

const REASON = "Checked ID in person";

const url = (id: string) => `/moderation/users/${id}/host-verification`;

const post = (user: SignedInUser, path: string, json: unknown = {}) =>
  ctx.call(path, user, { method: "POST", json });

const verify = (user: SignedInUser, id: string, verified: boolean) =>
  post(user, url(id), { verified, reason: REASON });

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

const mark = (userId: string) =>
  ctx.db
    .select()
    .from(ctx.schema.hostVerification)
    .where(ctx.eq(ctx.schema.hostVerification.userId, userId));

let seq = 0;
const newHost = () => {
  seq += 1;
  return ctx.signIn(`host${seq}@hv.local`, "HOST");
};

beforeAll(async () => {
  ctx = await setupModeration("mod_hv");
  admin = await ctx.signIn("admin@hv.local", "ADMIN");
  host = await ctx.signIn("host@hv.local", "HOST");
  guest = await ctx.signIn("guest@hv.local", "GUEST");
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("host verification", () => {
  it(
    "admin sets and clears it: 200, one audit row each, shown on the user detail",
    async () => {
      const target = await newHost();

      const set = await verify(admin, target.id, true);
      expect(set.status).toBe(200);
      const body = (await set.json()) as { hostVerifiedAt: string | null };
      expect(body.hostVerifiedAt).not.toBeNull();

      const [row] = await mark(target.id);
      expect(row?.verifiedById).toBe(admin.id);

      const detail = (await (
        await ctx.call(`/moderation/users/${target.id}`, admin)
      ).json()) as { hostVerifiedAt: string | null };
      expect(detail.hostVerifiedAt).toBe(row?.verifiedAt.toISOString());

      const [entry] = await audit("host.verify", target.id);
      expect(entry?.actorId).toBe(admin.id);
      expect(entry?.metadata).toMatchObject({ reason: REASON });

      const cleared = await verify(admin, target.id, false);
      expect(cleared.status).toBe(200);
      expect(await mark(target.id)).toHaveLength(0);
      expect(await audit("host.unverify", target.id)).toHaveLength(1);

      const after = (await (
        await ctx.call(`/moderation/users/${target.id}`, admin)
      ).json()) as { hostVerifiedAt: string | null };
      expect(after.hostVerifiedAt).toBeNull();
    },
    TIMEOUT,
  );

  it(
    "replaying the same state returns 200 and writes one audit row",
    async () => {
      const target = await newHost();

      for (const _ of [1, 2, 3]) {
        expect((await verify(admin, target.id, true)).status).toBe(200);
      }
      expect(await audit("host.verify", target.id)).toHaveLength(1);
      expect(await mark(target.id)).toHaveLength(1);

      for (const _ of [1, 2]) {
        expect((await verify(admin, target.id, false)).status).toBe(200);
      }
      expect(await audit("host.unverify", target.id)).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "guest and host callers get 403 (a host cannot verify themself)",
    async () => {
      expect((await verify(guest, host.id, true)).status).toBe(403);
      expect((await verify(host, host.id, true)).status).toBe(403);
      expect(await mark(host.id)).toHaveLength(0);
      expect(await audit("host.verify", host.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "target guest (or suspended host) gets 409 notAHost and nothing is written",
    async () => {
      const response = await verify(admin, guest.id, true);
      expect(response.status).toBe(409);
      expect(((await response.json()) as { code?: string }).code).toBe(
        "moderation:error.notAHost",
      );

      const banned = await newHost();
      await ctx.db
        .update(ctx.schema.user)
        .set({ banned: true })
        .where(ctx.eq(ctx.schema.user.id, banned.id));
      expect((await verify(admin, banned.id, true)).status).toBe(409);

      expect(await mark(guest.id)).toHaveLength(0);
      expect(await mark(banned.id)).toHaveLength(0);
      expect(await audit("host.verify", guest.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "a short reason or a missing flag is rejected (422)",
    async () => {
      const target = await newHost();
      expect(
        (await post(admin, url(target.id), { verified: true, reason: "ok" }))
          .status,
      ).toBe(422);
      expect(
        (await post(admin, url(target.id), { reason: REASON })).status,
      ).toBe(422);
      expect(await mark(target.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "demoting the host to guest removes the mark in the same change",
    async () => {
      const target = await newHost();
      expect((await verify(admin, target.id, true)).status).toBe(200);

      const response = await post(
        admin,
        `/moderation/users/${target.id}/role`,
        { role: "GUEST" },
      );
      expect(response.status).toBe(200);
      expect(await mark(target.id)).toHaveLength(0);

      const [entry] = await audit("user.role.change", target.id);
      expect(entry?.metadata).toMatchObject({ hostUnverified: true });

      /* Promoting back does not bring the mark back. */
      expect(
        (
          await post(admin, `/moderation/users/${target.id}/role`, {
            role: "HOST",
          })
        ).status,
      ).toBe(200);
      expect(await mark(target.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "deleting the account removes the mark",
    async () => {
      const target = await newHost();
      expect((await verify(admin, target.id, true)).status).toBe(200);

      const response = await post(
        admin,
        `/moderation/users/${target.id}/delete`,
        { reason: "PDPL deletion request" },
      );
      expect(response.status).toBe(200);
      expect(await mark(target.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "a caller demoted or suspended after the middleware ran cannot change the mark",
    async () => {
      const { setHostVerification } =
        await import("../modules/moderation/host-verification");
      const demoted = await ctx.signIn("demoted-admin@hv.local", "ADMIN");
      const suspended = await ctx.signIn("suspended-admin@hv.local", "ADMIN");
      await ctx.db
        .update(ctx.schema.user)
        .set({ role: "GUEST" })
        .where(ctx.eq(ctx.schema.user.id, demoted.id));
      await ctx.db
        .update(ctx.schema.user)
        .set({ banned: true })
        .where(ctx.eq(ctx.schema.user.id, suspended.id));

      const target = await newHost();
      for (const stale of [demoted, suspended]) {
        await expect(
          setHostVerification({
            userId: target.id,
            verified: true,
            reason: REASON,
            actor: { id: stale.id, name: "stale" },
          }),
        ).rejects.toMatchObject({ code: "moderation:error.notAdmin" });
      }
      expect(await mark(target.id)).toHaveLength(0);

      expect((await verify(admin, target.id, true)).status).toBe(200);
      await expect(
        setHostVerification({
          userId: target.id,
          verified: false,
          reason: REASON,
          actor: { id: demoted.id, name: "stale" },
        }),
      ).rejects.toMatchObject({ code: "moderation:error.notAdmin" });
      expect(await mark(target.id)).toHaveLength(1);
    },
    TIMEOUT,
  );
});

const MODULES = join(import.meta.dirname, "..", "modules");

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : [path];
  });

describe("no self-service path", () => {
  const modules = MODULES;

  it("no /api/host/* or /api/profile/* code can read or write the mark", () => {
    const files = ["host", "profile"].flatMap((name) =>
      sources(join(modules, name)),
    );
    expect(files.length).toBeGreaterThan(0);

    const touching = files.filter((file) =>
      /hostVerification|host-verification/.test(readFileSync(file, "utf8")),
    );
    expect(touching).toEqual([]);
  });

  it("only the moderation and account-deletion modules touch the table", () => {
    const writers = sources(modules)
      .filter((file) =>
        /hostVerification\b|host-verification"/.test(
          readFileSync(file, "utf8"),
        ),
      )
      .map((file) => file.slice(modules.length + 1))
      .sort();

    expect(writers).toEqual([
      /* Read-only: the public badge (#121). Pinned below to never write. */
      "experiences/verified-host.ts",
      "moderation/host-verification.ts",
      "moderation/router.ts",
      "moderation/users.ts",
      "user/deletion.ts",
    ]);
  });

  it("the public badge reader only reads the mark", () => {
    const source = readFileSync(
      join(modules, "experiences/verified-host.ts"),
      "utf8",
    );

    expect(source).toMatch(/exists \(select 1 from/);
    expect(source).not.toMatch(/\.(insert|update|delete)\(|\binsert into\b/i);
    expect(source).not.toMatch(/verifiedAt|verifiedById/);
  });
});
