/**
 * Reviews (real Postgres, real routers, real sessions): eligibility, once per booking,
 * window, edit, host reply, and the listing aggregate under concurrency and moderation.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DAY, setupEngagement, TIMEOUT } from "./engagement.fixtures";

import type { EngagementContext } from "./engagement.fixtures";

let ctx: EngagementContext;

const COMMENT = "A wonderful evening in the desert, thank you!";

const body = async (response: Response) =>
  (await response.json()) as Record<string, unknown>;

const review = (
  user: { id: string; cookie: string } | null,
  bookingId: string,
  rating = 5,
  comment = COMMENT,
) =>
  ctx.call("/reviews", user, {
    method: "POST",
    json: { bookingId, rating, comment },
  });

const reviewRows = (experienceId: string) =>
  ctx.db
    .select()
    .from(ctx.schema.review)
    .where(ctx.orm.eq(ctx.schema.review.experienceId, experienceId));

/** The aggregate recomputed from the visible rows, to compare with what is stored. */
const expectedAggregate = async (experienceId: string) => {
  const visible = (await reviewRows(experienceId)).filter((r) => !r.hidden);
  const average =
    visible.length === 0
      ? 0
      : visible.reduce((sum, r) => sum + r.rating, 0) / visible.length;

  return { count: visible.length, average };
};

const expectConsistent = async (experienceId: string) => {
  const stored = await ctx.listingOf(experienceId);
  const expected = await expectedAggregate(experienceId);

  expect(stored.reviewCount).toBe(expected.count);
  expect(stored.ratingAverage).toBeCloseTo(expected.average, 4);
};

