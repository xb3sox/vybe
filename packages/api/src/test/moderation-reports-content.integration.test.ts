/**
 * Report resolution and content moderation — against a REAL Postgres database
 * (`<DATABASE_URL db>_test_mod_rc`, recreated empty on every run).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  makeBooking,
  makeExperience,
  setupModeration,
  TIMEOUT,
} from "./helpers/moderation";

import type { ModerationContext, SignedInUser } from "./helpers/moderation";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

let ctx: ModerationContext;
let admin: SignedInUser;
let admin2: SignedInUser;
let host: SignedInUser;
let author: SignedInUser;
let reporter: SignedInUser;
let communityId: string;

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

const notificationsFor = (userId: string) =>
  ctx.db
    .select()
    .from(ctx.schema.notification)
    .where(ctx.eq(ctx.schema.notification.userId, userId));

const reportRow = (id: string) =>
  ctx.db.query.report.findFirst({
    where: (report, { eq }) => eq(report.id, id),
  });

const makePost = async (body = "A rude post") => {
  const [row] = await ctx.db
    .insert(ctx.schema.communityPost)
    .values({ communityId, authorId: author.id, body })
    .returning();
  if (!row) {
    throw new Error("post not created");
  }
  return row;
};

const makeReview = async (
  experience: { id: string; hostId: string },
  rating: number,
) => {
  const booking = await makeBooking(ctx, { guestId: author.id, experience });
  const [row] = await ctx.db
    .insert(ctx.schema.review)
    .values({
      bookingId: booking.id,
      experienceId: experience.id,
      authorId: author.id,
      rating,
      comment: `Rated ${rating}`,
    })
    .returning();
  if (!row) {
    throw new Error("review not created");
  }
  return row;
};

const makeReport = async (
  targetType: "EXPERIENCE" | "USER" | "POST" | "REVIEW" | "COMMUNITY",
  targetId: string,
) => {
  const [row] = await ctx.db
    .insert(ctx.schema.report)
    .values({
      reporterId: reporter.id,
      targetType,
      targetId,
      reason: "inappropriate",
    })
    .returning();
  if (!row) {
    throw new Error("report not created");
  }
  return row;
};

beforeAll(async () => {
  ctx = await setupModeration("mod_rc");
  admin = await ctx.signIn("admin@rc.local", "ADMIN");
  admin2 = await ctx.signIn("admin2@rc.local", "ADMIN");
  host = await ctx.signIn("host@rc.local", "HOST");
  author = await ctx.signIn("author@rc.local", "GUEST");
  reporter = await ctx.signIn("reporter@rc.local", "GUEST");

  const [row] = await ctx.db
    .insert(ctx.schema.community)
    .values({
      slug: "hikers",
      nameAr: "المتنزهون",
      nameEn: "Hikers",
      descriptionAr: "وصف",
      descriptionEn: "About",
    })
    .returning();
  communityId = row?.id ?? "";
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("report resolution", () => {
  it(
    "dismiss: closes the report, records who and why, audits it",
    async () => {
      const item = await makePost();
      const report = await makeReport("POST", item.id);

      const response = await post(
        admin,
        `/moderation/reports/${report.id}/resolve`,
        {
          action: "DISMISS",
          reason: "Nothing wrong here",
        },
      );
      expect(response.status).toBe(200);

      const row = await reportRow(report.id);
      expect(row?.status).toBe("DISMISSED");
      expect(row?.resolvedById).toBe(admin.id);
      expect(row?.resolutionNote).toBe("Nothing wrong here");
      expect(row?.resolvedAt).not.toBeNull();
      const [entry] = await audit("report.dismiss", report.id);
      expect(entry?.metadata).toMatchObject({
        action: "DISMISS",
        subjectType: "POST",
      });
      /* The reporter hears back (old suite: every reporter is told). */
      expect(
        (await notificationsFor(reporter.id)).map((notice) => notice.data),
      ).toContainEqual(expect.objectContaining({ event: "report.dismissed" }));
      /* The post itself is untouched. */
      expect(
        (
          await ctx.db.query.communityPost.findFirst({
            where: (p, { eq }) => eq(p.id, item.id),
          })
        )?.hidden,
      ).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "needs a reason, and a second admin cannot resolve it again (409, one audit row)",
    async () => {
      const item = await makePost();
      const report = await makeReport("POST", item.id);
      const url = `/moderation/reports/${report.id}/resolve`;

      expect((await post(admin, url, { action: "DISMISS" })).status).toBe(422);
      expect(
        (await post(admin, url, { action: "BOGUS", reason: "abc" })).status,
      ).toBe(422);

      const results = await Promise.all([
        post(admin, url, {
          action: "REMOVE_CONTENT",
          reason: "Violates the rules",
        }),
        post(admin2, url, { action: "DISMISS", reason: "Looks fine to me" }),
      ]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);

      const decided =
        (await audit("report.resolve", report.id)).length +
        (await audit("report.dismiss", report.id)).length;
      expect(decided).toBe(1);
      expect(
        (await post(admin, url, { action: "DISMISS", reason: "again please" }))
          .status,
      ).toBe(409);
    },
    TIMEOUT,
  );

  it(
    "remove content on a post: hides it, resolves, notifies the author, one audit row",
    async () => {
      const item = await makePost("Offensive words");
      const report = await makeReport("POST", item.id);

      const response = await post(
        admin,
        `/moderation/reports/${report.id}/resolve`,
        {
          action: "REMOVE_CONTENT",
          reason: "Offensive language",
        },
      );
      expect(response.status).toBe(200);

      expect(
        (
          await ctx.db.query.communityPost.findFirst({
            where: (p, { eq }) => eq(p.id, item.id),
          })
        )?.hidden,
      ).toBe(true);
      expect((await reportRow(report.id))?.status).toBe("RESOLVED");
      expect(await audit("report.resolve", report.id)).toHaveLength(1);
      /* The removal is also in the post's own history. */
      const [hideEntry] = await audit("post.hide", item.id);
      expect(hideEntry?.targetType).toBe("post");
      expect(hideEntry?.metadata).toMatchObject({ via: "report" });
      expect(
        (await notificationsFor(author.id)).some(
          (n) => (n.data as { event?: string }).event === "content.hidden",
        ),
      ).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "remove content on a review: hides it and recalculates the listing rating",
    async () => {
      const exp = await makeExperience(ctx, host.id, { status: "APPROVED" });
      const good = await makeReview(exp, 5);
      const bad = await makeReview(exp, 1);
      await ctx.db
        .update(ctx.schema.experience)
        .set({ ratingAverage: 3, reviewCount: 2 })
        .where(ctx.eq(ctx.schema.experience.id, exp.id));
      const report = await makeReport("REVIEW", bad.id);

      const response = await post(
        admin,
        `/moderation/reports/${report.id}/resolve`,
        {
          action: "REMOVE_CONTENT",
          reason: "Abusive review",
        },
      );
      expect(response.status).toBe(200);

      const row = await ctx.db.query.experience.findFirst({
        where: (e, { eq }) => eq(e.id, exp.id),
      });
      expect(row?.ratingAverage).toBe(5);
      expect(row?.reviewCount).toBe(1);
      expect(good.hidden).toBe(false);
      expect(await audit("review.hide", bad.id)).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "remove content on a listing suspends it with an admin lock",
    async () => {
      const exp = await makeExperience(ctx, host.id, { status: "APPROVED" });
      const report = await makeReport("EXPERIENCE", exp.id);

      expect(
        (
          await post(admin, `/moderation/reports/${report.id}/resolve`, {
            action: "REMOVE_CONTENT",
            reason: "Unsafe activity",
          })
        ).status,
      ).toBe(200);

      const row = await ctx.db.query.experience.findFirst({
        where: (e, { eq }) => eq(e.id, exp.id),
      });
      expect(row?.status).toBe("PAUSED");
      expect(row?.suspendedByAdmin).toBe(true);
      expect(row?.version).toBe(exp.version + 1);
      expect(await audit("experience.suspend", exp.id)).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "a failed action rolls everything back: the report stays open, no audit row",
    async () => {
      const report = await makeReport("USER", author.id);
      const before = await ctx.db.$count(ctx.schema.adminAuditLog);

      const response = await post(
        admin,
        `/moderation/reports/${report.id}/resolve`,
        {
          action: "REMOVE_CONTENT",
          reason: "Cannot remove a person",
        },
      );

      expect(response.status).toBe(400);
      expect((await reportRow(report.id))?.status).toBe("OPEN");
      expect(await ctx.db.$count(ctx.schema.adminAuditLog)).toBe(before);
    },
    TIMEOUT,
  );

  it(
    "warn: notifies the owner and resolves, without touching the account",
    async () => {
      const report = await makeReport("USER", author.id);

      expect(
        (
          await post(admin, `/moderation/reports/${report.id}/resolve`, {
            action: "WARN",
            reason: "Please be respectful",
          })
        ).status,
      ).toBe(200);

      expect((await reportRow(report.id))?.status).toBe("RESOLVED");
      expect(
        (await notificationsFor(author.id)).some(
          (n) => (n.data as { event?: string }).event === "report.warn",
        ),
      ).toBe(true);
      expect(
        (
          await ctx.db.query.user.findFirst({
            where: (u, { eq }) => eq(u.id, author.id),
          })
        )?.banned,
      ).toBeFalsy();
    },
    TIMEOUT,
  );

  it(
    "suspend user: bans the owner, ends their sessions, audits both steps; admins are protected",
    async () => {
      const victim = await ctx.signIn("victim@rc.local", "GUEST");
      const item = await makePost("Spam spam");
      await ctx.db
        .update(ctx.schema.communityPost)
        .set({ authorId: victim.id })
        .where(ctx.eq(ctx.schema.communityPost.id, item.id));
      const report = await makeReport("POST", item.id);

      expect(
        (
          await post(admin, `/moderation/reports/${report.id}/resolve`, {
            action: "SUSPEND_USER",
            reason: "Repeated spam",
          })
        ).status,
      ).toBe(200);

      const row = await ctx.db.query.user.findFirst({
        where: (u, { eq }) => eq(u.id, victim.id),
      });
      expect(row?.banned).toBe(true);
      expect(row?.banReason).toBe("Repeated spam");
      expect(
        await ctx.db.$count(
          ctx.schema.session,
          ctx.eq(ctx.schema.session.userId, victim.id),
        ),
      ).toBe(0);
      expect(await audit("user.suspend", victim.id)).toHaveLength(1);
      expect(await audit("report.resolve", report.id)).toHaveLength(1);

      const adminReport = await makeReport("USER", admin2.id);
      expect(
        (
          await post(admin, `/moderation/reports/${adminReport.id}/resolve`, {
            action: "SUSPEND_USER",
            reason: "Trying to suspend an admin",
          })
        ).status,
      ).toBe(403);
      expect((await reportRow(adminReport.id))?.status).toBe("OPEN");

      const selfReport = await makeReport("USER", admin.id);
      expect(
        (
          await post(admin, `/moderation/reports/${selfReport.id}/resolve`, {
            action: "SUSPEND_USER",
            reason: "Suspend myself",
          })
        ).status,
      ).toBe(400);
    },
    TIMEOUT,
  );

  it(
    "queue filters by status and type; detail shows the context",
    async () => {
      const item = await makePost("Context body");
      const report = await makeReport("POST", item.id);
      await makeReport("POST", item.id);

      const queue = (await (
        await ctx.call("/moderation/reports?targetType=POST", admin)
      ).json()) as {
        items: {
          id: string;
          target: { excerpt: string | null; exists: boolean };
        }[];
        byType: Record<string, number>;
      };
      expect(queue.items.every((i) => i.target !== undefined)).toBe(true);
      expect(queue.byType.POST).toBeGreaterThan(0);

      const detail = (await (
        await ctx.call(`/moderation/reports/${report.id}`, admin)
      ).json()) as {
        reportsOnTarget: number;
        target: { excerpt: string; ownerName: string };
      };
      expect(detail.target.excerpt).toBe("Context body");
      expect(detail.target.ownerName).toBe("author");
      expect(detail.reportsOnTarget).toBe(2);
      expect((await ctx.call("/moderation/reports/nope", admin)).status).toBe(
        404,
      );
      expect(
        (await ctx.call("/moderation/reports?status=BAD", admin)).status,
      ).toBe(422);
    },
    TIMEOUT,
  );
});

describe("content hide and restore", () => {
  it(
    "hide a post: needs a reason, audits, notifies, and cannot be hidden twice",
    async () => {
      const item = await makePost();
      const url = `/moderation/content/post/${item.id}`;

      expect((await post(admin, `${url}/hide`, {})).status).toBe(422);
      expect(
        (await post(admin, `${url}/hide`, { reason: "Rude post" })).status,
      ).toBe(200);
      expect(
        (await post(admin2, `${url}/hide`, { reason: "Also rude" })).status,
      ).toBe(409);
      expect(await audit("post.hide", item.id)).toHaveLength(1);

      expect(
        (await post(admin, `${url}/restore`, { reason: "Appeal accepted" }))
          .status,
      ).toBe(200);
      expect(
        (await post(admin, `${url}/restore`, { reason: "Again" })).status,
      ).toBe(409);
      expect(await audit("post.restore", item.id)).toHaveLength(1);
      expect(
        (
          await ctx.db.query.communityPost.findFirst({
            where: (p, { eq }) => eq(p.id, item.id),
          })
        )?.hidden,
      ).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "hide and restore a review keep the listing rating in step",
    async () => {
      const exp = await makeExperience(ctx, host.id, { status: "APPROVED" });
      await makeReview(exp, 4);
      const low = await makeReview(exp, 2);
      const url = `/moderation/content/review/${low.id}`;

      expect(
        (await post(admin, `${url}/hide`, { reason: "Personal attack" }))
          .status,
      ).toBe(200);
      let row = await ctx.db.query.experience.findFirst({
        where: (e, { eq }) => eq(e.id, exp.id),
      });
      expect(row?.ratingAverage).toBe(4);
      expect(row?.reviewCount).toBe(1);

      expect(
        (await post(admin, `${url}/restore`, { reason: "Reviewed again" }))
          .status,
      ).toBe(200);
      row = await ctx.db.query.experience.findFirst({
        where: (e, { eq }) => eq(e.id, exp.id),
      });
      expect(row?.ratingAverage).toBe(3);
      expect(row?.reviewCount).toBe(2);
    },
    TIMEOUT,
  );

  it(
    "two moderators hiding different reviews of one listing at once leave the rating right",
    async () => {
      const exp = await makeExperience(ctx, host.id, { status: "APPROVED" });
      const r5 = await makeReview(exp, 5);
      const r1 = await makeReview(exp, 1);
      const r3 = await makeReview(exp, 3);

      const results = await Promise.all([
        post(admin, `/moderation/content/review/${r1.id}/hide`, {
          reason: "Personal attack",
        }),
        post(admin2, `/moderation/content/review/${r3.id}/hide`, {
          reason: "Off topic review",
        }),
      ]);
      expect(results.map((r) => r.status)).toEqual([200, 200]);

      const row = await ctx.db.query.experience.findFirst({
        where: (e, { eq }) => eq(e.id, exp.id),
      });
      expect(row?.reviewCount).toBe(1);
      expect(row?.ratingAverage).toBe(5);
      expect(r5.hidden).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "unknown ids are 404, unknown kinds are rejected, and the list filters by visibility",
    async () => {
      expect(
        (
          await post(admin, "/moderation/content/post/nope/hide", {
            reason: "gone away",
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await post(admin, "/moderation/content/user/x/hide", {
            reason: "gone away",
          })
        ).status,
      ).toBe(422);

      const hidden = (await (
        await ctx.call("/moderation/content?kind=POST&hidden=true", admin)
      ).json()) as { items: { hidden: boolean }[] };
      expect(hidden.items.length).toBeGreaterThan(0);
      expect(hidden.items.every((i) => i.hidden)).toBe(true);

      const reviews = (await (
        await ctx.call("/moderation/content?kind=REVIEW", admin)
      ).json()) as { kind: string; items: { rating: number | null }[] };
      expect(reviews.kind).toBe("REVIEW");
      expect(reviews.items.every((i) => i.rating !== null)).toBe(true);
    },
    TIMEOUT,
  );
});
