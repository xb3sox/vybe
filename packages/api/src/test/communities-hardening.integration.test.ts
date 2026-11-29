/**
 * Communities hardening (review findings): write limits that deleting cannot reset, like
 * notices that cannot be replayed, strict cursors, pin cap, reserved slugs, lock order.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupCommunities, TIMEOUT } from "./communities.fixtures";

import type { CommunitiesContext, SignedInUser } from "./communities.fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

let ctx: CommunitiesContext;
let owner: SignedInUser;
let slug: string;

const send = (
  user: SignedInUser | null,
  path: string,
  method: string,
  json?: unknown,
) => ctx.call(`/communities${path}`, user, { method, json });

const member = async () => {
  const user = await ctx.signIn();
  await ctx.join(user, slug);

  return user;
};

const postId = async (user: SignedInUser, text: string) =>
  (await ctx.json<{ id: string }>(await ctx.createPost(user, slug, text))).id;

beforeAll(async () => {
  ctx = await setupCommunities("comm_hardening");
  owner = await ctx.signIn({ role: "HOST" });
  slug = (await ctx.createCommunity(owner.id)).slug;
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("write limits", () => {
  it("do not come back when the person deletes what they wrote", async () => {
    const poster = await member();
    for (let i = 0; i < 5; i += 1) {
      const id = await postId(poster, `Quick post ${i}`);
      expect((await send(poster, `/posts/${id}`, "DELETE")).status).toBe(200);
    }

    expect((await ctx.createPost(poster, slug, "One too many")).status).toBe(
      429,
    );
  });

  it("cover comments too, and a deleted comment takes its notice with it", async () => {
    const author = await member();
    const talker = await member();
    const target = await postId(author, "Comment on me");

    for (let i = 0; i < 10; i += 1) {
      const response = await send(talker, `/posts/${target}/comments`, "POST", {
        body: `Spam ${i}`,
      });
      const comment = await ctx.json<{ id: string }>(response);
      expect(
        (await send(talker, `/comments/${comment.id}`, "DELETE")).status,
      ).toBe(200);
    }

    const extra = await send(talker, `/posts/${target}/comments`, "POST", {
      body: "Again",
    });
    expect(extra.status).toBe(429);
    const notices = (await ctx.notificationsOf(author.id)).filter(
      (n) => n.data.event === "post.comment",
    );
    expect(notices).toHaveLength(0);
  });
});

describe("like notices", () => {
  it("fire once per person and post, even after unliking or repeating", async () => {
    const author = await member();
    const fan = await member();
    const target = await postId(author, "Notice me once");
    const like = (method: string) => send(fan, `/posts/${target}/like`, method);
    const readAll = () =>
      ctx.db
        .update(ctx.schema.notification)
        .set({ readAt: new Date() })
        .where(ctx.orm.eq(ctx.schema.notification.userId, author.id));
    const notices = async () =>
      (await ctx.notificationsOf(author.id)).filter(
        (n) => n.data.event === "post.like",
      );

    await like("PUT");
    expect(await notices()).toHaveLength(1);
    await readAll();

    await like("PUT");
    await like("DELETE");
    await like("PUT");
    expect(await notices()).toHaveLength(1);
  });
});

describe("cursors", () => {
  it("refuse impossible timestamps with 422 instead of failing in the database", async () => {
    for (const bad of [
      "2026-99-99T00:00:00.000000Z~abc",
      "2026-02-30T00:00:00.000000Z~abc",
      "2026-01-01T25:00:00.000000Z~abc",
      "0000000000000000~abc",
    ]) {
      const cursor = encodeURIComponent(bad);
      expect(
        (await ctx.call(`/communities/${slug}/posts?cursor=${cursor}`, null))
          .status,
      ).toBe(422);
      expect(
        (await ctx.call(`/communities/${slug}?cursor=${cursor}`, null)).status,
      ).toBe(422);
    }
    const good = encodeURIComponent("2026-01-01T00:00:00.123456Z~abc");
    expect(
      (await ctx.call(`/communities/${slug}/posts?cursor=${good}`, null))
        .status,
    ).toBe(200);
  });
});

describe("pins", () => {
  it("count retained pins, so restoring a hidden post cannot exceed three", async () => {
    const target = (await ctx.createCommunity(owner.id)).slug;
    const ids: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      ids.push(
        (
          await ctx.json<{ id: string }>(
            await ctx.createPost(owner, target, `Pin ${i}`),
          )
        ).id,
      );
    }
    const pin = (id: string) => send(owner, `/posts/${id}/pin`, "PUT");
    for (const id of ids.slice(0, 3)) expect((await pin(id)).status).toBe(200);

    await ctx.db
      .update(ctx.schema.communityPost)
      .set({ hidden: true })
      .where(ctx.orm.eq(ctx.schema.communityPost.id, ids[0] ?? ""));
    expect((await pin(ids[3] ?? "")).status).toBe(409);

    await ctx.db
      .update(ctx.schema.communityPost)
      .set({ hidden: false })
      .where(ctx.orm.eq(ctx.schema.communityPost.id, ids[0] ?? ""));
    const view = await ctx.json<{ pinned: unknown[] }>(
      await ctx.call(`/communities/${target}`, null),
    );
    expect(view.pinned).toHaveLength(3);
  });
});

describe("slugs", () => {
  it("never take a name that a fixed route already uses", async () => {
    const host = await ctx.signIn({ role: "HOST" });
    const created = await ctx.json<{ slug: string }>(
      await send(host, "", "POST", {
        nameAr: "الوجوه",
        nameEn: "Facets",
        descriptionAr: "مجتمع للتجربة والاختبار والوصف الطويل.",
        descriptionEn: "A community for testing the reserved names.",
      }),
    );
    expect(created.slug).not.toBe("facets");
    expect(created.slug.startsWith("facets-")).toBe(true);

    const facets = await ctx.json<{ cities: unknown }>(
      await send(null, "/facets", "GET"),
    );
    expect(facets.cities).toBeDefined();
  });
});

describe("lock order", () => {
  it("lets a post be deleted while others like and unlike it, with no failures", async () => {
    const author = await member();
    const fans = await Promise.all(Array.from({ length: 4 }, member));

    for (let round = 0; round < 3; round += 1) {
      const target = await postId(author, `Contended ${round}`);
      for (const fan of fans) await send(fan, `/posts/${target}/like`, "PUT");

      const results = await Promise.all([
        send(author, `/posts/${target}`, "DELETE"),
        ...fans.map((fan) => send(fan, `/posts/${target}/like`, "DELETE")),
      ]);
      expect(
        results.map((r) => r.status).every((s) => s === 200 || s === 404),
      ).toBe(true);
    }
  });
});

describe("membership", () => {
  it("is checked inside the write: a removed member cannot post or like afterwards", async () => {
    const gone = await member();
    const target = await postId(owner, "Owner post");
    expect(
      (await send(owner, `/${slug}/members/${gone.id}`, "DELETE")).status,
    ).toBe(200);

    expect((await ctx.createPost(gone, slug, "After removal")).status).toBe(
      403,
    );
    expect((await send(gone, `/posts/${target}/like`, "PUT")).status).toBe(403);
    expect(
      (await send(gone, `/posts/${target}/comments`, "POST", { body: "Hi" }))
        .status,
    ).toBe(403);
  });
});