beforeAll(async () => {
  ctx = await setupEngagement("eng_reviews");
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("review eligibility", () => {
  it("refuses a booking that does not exist", async () => {
    const guest = await ctx.signIn();
    const response = await review(guest, "does-not-exist");

    expect(response.status).toBe(404);
  });

  it("treats someone else's booking exactly like an unknown one", async () => {
    const { listing, booking } = await ctx.completedTrip();
    const stranger = await ctx.signIn();
    const response = await review(stranger, booking.id);

    expect(response.status).toBe(404);
    expect(await reviewRows(listing.experienceId)).toHaveLength(0);
  });

  it("refuses a booking that has not been completed", async () => {
    const host = await ctx.signIn({ role: "HOST" });
    const guest = await ctx.signIn();
    const listing = await ctx.createListing(host.id);
    const upcoming = await ctx.createBooking({
      guestId: guest.id,
      hostId: host.id,
      experienceId: listing.experienceId,
      status: "CONFIRMED",
    });
    const cancelled = await ctx.createBooking({
      guestId: guest.id,
      hostId: host.id,
      experienceId: listing.experienceId,
      status: "CANCELLED",
    });

    for (const row of [upcoming, cancelled]) {
      const response = await review(guest, row.id);

      expect(response.status).toBe(409);
      expect((await body(response)).code).toBe("reviews:error.notCompleted");
    }
    expect(await reviewRows(listing.experienceId)).toHaveLength(0);
  });

  it("refuses a booking completed longer ago than the review window", async () => {
    const host = await ctx.signIn({ role: "HOST" });
    const guest = await ctx.signIn();
    const listing = await ctx.createListing(host.id);
    const old = await ctx.createBooking({
      guestId: guest.id,
      hostId: host.id,
      experienceId: listing.experienceId,
      completedDaysAgo: 45,
    });
    const response = await review(guest, old.id);

    expect(response.status).toBe(409);
    expect((await body(response)).code).toBe("reviews:error.windowClosed");
  });

  it("accepts a completed booking once and notifies the host", async () => {
    const { host, guest, listing, booking } = await ctx.completedTrip();
    const first = await review(guest, booking.id, 4);

    expect(first.status).toBe(201);

    const second = await review(guest, booking.id, 5);
    expect(second.status).toBe(409);
    expect((await body(second)).code).toBe("reviews:error.alreadyReviewed");

    expect(await reviewRows(listing.experienceId)).toHaveLength(1);
    const stored = await ctx.listingOf(listing.experienceId);
    expect(stored.reviewCount).toBe(1);
    expect(stored.ratingAverage).toBeCloseTo(4, 4);

    const [note] = await ctx.notificationsOf(host.id);
    expect(note?.type).toBe("REVIEW_RECEIVED");
    expect(note?.data).toMatchObject({
      event: "review.received",
      rating: 4,
      titleEn: "Desert dinner",
    });
  });

  it("one booking submitted in parallel creates exactly one review", async () => {
    const { listing, guest, booking } = await ctx.completedTrip();
    const results = await Promise.all(
      Array.from({ length: 6 }, () => review(guest, booking.id, 5)),
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(5);
    expect(await reviewRows(listing.experienceId)).toHaveLength(1);
    await expectConsistent(listing.experienceId);
  });
});

describe("who may write", () => {
  it("refuses signed-out, unverified and banned users", async () => {
    const { guest, booking } = await ctx.completedTrip();
    const host = await ctx.signIn({ role: "HOST" });
    const listing = await ctx.createListing(host.id);
    const unverified = await ctx.signIn({ verified: false });
    const own = await ctx.createBooking({
      guestId: unverified.id,
      hostId: host.id,
      experienceId: listing.experienceId,
    });

    expect((await review(null, booking.id)).status).toBe(401);

    const unverifiedResponse = await review(unverified, own.id);
    expect(unverifiedResponse.status).toBe(403);
    expect((await body(unverifiedResponse)).code).toBe(
      "shell:error.unverified",
    );

    await ctx.db
      .update(ctx.schema.user)
      .set({ banned: true })
      .where(ctx.orm.eq(ctx.schema.user.id, guest.id));
    const bannedResponse = await review(guest, booking.id);
    expect(bannedResponse.status).toBe(403);
    expect((await body(bannedResponse)).code).toBe("shell:error.suspended");
    expect(await reviewRows(listing.experienceId)).toHaveLength(0);
  });

  it("validates rating and plain text", async () => {
    const { guest, booking } = await ctx.completedTrip();

    expect((await review(guest, booking.id, 6)).status).toBe(422);
    expect((await review(guest, booking.id, 0)).status).toBe(422);
    expect((await review(guest, booking.id, 5, "too short")).status).toBe(422);
    expect(
      (
        await review(
          guest,
          booking.id,
          5,
          "Lovely <script>alert(1)</script> evening",
        )
      ).status,
    ).toBe(422);
    expect((await review(guest, booking.id, 5, "x".repeat(1001))).status).toBe(
      422,
    );
  });
});

describe("listing aggregate", () => {
  it("stays exact under concurrent reviews on one listing", async () => {
    const host = await ctx.signIn({ role: "HOST" });
    const listing = await ctx.createListing(host.id);
    const guests = await Promise.all(
      Array.from({ length: 8 }, () => ctx.signIn()),
    );
    const bookings = await Promise.all(
      guests.map((guest) =>
        ctx.createBooking({
          guestId: guest.id,
          hostId: host.id,
          experienceId: listing.experienceId,
        }),
      ),
    );

    const results = await Promise.all(
      guests.map((guest, index) =>
        review(guest, bookings[index]?.id ?? "", (index % 5) + 1),
      ),
    );

    expect(results.every((r) => r.status === 201)).toBe(true);
    const stored = await ctx.listingOf(listing.experienceId);
    expect(stored.reviewCount).toBe(8);
    await expectConsistent(listing.experienceId);
  });

  it("drops a review hidden by an admin and brings it back on restore", async () => {
    const host = await ctx.signIn({ role: "HOST" });
    const listing = await ctx.createListing(host.id);
    const ids: string[] = [];

    for (const rating of [5, 1]) {
      const guest = await ctx.signIn();
      const booking = await ctx.createBooking({
        guestId: guest.id,
        hostId: host.id,
        experienceId: listing.experienceId,
      });
      const created = await review(guest, booking.id, rating);
      ids.push(((await body(created)) as { id: string }).id);
    }

    expect((await ctx.listingOf(listing.experienceId)).ratingAverage).toBe(3);

    const actor = { id: "admin_test", name: "Admin" };
    await ctx.content.moderateContent({
      kind: "REVIEW",
      id: ids[1] ?? "",
      hidden: true,
      reason: "abusive",
      actor,
    });

    const hidden = await ctx.listingOf(listing.experienceId);
    expect(hidden.reviewCount).toBe(1);
    expect(hidden.ratingAverage).toBe(5);

    const publicList = await ctx.call(
      `/experiences/${listing.slug}/reviews`,
      null,
    );
    const page = (await publicList.json()) as { items: { id: string }[] };
    expect(page.items.map((item) => item.id)).toEqual([ids[0]]);

    await ctx.content.moderateContent({
      kind: "REVIEW",
      id: ids[1] ?? "",
      hidden: false,
      reason: "reviewed",
      actor,
    });
    await expectConsistent(listing.experienceId);
    expect((await ctx.listingOf(listing.experienceId)).reviewCount).toBe(2);
  });

  it("stays exact when an admin hides while guests are reviewing", async () => {
    const host = await ctx.signIn({ role: "HOST" });
    const listing = await ctx.createListing(host.id);

    const seedGuest = await ctx.signIn();
    const seedBooking = await ctx.createBooking({
      guestId: seedGuest.id,
      hostId: host.id,
      experienceId: listing.experienceId,
    });
    const seeded = (await body(await review(seedGuest, seedBooking.id, 2))) as {
      id: string;
    };

    const guests = await Promise.all(
      Array.from({ length: 5 }, () => ctx.signIn()),
    );
    const bookings = await Promise.all(
      guests.map((guest) =>
        ctx.createBooking({
          guestId: guest.id,
          hostId: host.id,
          experienceId: listing.experienceId,
        }),
      ),
    );

    await Promise.all([
      ...guests.map((guest, index) =>
        review(guest, bookings[index]?.id ?? "", 5),
      ),
      ctx.content.moderateContent({
        kind: "REVIEW",
        id: seeded.id,
        hidden: true,
        reason: "abusive",
        actor: { id: "admin_test", name: "Admin" },
      }),
    ]);

    expect((await ctx.listingOf(listing.experienceId)).reviewCount).toBe(5);
    await expectConsistent(listing.experienceId);
  });
});

describe("editing", () => {
  it("lets the author edit inside the window and refreshes the aggregate", async () => {
    const { guest, listing, booking } = await ctx.completedTrip();
    const created = (await body(await review(guest, booking.id, 5))) as {
      id: string;
    };

    const edited = await ctx.call(`/reviews/${created.id}`, guest, {
      method: "PATCH",
      json: { rating: 2, comment: "On reflection it was only okay." },
    });

    expect(edited.status).toBe(200);
    expect((await ctx.listingOf(listing.experienceId)).ratingAverage).toBe(2);
  });

  it("refuses other users, hidden reviews and edits after the window", async () => {
    const { guest, booking } = await ctx.completedTrip();
    const created = (await body(await review(guest, booking.id, 5))) as {
      id: string;
    };
    const stranger = await ctx.signIn();
    const patch = (user: typeof guest) =>
      ctx.call(`/reviews/${created.id}`, user, {
        method: "PATCH",
        json: { rating: 1, comment: "I changed my mind about this." },
      });

    expect((await patch(stranger)).status).toBe(404);

    await ctx.db
      .update(ctx.schema.review)
      .set({ createdAt: new Date(Date.now() - 2 * DAY) })
      .where(ctx.orm.eq(ctx.schema.review.id, created.id));
    const late = await patch(guest);
    expect(late.status).toBe(409);
    expect((await body(late)).code).toBe("reviews:error.editWindowClosed");

    await ctx.db
      .update(ctx.schema.review)
      .set({ createdAt: new Date(), hidden: true })
      .where(ctx.orm.eq(ctx.schema.review.id, created.id));
    const hidden = await patch(guest);
    expect(hidden.status).toBe(409);
    expect((await body(hidden)).code).toBe("reviews:error.hidden");
  });
});

describe("session timing and suspended authors", () => {
  it("refuses a review while the session is still running", async () => {
    const host = await ctx.signIn({ role: "HOST" });
    const guest = await ctx.signIn();
    const listing = await ctx.createListing(host.id);
    const running = await ctx.createBooking({
      guestId: guest.id,
      hostId: host.id,
      experienceId: listing.experienceId,
      endsInMs: 60 * 60 * 1000,
    });

    const response = await review(guest, running.id);
    expect(response.status).toBe(409);
    expect((await body(response)).code).toBe("reviews:error.notCompleted");
    const state = (await (
      await ctx.call(`/reviews/booking/${running.id}`, guest)
    ).json()) as { state: string };
    expect(state.state).toBe("NOT_COMPLETED");
  });

  it("hides a suspended author's review everywhere and restores it", async () => {
    const { host, guest, listing, booking } = await ctx.completedTrip();
    const other = await ctx.signIn();
    const otherBooking = await ctx.createBooking({
      guestId: other.id,
      hostId: host.id,
      experienceId: listing.experienceId,
    });
    await review(guest, booking.id, 1);
    await review(other, otherBooking.id, 5);
    expect((await ctx.listingOf(listing.experienceId)).reviewCount).toBe(2);

    const { suspendNonAdmin } = await import("../modules/moderation/suspend");
    await ctx.db.transaction((tx) =>
      suspendNonAdmin(tx, { userId: guest.id, reason: "abuse" }),
    );

    const after = await ctx.listingOf(listing.experienceId);
    expect(after.reviewCount).toBe(1);
    expect(after.ratingAverage).toBe(5);
    const feed = (await (
      await ctx.call(`/experiences/${listing.slug}/reviews`, null)
    ).json()) as { items: unknown[]; total: number };
    expect(feed.total).toBe(1);
    const profile = (await (
      await ctx.call(`/profile/${host.id}`, null)
    ).json()) as {
      rating: { count: number };
      reviews: { total: number };
    };
    expect(profile.rating.count).toBe(1);
    expect(profile.reviews.total).toBe(1);

    const { unbanUser } = await import("../modules/admin/users/mutations");
    await unbanUser({
      userId: guest.id,
      actor: { id: "admin_test", name: "A" },
    });
    await expectConsistent(listing.experienceId);
    expect((await ctx.listingOf(listing.experienceId)).reviewCount).toBe(2);
  });

  it("never shows an email-derived name as a byline", async () => {
    const { host, listing, booking } = await ctx.completedTrip();
    const guest = await ctx.signIn({ name: "placeholder" });
    const row = await ctx.db.query.user.findFirst({
      where: (u, { eq }) => eq(u.id, guest.id),
    });
    await ctx.db
      .update(ctx.schema.user)
      .set({ name: row?.email.split("@")[0] ?? "" })
      .where(ctx.orm.eq(ctx.schema.user.id, guest.id));
    const mine = await ctx.createBooking({
      guestId: guest.id,
      hostId: host.id,
      experienceId: listing.experienceId,
    });
    await review(guest, mine.id, 4);
    void booking;

    const feed = (await (
      await ctx.call(`/experiences/${listing.slug}/reviews`, null)
    ).json()) as { items: { author: { name: string } }[] };
    expect(feed.items.map((item) => item.author.name)).toEqual([""]);
  });
});
