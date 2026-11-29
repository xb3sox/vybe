/**
 * Communities: posts, comments, likes, moderation and notifications
 * (real Postgres, real router, real sessions).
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
let communityId: string;
let member: SignedInUser;

interface Post {
  id: string;
  body: string;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  isMine: boolean;
  pinned: boolean;
  editedAt: string | null;
  author: { id: string; name: string };
}
interface Page {
  items: Post[];
  nextCursor: string | null;
}
interface Detail {
  pinned: Post[];
  posts: Page;
}

const post = async (user: SignedInUser, text: string, path = slug) =>
  ctx.json<Post>(await ctx.createPost(user, path, text));

const detail = async (user: SignedInUser | null = null, path = slug) =>
  ctx.json<Detail>(await ctx.call(`/communities/${path}`, user));

const feedIds = async (user: SignedInUser | null = null) =>
  (await detail(user)).posts.items.map((p) => p.id);

const send = (
  user: SignedInUser | null,
  path: string,
  method: string,
  json?: unknown,
) => ctx.call(`/communities${path}`, user, { method, json });

const freshMember = async (target = slug) => {
  const user = await ctx.signIn();
  await ctx.join(user, target);

  return user;
};

beforeAll(async () => {
  ctx = await setupCommunities("comm_posts");
  owner = await ctx.signIn({ role: "HOST" });
  const community = await ctx.createCommunity(owner.id);
  slug = community.slug;
  communityId = community.id;
  member = await freshMember();
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("posting", () => {
  it("needs membership, a verified e-mail and an active account", async () => {
    const stranger = await ctx.signIn();
    const unverified = await ctx.signIn({ verified: false });
    await ctx.join(unverified, slug);
    const banned = await freshMember();
    await ctx.ban(banned.id);

    const notMember = await ctx.createPost(stranger, slug, "Hello everyone");
    expect(notMember.status).toBe(403);
    expect((await ctx.json<{ code: string }>(notMember)).code).toBe(
      "communities:error.notMember",
    );
    expect(
      (await ctx.createPost(unverified, slug, "Hello everyone")).status,
    ).toBe(403);
    expect((await ctx.createPost(banned, slug, "Hello everyone")).status).toBe(
      403,
    );
    expect(
      (
        await ctx.call(`/communities/${slug}/posts`, null, {
          method: "POST",
          json: { body: "Hello" },
        })
      ).status,
    ).toBe(401);
    expect(
      (await ctx.createPost(member, "no-such-community", "Hello everyone"))
        .status,
    ).toBe(404);
  });

  it("stores plain text only and refuses markup", async () => {
    const created = await post(
      member,
      "  Weekend  trail‮ plan \n\n\n\n for Friday  ",
    );
    expect(created.body).toBe("Weekend  trail plan \n\n for Friday");
    expect(created.isMine).toBe(true);

    for (const body of ["<b>bold</b> text", "x", "   ", "a".repeat(1001)]) {
      expect((await ctx.createPost(member, slug, body)).status).toBe(422);
    }

    const [row] = await ctx.db
      .select()
      .from(ctx.schema.communityPost)
      .where(ctx.orm.eq(ctx.schema.communityPost.id, created.id));
    expect(row?.body).toBe(created.body);
  });

  it("can share a public experience, not an unlisted one", async () => {
    const listing = await ctx.createListing(owner.id);
    const draft = await ctx.createListing(owner.id);
    await ctx.db
      .update(ctx.schema.experience)
      .set({ status: "PENDING" })
      .where(ctx.orm.eq(ctx.schema.experience.id, draft));

    const ok = await ctx.call(`/communities/${slug}/posts`, member, {
      method: "POST",
      json: { body: "This one was great", experienceId: listing },
    });
    expect(ok.status).toBe(201);
    expect(
      (await ctx.json<{ experience: { id: string } | null }>(ok)).experience
        ?.id,
    ).toBe(listing);

    const bad = await ctx.call(`/communities/${slug}/posts`, member, {
      method: "POST",
      json: { body: "Hidden gem", experienceId: draft },
    });
    expect(bad.status).toBe(422);
  });

  it("limits posts per person per minute, even when sent at once", async () => {
    const poster = await freshMember();
    const responses = await Promise.all(
      Array.from({ length: 9 }, (_, i) =>
        ctx.createPost(poster, slug, `Parallel post ${i}`),
      ),
    );
    const statuses = responses.map((response) => response.status);

    expect(statuses.filter((s) => s === 201)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(4);
    const refused = responses.find((response) => response.status === 429);
    expect((await ctx.json<{ code: string }>(refused as Response)).code).toBe(
      "communities:error.tooFast",
    );
  });
});

describe("reading", () => {
  it("pages the feed with a cursor, newest first, pinned posts apart", async () => {
    const created = await ctx.createCommunity(owner.id);
    const target = created.slug;
    const author = await freshMember(target);
    const ids: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      const [row] = await ctx.db
        .insert(ctx.schema.communityPost)
        .values({
          communityId: created.id,
          authorId: author.id,
          body: `Post number ${i}`,
          createdAt: new Date(Date.now() - (20 - i) * 60_000),
        })
        .returning();
      ids.unshift(row?.id ?? "");
    }

    const first = await detail(null, target);
    expect(first.posts.items.map((p) => p.id)).toEqual(ids.slice(0, 10));
    expect(first.posts.nextCursor).not.toBeNull();

    const next = await ctx.json<Page>(
      await ctx.call(
        `/communities/${target}/posts?cursor=${encodeURIComponent(first.posts.nextCursor ?? "")}`,
        null,
      ),
    );
    expect(next.items.map((p) => p.id)).toEqual(ids.slice(10));
    expect(next.nextCursor).toBeNull();

    const bad = await ctx.call(
      `/communities/${target}/posts?cursor=not a cursor`,
      null,
    );
    expect(bad.status).toBe(422);
  });

  it("carries no personal data, only a public name", async () => {
    const named = await ctx.signIn({ name: "Layla Saleh" });
    await ctx.join(named, slug);
    await post(named, "A post by a named person");

    const text = await (await ctx.call(`/communities/${slug}`, null)).text();
    expect(text).not.toContain("@test.local");
    expect(text).not.toContain("email");
    expect(text).toContain("Layla Saleh");
  });
});

describe("edit and delete", () => {
  it("lets only the author edit, and answers 404 to everyone else", async () => {
    const mine = await post(member, "My first words");
    const other = await freshMember();

    const edit = (user: SignedInUser, id: string, body: string) =>
      send(user, `/posts/${id}`, "PATCH", { body });

    expect((await edit(other, mine.id, "Hijacked text")).status).toBe(404);
    expect((await edit(owner, mine.id, "Hijacked text")).status).toBe(404);
    expect((await edit(member, "nope", "Hijacked text")).status).toBe(404);
    expect((await edit(member, mine.id, "<i>x</i> markup")).status).toBe(422);

    const edited = await ctx.json<Post>(
      await edit(member, mine.id, "Edited words"),
    );
    expect(edited.body).toBe("Edited words");
    expect(edited.editedAt).not.toBeNull();
  });

  it("lets the author delete their post for good; strangers get 404", async () => {
    const mine = await post(member, "To be deleted");
    const other = await freshMember();

    expect((await send(other, `/posts/${mine.id}`, "DELETE")).status).toBe(404);
    expect(await feedIds()).toContain(mine.id);

    expect((await send(member, `/posts/${mine.id}`, "DELETE")).status).toBe(
      200,
    );
    expect(await feedIds()).not.toContain(mine.id);
    expect((await send(member, `/posts/${mine.id}`, "DELETE")).status).toBe(
      404,
    );
  });
});

describe("moderation by the community owner", () => {
  it("lets the owner take down a post in their community and tells the author", async () => {
    const author = await freshMember();
    const theirs = await post(author, "Please take me down");
    const removed = await send(owner, `/posts/${theirs.id}`, "DELETE");
    expect(removed.status).toBe(200);

    expect(await feedIds()).not.toContain(theirs.id);
    const [row] = await ctx.db
      .select()
      .from(ctx.schema.communityPost)
      .where(ctx.orm.eq(ctx.schema.communityPost.id, theirs.id));
    expect(row?.hidden).toBe(true);

    const notices = await ctx.notificationsOf(author.id);
    const notice = notices.find((n) => n.data.event === "post.removed");
    expect(notice?.type).toBe("COMMUNITY");
    expect(notice?.link).toBe(`/communities/${slug}`);
    expect(JSON.stringify(notice?.data)).not.toContain("Please take me down");
  });

  it("does not let an owner touch another community, nor a member touch anything", async () => {
    const otherOwner = await ctx.signIn({ role: "HOST" });
    const other = await ctx.createCommunity(otherOwner.id);
    const mine = await post(await freshMember(), "Mine to keep");
    const elsewhere = await post(otherOwner, "Not yours to remove", other.slug);
    const pin = (user: SignedInUser, id: string) =>
      send(user, `/posts/${id}/pin`, "PUT");

    expect((await send(otherOwner, `/posts/${mine.id}`, "DELETE")).status).toBe(
      404,
    );
    expect((await send(owner, `/posts/${elsewhere.id}`, "DELETE")).status).toBe(
      404,
    );
    expect((await pin(otherOwner, mine.id)).status).toBe(404);
    expect((await pin(await freshMember(), mine.id)).status).toBe(404);
    expect(await feedIds()).toContain(mine.id);
  });

  it("pins and unpins posts, up to three, owner only", async () => {
    const posts = [] as Post[];
    for (let i = 0; i < 4; i += 1)
      posts.push(await post(owner, `Pinned candidate ${i}`));
    const pin = (id: string, method = "PUT") =>
      send(owner, `/posts/${id}/pin`, method);

    for (const item of posts.slice(0, 3))
      expect((await pin(item.id)).status).toBe(200);
    expect((await pin(posts[3]?.id ?? "")).status).toBe(409);
    expect((await pin(posts[0]?.id ?? "")).status).toBe(200);

    const view = await detail();
    expect(view.pinned.map((p) => p.id).sort()).toEqual(
      posts
        .slice(0, 3)
        .map((p) => p.id)
        .sort(),
    );
    expect(view.pinned.every((p) => p.pinned)).toBe(true);
    expect(view.posts.items.map((p) => p.id)).not.toContain(posts[0]?.id);

    expect((await pin(posts[0]?.id ?? "", "DELETE")).status).toBe(200);
    expect((await detail()).pinned.map((p) => p.id)).not.toContain(
      posts[0]?.id,
    );
    expect((await pin(posts[3]?.id ?? "")).status).toBe(200);
  });
});

describe("hidden and suspended content", () => {
  it("is missing from the feed, the pinned list, counts, comments and likes", async () => {
    const author = await freshMember();
    const reader = await freshMember();
    const hidden = await post(author, "Moderated away");
    const suspended = await post(author, "From a suspended account");
    const visible = await post(reader, "Still here");

    await send(reader, `/posts/${visible.id}/like`, "PUT");
    const cheerer = await freshMember();
    await send(cheerer, `/posts/${visible.id}/like`, "PUT");
    await send(cheerer, `/posts/${visible.id}/comments`, "POST", {
      body: "Nice one",
    });
    await send(owner, `/posts/${hidden.id}/pin`, "PUT");

    /* An admin hides one post; another account is suspended. */
    await ctx.db
      .update(ctx.schema.communityPost)
      .set({ hidden: true })
      .where(ctx.orm.eq(ctx.schema.communityPost.id, hidden.id));
    await ctx.db
      .update(ctx.schema.communityPost)
      .set({ authorId: cheerer.id })
      .where(ctx.orm.eq(ctx.schema.communityPost.id, suspended.id));

    const before = await ctx.json<Detail>(
      await ctx.call(`/communities/${slug}`, null),
    );
    expect(before.posts.items.map((p) => p.id)).toContain(suspended.id);

    await ctx.ban(cheerer.id);

    const view = await ctx.json<Detail>(
      await ctx.call(`/communities/${slug}`, null),
    );
    const shown = view.posts.items.map((p) => p.id);
    expect(shown).toContain(visible.id);
    expect(shown).not.toContain(hidden.id);
    expect(shown).not.toContain(suspended.id);
    expect(view.pinned.map((p) => p.id)).not.toContain(hidden.id);

    const kept = view.posts.items.find((p) => p.id === visible.id);
    expect(kept?.likeCount).toBe(1);
    expect(kept?.commentCount).toBe(0);

    const comments = await ctx.json<{ items: unknown[] }>(
      await ctx.call(`/communities/posts/${visible.id}/comments`, null),
    );
    expect(comments.items).toHaveLength(0);

    for (const id of [hidden.id, suspended.id]) {
      expect((await send(reader, `/posts/${id}/like`, "PUT")).status).toBe(404);
      expect(
        (
          await send(reader, `/posts/${id}/comments`, "POST", {
            body: "Hi there",
          })
        ).status,
      ).toBe(404);
      expect(
        (await ctx.call(`/communities/posts/${id}/comments`, null)).status,
      ).toBe(404);
      expect(
        (
          await send(author, `/posts/${id}`, "PATCH", {
            body: "Edit after hide",
          })
        ).status,
      ).toBe(404);
    }
  });
});

