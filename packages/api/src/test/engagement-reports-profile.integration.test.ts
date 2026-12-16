/**
 * Reports + public profile (real Postgres, real routers, real sessions):
 * one open report per reporter and target, a daily limit enforced in the database,
 * and a public profile that carries no personal data.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { setupEngagement, TIMEOUT } from "./engagement.fixtures";

import type { EngagementContext, SignedInUser } from "./engagement.fixtures";

let ctx: EngagementContext;
let host: SignedInUser;

const json = async <T = Record<string, unknown>>(response: Response) =>
  (await response.json()) as T;

const report = (
  user: SignedInUser | null,
  targetType: string,
  targetId: string,
  extra: Record<string, unknown> = {},
) =>
  ctx.call("/reports", user, {
    method: "POST",
    json: { targetType, targetId, reason: "SPAM", ...extra },
  });

const reportsBy = (reporterId: string) =>
  ctx.db
    .select()
    .from(ctx.schema.report)
    .where(ctx.orm.eq(ctx.schema.report.reporterId, reporterId));

beforeAll(async () => {
  ctx = await setupEngagement("eng_rep_prof");
  host = await ctx.signIn({ role: "HOST", name: "Huda Alharbi" });
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("reports", () => {
  it("files a report for every target type into the admin queue", async () => {
    const reporter = await ctx.signIn();
    const author = await ctx.signIn();
    const listing = await ctx.createListing(host.id);
    const booking = await ctx.createBooking({
      guestId: author.id,
      hostId: host.id,
      experienceId: listing.experienceId,
    });
    const [reviewRow] = await ctx.db
      .insert(ctx.schema.review)
      .values({
        bookingId: booking.id,
        experienceId: listing.experienceId,
        authorId: author.id,
        rating: 1,
        comment: "Not what was promised at all.",
      })
      .returning();
    const [community] = await ctx.db
      .insert(ctx.schema.community)
      .values({
        slug: `c-${ctx.unique()}`,
        nameAr: "مجتمع",
        nameEn: "Community",
        descriptionAr: "وصف",
        descriptionEn: "About",
        createdById: author.id,
      })
      .returning();
    const [post] = await ctx.db
      .insert(ctx.schema.communityPost)
      .values({
        communityId: community?.id ?? "",
        authorId: author.id,
        body: "Buy followers now",
      })
      .returning();

    const targets = [
      ["EXPERIENCE", listing.experienceId],
      ["USER", author.id],
      ["REVIEW", reviewRow?.id ?? ""],
      ["POST", post?.id ?? ""],
      ["COMMUNITY", community?.id ?? ""],
    ] as const;

    for (const [type, id] of targets) {
      const response = await report(reporter, type, id, {
        note: "Looks like spam to me",
      });

      expect(response.status).toBe(201);
    }

    const rows = await reportsBy(reporter.id);
    expect(rows).toHaveLength(5);
    expect(rows.every((row) => row.status === "OPEN")).toBe(true);
    expect(rows[0]?.reason).toBe("SPAM");
    expect(rows[0]?.details).toBe("Looks like spam to me");
  });

  it("keeps one OPEN report per reporter and target, even in parallel", async () => {
    const reporter = await ctx.signIn();
    const { experienceId } = await ctx.createListing(host.id);

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        report(reporter, "EXPERIENCE", experienceId),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    const duplicate = results.find((r) => r.status === 409);
    expect((await json(duplicate as Response)).code).toBe(
      "profile:report.error.duplicate",
    );
    expect(await reportsBy(reporter.id)).toHaveLength(1);

    /* Once an admin has decided, the same person may report again. */
    await ctx.db
      .update(ctx.schema.report)
      .set({ status: "DISMISSED" })
      .where(ctx.orm.eq(ctx.schema.report.reporterId, reporter.id));
    expect((await report(reporter, "EXPERIENCE", experienceId)).status).toBe(
      201,
    );

    /* Another reporter is independent. */
    const other = await ctx.signIn();
    expect((await report(other, "EXPERIENCE", experienceId)).status).toBe(201);
  });

  it("limits each reporter per day, counted in the database", async () => {
    const { REPORTS_PER_DAY } = await import("../modules/reports/schema");
    const reporter = await ctx.signIn();
    const listings = await Promise.all(
      Array.from({ length: REPORTS_PER_DAY + 1 }, () =>
        ctx.createListing(host.id),
      ),
    );

    for (const listing of listings.slice(0, REPORTS_PER_DAY)) {
      expect(
        (await report(reporter, "EXPERIENCE", listing.experienceId)).status,
      ).toBe(201);
    }

    const over = await report(
      reporter,
      "EXPERIENCE",
      listings[REPORTS_PER_DAY]?.experienceId ?? "",
    );
    expect(over.status).toBe(429);
    expect((await json(over)).code).toBe("profile:report.error.limit");

    /* Reports older than a day stop counting. */
    await ctx.db
      .update(ctx.schema.report)
      .set({ createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) })
      .where(ctx.orm.eq(ctx.schema.report.reporterId, reporter.id));
    expect(
      (
        await report(
          reporter,
          "EXPERIENCE",
          listings[REPORTS_PER_DAY]?.experienceId ?? "",
        )
      ).status,
    ).toBe(201);
  });

  it("refuses own content, unknown targets, bad input and unverified callers", async () => {
    const reporter = await ctx.signIn();
    const unverified = await ctx.signIn({ verified: false });
    const own = await ctx.createListing(reporter.id);
    const { experienceId } = await ctx.createListing(host.id);

    expect(
      (await report(reporter, "EXPERIENCE", own.experienceId)).status,
    ).toBe(422);
    expect((await report(reporter, "USER", reporter.id)).status).toBe(422);
    expect((await report(reporter, "EXPERIENCE", "missing")).status).toBe(404);
    expect(
      (await report(reporter, "EXPERIENCE", experienceId, { reason: "NOPE" }))
        .status,
    ).toBe(422);
    expect(
      (
        await report(reporter, "EXPERIENCE", experienceId, {
          note: "<b>bold</b>",
        })
      ).status,
    ).toBe(422);
    expect((await report(null, "EXPERIENCE", experienceId)).status).toBe(401);

    const blocked = await report(unverified, "EXPERIENCE", experienceId);
    expect(blocked.status).toBe(403);
    expect((await json(blocked)).code).toBe("shell:error.unverified");
    expect(await reportsBy(unverified.id)).toHaveLength(0);
  });
});

