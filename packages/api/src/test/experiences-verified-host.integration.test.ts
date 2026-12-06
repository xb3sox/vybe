/**
 * Public "verified host" badge (#121) — against a REAL Postgres database
 * (`<DATABASE_URL db>_test_discover_verified`).
 *
 * Pins: search cards, the listing detail and the public profile say
 * `isVerified: true` only for a host with a `host_verification` row, and leak
 * nothing else about the mark (no date, no admin).
 */
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  get,
  setupDiscover,
  teardownDiscover,
  TIMEOUT,
} from "./experiences.fixtures";

import type {
  ExperienceDetailDto,
  ExperienceListDto,
} from "../modules/experiences/schema";
import type { PublicProfileDto } from "../modules/profile/schema";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

let ctx: Awaited<ReturnType<typeof setupDiscover>>;
let profileApp: Pick<Hono, "request">;

/* h_riyadh is verified by the admin; h_jeddah is not. */
const VERIFIED_AT = new Date("2026-11-01T09:00:00.000Z");

beforeAll(async () => {
  ctx = await setupDiscover("discover_verified");
  await ctx.db.insert(ctx.schema.user).values({
    id: "a_admin",
    name: "Admin Person",
    email: "admin@test.local",
    role: "ADMIN",
  });
  await ctx.db.insert(ctx.schema.hostVerification).values({
    userId: "h_riyadh",
    verifiedAt: VERIFIED_AT,
    verifiedById: "a_admin",
  });

  const { profileRouter } = await import("../modules/profile/router");
  const { onError } = await import("../utils/on-error");
  const { localize } = await import("../middleware");
  profileApp = new Hono<{ Variables: { locale: string } }>()
    .basePath("/api")
    .use(localize)
    .route("/profile", profileRouter)
    .onError(onError);
}, TIMEOUT);

afterAll(teardownDiscover);

const getProfile = async (id: string) => {
  const response = await profileApp.request(`/api/profile/${id}`);
  expect(response.status).toBe(200);

  return (await response.json()) as PublicProfileDto;
};

/** Nothing about the mark but the boolean may reach the public. */
const expectNoLeak = (body: unknown) => {
  const text = JSON.stringify(body);
  expect(text).not.toContain("a_admin");
  expect(text).not.toContain("Admin Person");
  expect(text).not.toContain(VERIFIED_AT.toISOString());
  expect(text).not.toMatch(/verifiedAt|verifiedBy|hostVerifiedAt/);
};

describe("verified host badge", () => {
  it("search cards carry host.isVerified only for the verified host", async () => {
    const { status, body } = await get<ExperienceListDto>("?pageSize=48");
    expect(status).toBe(200);

    const bySlug = new Map(body.items.map((item) => [item.slug, item]));
    expect(bySlug.get("diriyah-heritage-walk")?.host).toEqual({
      isVerified: true,
    });
    expect(bySlug.get("al-balad-food-walk")?.host).toEqual({
      isVerified: false,
    });
    for (const item of body.items) {
      expect(Object.keys(item.host)).toEqual(["isVerified"]);
    }
    expectNoLeak(body);
  });

  it("listing detail says isVerified on the host", async () => {
    const [verified, plain] = await Promise.all([
      get<ExperienceDetailDto>("/diriyah-heritage-walk"),
      get<ExperienceDetailDto>("/al-balad-food-walk"),
    ]);

    expect(verified.body.host.isVerified).toBe(true);
    expect(plain.body.host.isVerified).toBe(false);
    expect(Object.keys(verified.body.host).sort()).toEqual([
      "bio",
      "city",
      "id",
      "image",
      "isVerified",
      "listingCount",
      "memberSince",
      "name",
    ]);
    expectNoLeak(verified.body);
  });

  it("public profile says isVerified, and its listing cards agree", async () => {
    const [verified, plain, guest] = await Promise.all([
      getProfile("h_riyadh"),
      getProfile("h_jeddah"),
      getProfile("g_one"),
    ]);

    expect(verified.isVerified).toBe(true);
    expect(verified.listings.every((card) => card.host.isVerified)).toBe(true);
    expect(plain.isVerified).toBe(false);
    expect(plain.listings.some((card) => card.host.isVerified)).toBe(false);
    expect(guest.isVerified).toBe(false);
    expectNoLeak(verified);
  });

  it("clearing the mark removes the badge everywhere", async () => {
    await ctx.db
      .delete(ctx.schema.hostVerification)
      .where(ctx.eq(ctx.schema.hostVerification.userId, "h_riyadh"));

    const detail = await get<ExperienceDetailDto>("/diriyah-heritage-walk");
    expect(detail.body.host.isVerified).toBe(false);
    expect(detail.body.host).not.toBeUndefined();
    expect((await getProfile("h_riyadh")).isVerified).toBe(false);
  });
});