describe("likes", () => {
  it("is idempotent, members only, and the count follows the rows", async () => {
    const author = await freshMember();
    const target = await post(author, "Like this post");
    const fan = await freshMember();
    const stranger = await ctx.signIn();

    expect(
      (await send(stranger, `/posts/${target.id}/like`, "PUT")).status,
    ).toBe(403);
    expect((await send(null, `/posts/${target.id}/like`, "PUT")).status).toBe(
      401,
    );

    const twice = await Promise.all(
      Array.from({ length: 4 }, () =>
        send(fan, `/posts/${target.id}/like`, "PUT"),
      ),
    );
    expect(twice.every((r) => r.status === 200)).toBe(true);
    expect(
      await ctx.json(await send(fan, `/posts/${target.id}/like`, "PUT")),
    ).toEqual({
      liked: true,
      likeCount: 1,
    });

    const mine = await ctx.json<Detail>(
      await ctx.call(`/communities/${slug}`, fan),
    );
    expect(mine.posts.items.find((p) => p.id === target.id)).toMatchObject({
      likedByMe: true,
      likeCount: 1,
    });

    const [stored] = await ctx.db
      .select()
      .from(ctx.schema.communityPost)
      .where(ctx.orm.eq(ctx.schema.communityPost.id, target.id));
    expect(stored?.likeCount).toBe(1);

    const gone = await Promise.all(
      Array.from({ length: 3 }, () =>
        send(fan, `/posts/${target.id}/like`, "DELETE"),
      ),
    );
    expect(gone.every((r) => r.status === 200)).toBe(true);
    const [after] = await ctx.db
      .select()
      .from(ctx.schema.communityPost)
      .where(ctx.orm.eq(ctx.schema.communityPost.id, target.id));
    expect(after?.likeCount).toBe(0);
  });

  it("tells the author once per post, with a count, and not about their own like", async () => {
    const author = await freshMember();
    const target = await post(author, "Collapsing notices");
    await send(author, `/posts/${target.id}/like`, "PUT");
    expect(await ctx.notificationsOf(author.id)).toHaveLength(0);

    for (let i = 0; i < 3; i += 1) {
      await send(await freshMember(), `/posts/${target.id}/like`, "PUT");
    }

    const notices = (await ctx.notificationsOf(author.id)).filter(
      (n) => n.data.event === "post.like",
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]?.data).toMatchObject({ postId: target.id, count: 4 });
    expect(notices[0]?.link).toBe(`/communities/${slug}`);

    /* Once read, the next like starts a fresh notice. */
    await ctx.db
      .update(ctx.schema.notification)
      .set({ readAt: new Date() })
      .where(ctx.orm.eq(ctx.schema.notification.userId, author.id));
    await send(await freshMember(), `/posts/${target.id}/like`, "PUT");
    const next = (await ctx.notificationsOf(author.id)).filter(
      (n) => n.data.event === "post.like",
    );
    expect(next).toHaveLength(2);
  });
});