describe("public profile", () => {
  const ALLOWED = [
    "bio",
    "id",
    "image",
    "isHost",
    /* The public trust mark only (#121): a boolean, no date or admin. */
    "isVerified",
    "listingCount",
    "listings",
    "memberSince",
    "name",
    "rating",
    "reviews",
  ];

  it("exposes no email, phone, role or account state", async () => {
    const guest = await ctx.signIn({ name: "Sara Alqahtani" });
    await ctx.db
      .update(ctx.schema.user)
      .set({ bio: "Loves the desert.", city: "Riyadh" })
      .where(ctx.orm.eq(ctx.schema.user.id, host.id));
    const row = await ctx.db.query.user.findFirst({
      where: (user, { eq }) => eq(user.id, host.id),
    });

    const response = await ctx.call(`/profile/${host.id}`, null);
    const text = await response.text();
    const payload = JSON.parse(text) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(Object.keys(payload).sort()).toEqual(ALLOWED);
    expect(payload).toMatchObject({
      name: "Huda Alharbi",
      bio: "Loves the desert.",
      isHost: true,
    });
    expect(text).not.toContain(row?.email ?? "@test.local");
    expect(text).not.toContain("@");
    for (const secret of [
      "email",
      "phone",
      "banned",
      "role",
      "locale",
      "emailVerified",
    ]) {
      expect(text.toLowerCase()).not.toContain(`"${secret}"`);
    }

    const guestPayload = await json<{ isHost: boolean }>(
      await ctx.call(`/profile/${guest.id}`, null),
    );
    expect(guestPayload.isHost).toBe(false);
  });

  it("shows a host's published listings and visible reviews, first names only", async () => {
    const profileHost = await ctx.signIn({ role: "HOST" });
    const listing = await ctx.createListing(profileHost.id);
    const draft = await ctx.createListing(profileHost.id);
    await ctx.db
      .update(ctx.schema.experience)
      .set({ status: "DRAFT" })
      .where(ctx.orm.eq(ctx.schema.experience.id, draft.experienceId));

    const guest = await ctx.signIn({ name: "Noura Alotaibi" });
    const booking = await ctx.createBooking({
      guestId: guest.id,
      hostId: profileHost.id,
      experienceId: listing.experienceId,
    });
    await ctx.call("/reviews", guest, {
      method: "POST",
      json: {
        bookingId: booking.id,
        rating: 5,
        comment: "A wonderful evening in the desert.",
      },
    });

    const payload = await json<{
      listings: { id: string }[];
      rating: { count: number; average: number };
      reviews: { items: { author: { name: string } }[]; total: number };
    }>(await ctx.call(`/profile/${profileHost.id}`, null));

    expect(payload.listings.map((item) => item.id)).toEqual([
      listing.experienceId,
    ]);
    expect(payload.rating).toEqual({ count: 1, average: 5 });
    expect(payload.reviews.total).toBe(1);
    expect(payload.reviews.items[0]?.author.name).toBe("Noura");
  });

  it("answers 404 for unknown, suspended and deleted accounts alike", async () => {
    const suspended = await ctx.signIn();
    const deleted = await ctx.signIn();
    await ctx.db
      .update(ctx.schema.user)
      .set({ banned: true })
      .where(ctx.orm.eq(ctx.schema.user.id, suspended.id));
    await ctx.db
      .update(ctx.schema.user)
      .set({ deletedAt: new Date() })
      .where(ctx.orm.eq(ctx.schema.user.id, deleted.id));

    for (const id of ["nobody", suspended.id, deleted.id]) {
      expect((await ctx.call(`/profile/${id}`, null)).status).toBe(404);
    }
  });

  it("lets a verified user edit their own bio and name as plain text", async () => {
    const user = await ctx.signIn();
    const edit = (json: unknown, who: SignedInUser | null = user) =>
      ctx.call("/profile/me", who, { method: "PATCH", json });

    const saved = await edit({
      bio: "Coffee, hiking and old souks.",
      name: "Layla",
    });
    expect(saved.status).toBe(200);
    expect(await json(await ctx.call("/profile/me", user))).toMatchObject({
      bio: "Coffee, hiking and old souks.",
      name: "Layla",
    });

    expect((await edit({ bio: "<script>x()</script>" })).status).toBe(422);
    expect((await edit({ bio: "x".repeat(301) })).status).toBe(422);
    expect((await edit({})).status).toBe(422);
    expect((await edit({ bio: "hi" }, null)).status).toBe(401);

    const unverified = await ctx.signIn({ verified: false });
    const blocked = await edit({ bio: "Hello there" }, unverified);
    expect(blocked.status).toBe(403);

    expect((await edit({ bio: "" })).status).toBe(200);
    expect(
      (await json<{ bio: string | null }>(await ctx.call("/profile/me", user)))
        .bio,
    ).toBeNull();
  });
});

