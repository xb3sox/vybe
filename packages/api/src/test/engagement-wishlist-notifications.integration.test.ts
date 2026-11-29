/**
 * Wishlist + notifications (real Postgres, real routers, real sessions):
 * idempotent saves, private lists, and notification ownership.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { setupEngagement, TIMEOUT } from "./engagement.fixtures";

import type { EngagementContext, SignedInUser } from "./engagement.fixtures";

let ctx: EngagementContext;
let host: SignedInUser;

const json = async <T = Record<string, unknown>>(response: Response) =>
  (await response.json()) as T;

const favoritesOf = (userId: string) =>
  ctx.db
    .select()
    .from(ctx.schema.favorite)
    .where(ctx.orm.eq(ctx.schema.favorite.userId, userId));

const insertNotification = async (
  userId: string,
  data: Record<string, unknown> = { event: "payout.paid" },
) => {
  const [row] = await ctx.db
    .insert(ctx.schema.notification)
    .values({ userId, type: "PAYOUT", data, link: "/host/earnings" })
    .returning();

  return row as typeof ctx.schema.notification.$inferSelect;
};

beforeAll(async () => {
  ctx = await setupEngagement("eng_wl_notif");
  host = await ctx.signIn({ role: "HOST" });
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("wishlist", () => {
  it("saving is idempotent: one row however many times or in parallel", async () => {
    const guest = await ctx.signIn();
    const { experienceId } = await ctx.createListing(host.id);
    const save = () =>
      ctx.call(`/wishlist/${experienceId}`, guest, { method: "PUT" });

    expect((await save()).status).toBe(200);
    expect((await save()).status).toBe(200);
    const parallel = await Promise.all(Array.from({ length: 8 }, save));

    expect(parallel.every((r) => r.status === 200)).toBe(true);
    expect(await favoritesOf(guest.id)).toHaveLength(1);
  });

  it("removing is idempotent too", async () => {
    const guest = await ctx.signIn();
    const { experienceId } = await ctx.createListing(host.id);

    await ctx.call(`/wishlist/${experienceId}`, guest, { method: "PUT" });
    const remove = () =>
      ctx.call(`/wishlist/${experienceId}`, guest, { method: "DELETE" });

    expect((await remove()).status).toBe(200);
    expect((await remove()).status).toBe(200);
    expect(await favoritesOf(guest.id)).toHaveLength(0);
  });

  it("lists only the caller's own, publicly visible listings", async () => {
    const guest = await ctx.signIn();
    const other = await ctx.signIn();
    const visible = await ctx.createListing(host.id);
    const paused = await ctx.createListing(host.id);
    const theirs = await ctx.createListing(host.id);

    for (const id of [visible.experienceId, paused.experienceId]) {
      await ctx.call(`/wishlist/${id}`, guest, { method: "PUT" });
    }
    await ctx.call(`/wishlist/${theirs.experienceId}`, other, {
      method: "PUT",
    });
    await ctx.db
      .update(ctx.schema.experience)
      .set({ status: "PAUSED" })
      .where(ctx.orm.eq(ctx.schema.experience.id, paused.experienceId));

    const list = await json<{ items: { id: string }[]; total: number }>(
      await ctx.call("/wishlist", guest),
    );
    const ids = await json<{ ids: string[] }>(
      await ctx.call("/wishlist/ids", guest),
    );

    expect(list.items.map((item) => item.id)).toEqual([visible.experienceId]);
    expect(list.total).toBe(1);
    expect(ids.ids).not.toContain(theirs.experienceId);
  });

  it("refuses unknown or unpublished listings and signed-out callers", async () => {
    const guest = await ctx.signIn();
    const draft = await ctx.createListing(host.id);
    await ctx.db
      .update(ctx.schema.experience)
      .set({ status: "DRAFT" })
      .where(ctx.orm.eq(ctx.schema.experience.id, draft.experienceId));

    expect(
      (await ctx.call("/wishlist/nope", guest, { method: "PUT" })).status,
    ).toBe(404);
    expect(
      (
        await ctx.call(`/wishlist/${draft.experienceId}`, guest, {
          method: "PUT",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.call(`/wishlist/${draft.experienceId}`, null, {
          method: "PUT",
        })
      ).status,
    ).toBe(401);
    expect((await ctx.call("/wishlist", null)).status).toBe(401);
  });

  it("refuses a banned account", async () => {
    const guest = await ctx.signIn();
    const { experienceId } = await ctx.createListing(host.id);

    await ctx.db
      .update(ctx.schema.user)
      .set({ banned: true })
      .where(ctx.orm.eq(ctx.schema.user.id, guest.id));

    const response = await ctx.call(`/wishlist/${experienceId}`, guest, {
      method: "PUT",
    });
    expect(response.status).toBe(403);
    expect(await favoritesOf(guest.id)).toHaveLength(0);
  });
});

describe("notifications", () => {
  it("lists only the caller's own and counts unread", async () => {
    const mine = await ctx.signIn();
    const other = await ctx.signIn();
    await insertNotification(mine.id);
    await insertNotification(mine.id);
    await insertNotification(other.id);

    const page = await json<{
      items: { id: string; isRead: boolean }[];
      unreadCount: number;
      total: number;
    }>(await ctx.call("/notifications", mine));
    const count = await json<{ count: number }>(
      await ctx.call("/notifications/unread-count", mine),
    );

    expect(page.items).toHaveLength(2);
    expect(page.total).toBe(2);
    expect(page.unreadCount).toBe(2);
    expect(count.count).toBe(2);
  });

  it("cannot read or mark another user's notification", async () => {
    const owner = await ctx.signIn();
    const intruder = await ctx.signIn();
    const note = await insertNotification(owner.id);

    const response = await ctx.call(
      `/notifications/${note.id}/read`,
      intruder,
      {
        method: "POST",
      },
    );
    expect(response.status).toBe(404);

    const [after] = await ctx.notificationsOf(owner.id);
    expect(after?.readAt).toBeNull();

    const intruderList = await json<{ items: unknown[] }>(
      await ctx.call("/notifications", intruder),
    );
    expect(intruderList.items).toHaveLength(0);
  });

  it("marks one read (idempotently) and all read, only for the caller", async () => {
    const owner = await ctx.signIn();
    const bystander = await ctx.signIn();
    const first = await insertNotification(owner.id);
    await insertNotification(owner.id);
    await insertNotification(bystander.id);

    const read = () =>
      ctx.call(`/notifications/${first.id}/read`, owner, { method: "POST" });
    expect((await read()).status).toBe(200);
    const stamp = (await ctx.notificationsOf(owner.id)).find(
      (row) => row.id === first.id,
    )?.readAt;
    expect(stamp).not.toBeNull();
    expect((await read()).status).toBe(200);
    expect(
      (await ctx.notificationsOf(owner.id)).find((row) => row.id === first.id)
        ?.readAt,
    ).toEqual(stamp);

    const all = await json<{ updated: number }>(
      await ctx.call("/notifications/read-all", owner, { method: "POST" }),
    );
    expect(all.updated).toBe(1);
    expect(
      (await ctx.notificationsOf(owner.id)).every((row) => row.readAt),
    ).toBe(true);
    expect(
      (await ctx.notificationsOf(bystander.id)).every((row) => !row.readAt),
    ).toBe(true);
  });

  it("filters to unread and refuses signed-out callers", async () => {
    const owner = await ctx.signIn();
    const read = await insertNotification(owner.id);
    await insertNotification(owner.id);
    await ctx.call(`/notifications/${read.id}/read`, owner, { method: "POST" });

    const unread = await json<{ items: unknown[]; total: number }>(
      await ctx.call("/notifications?unread=true", owner),
    );
    expect(unread.total).toBe(1);
    expect((await ctx.call("/notifications", null)).status).toBe(401);
  });

  it("stores facts, never rendered text, and only in-app links", async () => {
    const { notify } = await import("../modules/notifications/notify");
    const owner = await ctx.signIn();

    await ctx.db.transaction((tx) =>
      notify(tx, {
        userId: owner.id,
        type: "BOOKING_CONFIRMED",
        data: { bookingId: "b1", code: "VYB-1", titleAr: "ا", titleEn: "A" },
        link: "/trips/b1",
      }),
    );
    await expect(
      ctx.db.transaction((tx) =>
        notify(tx, {
          userId: owner.id,
          type: "ADMIN",
          data: {},
          link: "https://evil.example/phish",
        }),
      ),
    ).rejects.toThrow(/in-app path/);

    const rows = await ctx.notificationsOf(owner.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.data).toMatchObject({ code: "VYB-1", titleEn: "A" });
  });
});
