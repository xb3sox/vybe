/**
 * Host replies and the guest's review state on a trip (real Postgres, real routers).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { setupEngagement, TIMEOUT } from "./engagement.fixtures";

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

beforeAll(async () => {
  ctx = await setupEngagement("eng_reviews_reply");
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("host reply", () => {
  it("lets the listing host reply once and tells the guest", async () => {
    const { host, guest, booking } = await ctx.completedTrip();
    const created = (await body(await review(guest, booking.id, 5))) as {
      id: string;
    };
    const reply = (user: typeof host) =>
      ctx.call(`/reviews/${created.id}/reply`, user, {
        method: "POST",
        json: { reply: "Thank you for joining us!" },
      });

    expect((await reply(host)).status).toBe(201);

    const again = await reply(host);
    expect(again.status).toBe(409);
    expect((await body(again)).code).toBe("reviews:error.alreadyReplied");

    const [row] = await ctx.db
      .select()
      .from(ctx.schema.review)
      .where(ctx.orm.eq(ctx.schema.review.id, created.id));
    expect(row?.hostReply).toBe("Thank you for joining us!");
    expect(row?.hostRepliedAt).not.toBeNull();

    const [note] = await ctx.notificationsOf(guest.id);
    expect(note?.data).toMatchObject({ event: "review.reply" });
  });

  it("refuses guests, other hosts and hidden reviews", async () => {
    const { host, guest, booking } = await ctx.completedTrip();
    const created = (await body(await review(guest, booking.id, 4))) as {
      id: string;
    };
    const otherHost = await ctx.signIn({ role: "HOST" });
    const send = (user: typeof guest) =>
      ctx.call(`/reviews/${created.id}/reply`, user, {
        method: "POST",
        json: { reply: "Thanks for the kind words." },
      });

    expect((await send(guest)).status).toBe(403);
    expect((await send(otherHost)).status).toBe(404);

    await ctx.db
      .update(ctx.schema.review)
      .set({ hidden: true })
      .where(ctx.orm.eq(ctx.schema.review.id, created.id));
    const hidden = await send(host);
    expect(hidden.status).toBe(409);
    expect((await body(hidden)).code).toBe("reviews:error.hidden");
  });

  it("lists the host's own visible reviews, newest first", async () => {
    const { host, guest, booking } = await ctx.completedTrip();
    await review(guest, booking.id, 5);

    const mine = await ctx.call("/reviews/host", host);
    const page = (await mine.json()) as {
      items: { id: string; authorName: string }[];
      unrepliedCount: number;
    };
    expect(mine.status).toBe(200);
    expect(page.items).toHaveLength(1);
    expect(page.unrepliedCount).toBe(1);

    const other = await ctx.signIn({ role: "HOST" });
    const theirs = (await (await ctx.call("/reviews/host", other)).json()) as {
      items: unknown[];
    };
    expect(theirs.items).toHaveLength(0);
    expect((await ctx.call("/reviews/host", guest)).status).toBe(403);
  });
});

describe("review state for a trip", () => {
  it("reports eligible, reviewed and not-yours", async () => {
    const { guest, booking } = await ctx.completedTrip();
    const stranger = await ctx.signIn();
    const state = async (user: typeof guest) =>
      (await (
        await ctx.call(`/reviews/booking/${booking.id}`, user)
      ).json()) as { state: string; review: { canEdit: boolean } | null };

    expect((await state(guest)).state).toBe("ELIGIBLE");
    expect(
      (await ctx.call(`/reviews/booking/${booking.id}`, stranger)).status,
    ).toBe(404);

    await review(guest, booking.id, 5);
    const after = await state(guest);
    expect(after.state).toBe("REVIEWED");
    expect(after.review?.canEdit).toBe(true);
  });
});