describe("report targets and names", () => {
  it("does not accept a review on a listing that was taken down", async () => {
    const reporter = await ctx.signIn();
    const author = await ctx.signIn();
    const listing = await ctx.createListing(host.id);
    const booking = await ctx.createBooking({
      guestId: author.id,
      hostId: host.id,
      experienceId: listing.experienceId,
    });
    const [row] = await ctx.db
      .insert(ctx.schema.review)
      .values({
        bookingId: booking.id,
        experienceId: listing.experienceId,
        authorId: author.id,
        rating: 2,
        comment: "Not great, honestly speaking.",
      })
      .returning();
    await ctx.db
      .update(ctx.schema.experience)
      .set({ suspendedByAdmin: true })
      .where(ctx.orm.eq(ctx.schema.experience.id, listing.experienceId));

    expect((await report(reporter, "REVIEW", row?.id ?? "")).status).toBe(404);
  });

  it("shows no name for an account named after its email", async () => {
    const user = await ctx.signIn();
    const row = await ctx.db.query.user.findFirst({
      where: (u, { eq }) => eq(u.id, user.id),
    });
    await ctx.db
      .update(ctx.schema.user)
      .set({ name: row?.email.split("@")[0] ?? "" })
      .where(ctx.orm.eq(ctx.schema.user.id, user.id));

    const payload = await json<{ name: string }>(
      await ctx.call(`/profile/${user.id}`, null),
    );
    expect(payload.name).toBe("");
  });
});
