/**
 * Admin feature / unfeature of a listing (#129) — against a REAL Postgres database
 * (`<DATABASE_URL db>_test_mod_feat`, recreated empty on every run).
 */
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { makeExperience, setupModeration, TIMEOUT } from "./helpers/moderation";

import type { ExperienceListDto } from "../modules/experiences/schema";
import type { ModerationContext, SignedInUser } from "./helpers/moderation";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

let ctx: ModerationContext;
let publicApp: Pick<Hono, "request">;
let admin: SignedInUser;
let host: SignedInUser;
let guest: SignedInUser;

const post = (user: SignedInUser, path: string, json: unknown = {}) =>
  ctx.call(path, user, { method: "POST", json });

const feature = (
  user: SignedInUser,
  id: string,
  featured: boolean,
  version: number,
) => post(user, `/moderation/listings/${id}/featured`, { featured, version });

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

const listing = async (id: string) => {
  const row = await ctx.db.query.experience.findFirst({
    where: (experience, { eq }) => eq(experience.id, id),
  });
  if (!row) throw new Error("listing missing");
  return row;
};

const featuredIds = async () => {
  const response = await publicApp.request("/api/experiences?featured=1");
  expect(response.status).toBe(200);
  const body = (await response.json()) as ExperienceListDto;
  return body.items.map((item) => item.id);
};

const live = () =>
  makeExperience(ctx, host.id, {
    status: "APPROVED",
    publishedAt: new Date(),
  });

beforeAll(async () => {
  ctx = await setupModeration("mod_feat");
  const { experiencesRouter } = await import("../modules/experiences/router");
  const { onError } = await import("../utils/on-error");
  const { localize } = await import("../middleware");
  publicApp = new Hono()
    .basePath("/api")
    .use(localize)
    .route("/experiences", experiencesRouter)
    .onError(onError);

  admin = await ctx.signIn("admin@feat.local", "ADMIN");
  host = await ctx.signIn("host@feat.local", "HOST");
  guest = await ctx.signIn("guest@feat.local", "GUEST");
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("feature / unfeature a listing", () => {
  it(
    "admin features it (public featured list shows it), unfeatures it (gone); one audit row each",
    async () => {
      const exp = await live();

      const set = await feature(admin, exp.id, true, exp.version);
      expect(set.status).toBe(200);
      const body = (await set.json()) as { featured: boolean; version: number };
      expect(body).toMatchObject({ featured: true, version: exp.version + 1 });
      expect((await listing(exp.id)).featured).toBe(true);
      expect(await featuredIds()).toContain(exp.id);

      const [entry] = await audit("listing.feature", exp.id);
      expect(entry?.actorId).toBe(admin.id);

      /* Same-state replay: 200, nothing written. */
      const replay = await feature(admin, exp.id, true, body.version);
      expect(replay.status).toBe(200);
      expect((await listing(exp.id)).version).toBe(body.version);
      expect(await audit("listing.feature", exp.id)).toHaveLength(1);

      const cleared = await feature(admin, exp.id, false, body.version);
      expect(cleared.status).toBe(200);
      expect((await listing(exp.id)).featured).toBe(false);
      expect(await featuredIds()).not.toContain(exp.id);
      expect(await audit("listing.unfeature", exp.id)).toHaveLength(1);
      expect(await audit("listing.feature", exp.id)).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "non-admin callers get 403 and nothing changes",
    async () => {
      const exp = await live();

      expect((await feature(guest, exp.id, true, exp.version)).status).toBe(
        403,
      );
      expect((await feature(host, exp.id, true, exp.version)).status).toBe(403);
      expect((await listing(exp.id)).featured).toBe(false);
      expect(await audit("listing.feature", exp.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "a pending listing cannot be featured: 409 notApproved",
    async () => {
      const exp = await makeExperience(ctx, host.id);

      const response = await feature(admin, exp.id, true, exp.version);
      expect(response.status).toBe(409);
      expect(((await response.json()) as { code?: string }).code).toBe(
        "moderation:error.notApproved",
      );
      expect((await listing(exp.id)).featured).toBe(false);
      expect(await audit("listing.feature", exp.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "a stale version gets 409 and nothing changes",
    async () => {
      const exp = await live();

      const response = await feature(admin, exp.id, true, exp.version + 5);
      expect(response.status).toBe(409);
      expect(((await response.json()) as { code?: string }).code).toBe(
        "moderation:error.conflict",
      );
      expect((await listing(exp.id)).featured).toBe(false);
      expect(await audit("listing.feature", exp.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "unfeature works in any state; unknown listing is 404",
    async () => {
      const exp = await makeExperience(ctx, host.id, {
        status: "PAUSED",
        featured: true,
      });

      expect((await feature(admin, exp.id, false, exp.version)).status).toBe(
        200,
      );
      expect((await listing(exp.id)).featured).toBe(false);
      expect(await audit("listing.unfeature", exp.id)).toHaveLength(1);

      expect((await feature(admin, "nope", false, 1)).status).toBe(404);
    },
    TIMEOUT,
  );

  it(
    "suspending a featured listing clears featured in the same decision",
    async () => {
      const exp = await live();
      await feature(admin, exp.id, true, exp.version);
      const featured = await listing(exp.id);

      const response = await post(
        admin,
        `/moderation/listings/${exp.id}/suspend`,
        { version: featured.version, reason: "Unsafe meeting point" },
      );
      expect(response.status).toBe(200);

      const row = await listing(exp.id);
      expect(row.status).toBe("PAUSED");
      expect(row.featured).toBe(false);
      expect(await featuredIds()).not.toContain(exp.id);

      /* Restoring does not bring it back: featuring is a fresh decision. */
      await post(admin, `/moderation/listings/${exp.id}/restore`, {
        version: row.version,
      });
      expect((await listing(exp.id)).featured).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "rejecting or the host pausing clears featured",
    async () => {
      const pending = await makeExperience(ctx, host.id, { featured: true });
      expect(
        (
          await post(admin, `/moderation/listings/${pending.id}/reject`, {
            version: pending.version,
            reason: "Missing details",
          })
        ).status,
      ).toBe(200);
      expect((await listing(pending.id)).featured).toBe(false);

      const exp = await live();
      await feature(admin, exp.id, true, exp.version);
      const featured = await listing(exp.id);

      const { setListingPaused } =
        await import("../modules/host/listing-pause");
      await setListingPaused(host.id, exp.id, {
        paused: true,
        version: featured.version,
      });
      const row = await listing(exp.id);
      expect(row.status).toBe("PAUSED");
      expect(row.featured).toBe(false);
    },
    TIMEOUT,
  );
});