describe("comments", () => {
  it("needs membership and lists oldest first with a cursor", async () => {
    const author = await freshMember();
    const target = await post(author, "Talk about this");
    const stranger = await ctx.signIn();
    const talker = await freshMember();

    const add = (user: SignedInUser, body: string) =>
      send(user, `/posts/${target.id}/comments`, "POST", { body });

    expect((await add(stranger, "Can I join?")).status).toBe(403);
    expect((await add(talker, "<b>no</b> markup")).status).toBe(422);
    expect((await add(talker, "   ")).status).toBe(422);
    for (let i = 0; i < 3; i += 1)
      expect((await add(talker, `Comment ${i}`)).status).toBe(201);

    const page = await ctx.json<{
      items: { body: string; isMine: boolean; canRemove: boolean }[];
    }>(await ctx.call(`/communities/posts/${target.id}/comments`, talker));
    expect(page.items.map((c) => c.body)).toEqual([
      "Comment 0",
      "Comment 1",
      "Comment 2",
    ]);
    expect(page.items.every((c) => c.isMine && c.canRemove)).toBe(true);

    const count = (await detail()).posts.items.find(
      (p) => p.id === target.id,
    )?.commentCount;
    expect(count).toBe(3);

    const asOwner = await ctx.json<typeof page>(
      await ctx.call(`/communities/posts/${target.id}/comments`, owner),
    );
    expect(asOwner.items.every((c) => !c.isMine && c.canRemove)).toBe(true);
  });

  it("limits comments per person per minute", async () => {
    const author = await freshMember();
    const target = await post(author, "Busy thread");
    const talker = await freshMember();

    const responses = await Promise.all(
      Array.from({ length: 13 }, (_, i) =>
        send(talker, `/posts/${target.id}/comments`, "POST", {
          body: `Fast ${i}`,
        }),
      ),
    );
    expect(responses.filter((r) => r.status === 201)).toHaveLength(10);
    expect(responses.filter((r) => r.status === 429)).toHaveLength(3);
  });

  it("tells the post author, but not about their own comment", async () => {
    const author = await freshMember();
    const target = await post(author, "Notify me");
    await send(author, `/posts/${target.id}/comments`, "POST", {
      body: "Self reply",
    });
    expect(
      (await ctx.notificationsOf(author.id)).filter(
        (n) => n.data.event === "post.comment",
      ),
    ).toHaveLength(0);

    await send(await freshMember(), `/posts/${target.id}/comments`, "POST", {
      body: "Great post",
    });
    const notice = (await ctx.notificationsOf(author.id)).find(
      (n) => n.data.event === "post.comment",
    );
    expect(notice).toMatchObject({
      type: "COMMUNITY",
      link: `/communities/${slug}`,
    });
    expect(notice?.data).toMatchObject({ postId: target.id, communityId });
    expect(JSON.stringify(notice?.data)).not.toContain("Great post");
  });

  it("lets the author delete theirs, the owner hide any, and nobody else", async () => {
    const author = await freshMember();
    const target = await post(author, "Moderate the thread");
    const talker = await freshMember();
    const other = await freshMember();
    const make = async () =>
      (
        await ctx.json<{ id: string }>(
          await send(talker, `/posts/${target.id}/comments`, "POST", {
            body: "A comment",
          }),
        )
      ).id;

    const own = await make();
    const hideMe = await make();
    const keep = await make();

    expect((await send(other, `/comments/${keep}`, "DELETE")).status).toBe(404);
    expect((await send(author, `/comments/${keep}`, "DELETE")).status).toBe(
      404,
    );
    expect((await send(talker, `/comments/${own}`, "DELETE")).status).toBe(200);
    expect((await send(owner, `/comments/${hideMe}`, "DELETE")).status).toBe(
      200,
    );

    const left = await ctx.json<{ items: { id: string }[] }>(
      await ctx.call(`/communities/posts/${target.id}/comments`, null),
    );
    expect(left.items.map((c) => c.id)).toEqual([keep]);
  });
});
