/**
 * Communities: browse, detail, join / leave and owner powers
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

interface Card {
  slug: string;
  name: string;
  memberCount: number;
  cityLabel: string | null;
}
interface List {
  items: Card[];
  total: number;
  totalPages: number;
}

const membersOf = async (slug: string) => {
  const [row] = await ctx.db
    .select()
    .from(ctx.schema.community)
    .where(ctx.orm.eq(ctx.schema.community.slug, slug));
  const rows = await ctx.db
    .select()
    .from(ctx.schema.communityMembership)
    .where(
      ctx.orm.eq(ctx.schema.communityMembership.communityId, row?.id ?? ""),
    );

  return { stored: row?.memberCount ?? -1, rows: rows.length };
};

const shownCount = async (slug: string) =>
  (
    await ctx.json<{ community: Card }>(
      await ctx.call(`/communities/${slug}`, null),
    )
  ).community.memberCount;

beforeAll(async () => {
  ctx = await setupCommunities("comm_members");
  owner = await ctx.signIn({ role: "HOST" });
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("browse", () => {
  it("lists, filters, searches and sorts communities for guests, with no personal data", async () => {
    const big = await ctx.createCommunity(owner.id, {
      slug: "big-coffee",
      nameAr: "قهوة الرياض",
      nameEn: "Riyadh coffee",
      city: "Riyadh",
      tags: ["coffee"],
    });
    await ctx.createCommunity(owner.id, {
      slug: "small-divers",
      nameAr: "الغواصون",
      nameEn: "Divers",
      city: "Jeddah",
      tags: ["diving"],
    });
    for (let i = 0; i < 2; i += 1) {
      const member = await ctx.signIn();
      await ctx.join(member, big.slug);
    }

    const response = await ctx.call("/communities?locale=en", null);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(text).not.toContain("@test.local");
    const list = JSON.parse(text) as List;
    expect(list.items[0]?.slug).toBe("big-coffee");
    expect(list.items[0]?.memberCount).toBe(3);
    expect(list.items[0]?.cityLabel).toBe("Riyadh");

    const byCity = await ctx.json<List>(
      await ctx.call("/communities?city=Jeddah&locale=ar", null),
    );
    expect(byCity.items.map((i) => i.slug)).toEqual(["small-divers"]);
    expect(byCity.items[0]?.name).toBe("الغواصون");

    const byTag = await ctx.json<List>(
      await ctx.call("/communities?tag=coffee", null),
    );
    expect(byTag.items.map((i) => i.slug)).toEqual(["big-coffee"]);

    const byText = await ctx.json<List>(
      await ctx.call("/communities?q=Diver", null),
    );
    expect(byText.items.map((i) => i.slug)).toEqual(["small-divers"]);

    const wildcard = await ctx.json<List>(
      await ctx.call("/communities?q=%25", null),
    );
    expect(wildcard.total).toBe(0);

    const paged = await ctx.json<List>(
      await ctx.call("/communities?pageSize=1&page=2", null),
    );
    expect(paged.items).toHaveLength(1);
    expect(paged.totalPages).toBeGreaterThanOrEqual(2);
  });

  it("returns the detail in both languages and a 404 for an unknown slug", async () => {
    const community = await ctx.createCommunity(owner.id);
    const detail = await ctx.json<{
      community: { nameAr: string; nameEn: string; name: string };
      viewer: { signedIn: boolean; isMember: boolean; isOwner: boolean };
    }>(await ctx.call(`/communities/${community.slug}?locale=en`, null));

    expect(detail.community.nameAr).toBe("نادي المشي");
    expect(detail.community.nameEn).toBe("Hiking club");
    expect(detail.community.name).toBe("Hiking club");
    expect(detail.viewer).toEqual({
      signedIn: false,
      isMember: false,
      isOwner: false,
    });

    const mine = await ctx.json<typeof detail>(
      await ctx.call(`/communities/${community.slug}`, owner),
    );
    expect(mine.viewer).toEqual({
      signedIn: true,
      isMember: true,
      isOwner: true,
    });

    expect((await ctx.call("/communities/does-not-exist", null)).status).toBe(
      404,
    );
  });

  it("links public experiences that share an interest, never an unapproved one", async () => {
    const community = await ctx.createCommunity(owner.id, { tags: ["desert"] });
    const approved = await ctx.createListing(owner.id, "DESERT");
    const hiddenListing = await ctx.createListing(owner.id, "DESERT");
    await ctx.db
      .update(ctx.schema.experience)
      .set({ status: "PAUSED" })
      .where(ctx.orm.eq(ctx.schema.experience.id, hiddenListing));

    const detail = await ctx.json<{ linkedExperiences: { id: string }[] }>(
      await ctx.call(`/communities/${community.slug}`, null),
    );
    const ids = detail.linkedExperiences.map((e) => e.id);
    expect(ids).toContain(approved);
    expect(ids).not.toContain(hiddenListing);
  });
});

describe("join and leave", () => {
  it("needs a signed-in, verified, active account", async () => {
    const community = await ctx.createCommunity(owner.id);
    const unverified = await ctx.signIn({ verified: false });
    const banned = await ctx.signIn();
    await ctx.ban(banned.id);

    expect(
      (
        await ctx.call(`/communities/${community.slug}/membership`, null, {
          method: "PUT",
        })
      ).status,
    ).toBe(401);
    expect((await ctx.join(unverified, community.slug)).status).toBe(403);
    expect((await ctx.join(banned, community.slug)).status).toBe(403);
    expect(
      (await ctx.call("/communities/nope/membership", owner, { method: "PUT" }))
        .status,
    ).toBe(404);
    expect((await membersOf(community.slug)).rows).toBe(1);
  });

  it("is idempotent and keeps the count right", async () => {
    const community = await ctx.createCommunity(owner.id);
    const guest = await ctx.signIn();

    const first = await ctx.json<{ joined: boolean; memberCount: number }>(
      await ctx.join(guest, community.slug),
    );
    const second = await ctx.json<typeof first>(
      await ctx.join(guest, community.slug),
    );
    expect(first).toEqual({ joined: true, memberCount: 2 });
    expect(second).toEqual({ joined: true, memberCount: 2 });

    const leave = () =>
      ctx.call(`/communities/${community.slug}/membership`, guest, {
        method: "DELETE",
      });
    expect(await ctx.json(await leave())).toEqual({
      joined: false,
      memberCount: 1,
    });
    expect(await ctx.json(await leave())).toEqual({
      joined: false,
      memberCount: 1,
    });
    expect(await membersOf(community.slug)).toEqual({ stored: 1, rows: 1 });
  });

  it("holds the count under parallel joins and leaves", async () => {
    const community = await ctx.createCommunity(owner.id);
    const guests = await Promise.all(
      Array.from({ length: 8 }, () => ctx.signIn()),
    );

    /* Eight people, each tapping "join" three times at once. */
    const joins = await Promise.all(
      guests.flatMap((guest) =>
        Array.from({ length: 3 }, () => ctx.join(guest, community.slug)),
      ),
    );
    expect(joins.every((response) => response.status === 200)).toBe(true);
    expect(await membersOf(community.slug)).toEqual({ stored: 9, rows: 9 });
    expect(await shownCount(community.slug)).toBe(9);

    const leaves = await Promise.all(
      guests.flatMap((guest) =>
        Array.from({ length: 3 }, () =>
          ctx.call(`/communities/${community.slug}/membership`, guest, {
            method: "DELETE",
          }),
        ),
      ),
    );
    expect(leaves.every((response) => response.status === 200)).toBe(true);
    expect(await membersOf(community.slug)).toEqual({ stored: 1, rows: 1 });
  });

  it("does not count or list a suspended member", async () => {
    const community = await ctx.createCommunity(owner.id);
    const guest = await ctx.signIn({ name: "Layla Saleh" });
    await ctx.join(guest, community.slug);
    expect(await shownCount(community.slug)).toBe(2);

    await ctx.ban(guest.id);
    expect(await shownCount(community.slug)).toBe(1);
    const members = await ctx.json<{ items: { id: string; name: string }[] }>(
      await ctx.call(`/communities/${community.slug}/members`, owner),
    );
    expect(members.items.map((m) => m.id)).toEqual([owner.id]);
  });

  it("never shows an e-mail-derived name in the member list", async () => {
    const community = await ctx.createCommunity(owner.id);
    const email = "leaky.person@test.local";
    const [row] = await ctx.db
      .insert(ctx.schema.user)
      .values({
        id: `u_${ctx.unique()}`,
        name: "leaky.person",
        email,
        emailVerified: true,
      })
      .returning();
    await ctx.db
      .insert(ctx.schema.communityMembership)
      .values({ communityId: community.id, userId: row?.id ?? "" });

    const text = await (
      await ctx.call(`/communities/${community.slug}/members`, owner)
    ).text();
    expect(text).not.toContain("leaky");
    expect(text).not.toContain("@");
    const body = JSON.parse(text) as { items: { id: string; name: string }[] };
    expect(body.items.find((m) => m.id === row?.id)?.name).toBe("");
  });

  it("shows the member list to members only", async () => {
    const community = await ctx.createCommunity(owner.id);
    const stranger = await ctx.signIn();
    const path = `/communities/${community.slug}/members`;

    expect((await ctx.call(path, null)).status).toBe(401);
    expect((await ctx.call(path, stranger)).status).toBe(403);
    await ctx.join(stranger, community.slug);
    expect((await ctx.call(path, stranger)).status).toBe(200);
  });

  it("keeps the owner in their community", async () => {
    const community = await ctx.createCommunity(owner.id);
    const response = await ctx.call(
      `/communities/${community.slug}/membership`,
      owner,
      {
        method: "DELETE",
      },
    );
    expect(response.status).toBe(409);
    expect((await membersOf(community.slug)).rows).toBe(1);
  });
});

describe("owner powers stay inside their own community", () => {
  it("lets the owner remove a member, and nobody else", async () => {
    const mine = await ctx.createCommunity(owner.id);
    const otherOwner = await ctx.signIn({ role: "HOST" });
    const theirs = await ctx.createCommunity(otherOwner.id);
    const guest = await ctx.signIn();
    await ctx.join(guest, mine.slug);
    await ctx.join(guest, theirs.slug);

    const remove = (user: SignedInUser, slug: string) =>
      ctx.call(`/communities/${slug}/members/${guest.id}`, user, {
        method: "DELETE",
      });

    expect((await remove(guest, mine.slug)).status).toBe(403);
    expect((await remove(otherOwner, mine.slug)).status).toBe(403);
    expect((await remove(owner, theirs.slug)).status).toBe(403);
    expect((await membersOf(mine.slug)).rows).toBe(2);

    expect((await remove(owner, mine.slug)).status).toBe(200);
    expect((await remove(owner, mine.slug)).status).toBe(200);
    expect(await membersOf(mine.slug)).toEqual({ stored: 1, rows: 1 });
    expect((await membersOf(theirs.slug)).rows).toBe(2);

    const self = await ctx.call(
      `/communities/${mine.slug}/members/${owner.id}`,
      owner,
      {
        method: "DELETE",
      },
    );
    expect(self.status).toBe(409);
  });
});

describe("creating a community", () => {
  const input = {
    nameAr: "متسلقو أبها",
    nameEn: "Abha Climbers",
    descriptionAr: "مجتمع لمحبي التسلق والمشي في جبال السروات.",
    descriptionEn: "Climbing and trail days in the Sarawat mountains.",
    city: "Abha",
    tags: ["Climbing", "hiking"],
  };

  it("is for hosts and admins only", async () => {
    const guest = await ctx.signIn();
    const unverifiedHost = await ctx.signIn({ role: "HOST", verified: false });

    expect(
      (await ctx.call("/communities", guest, { method: "POST", json: input }))
        .status,
    ).toBe(403);
    expect(
      (
        await ctx.call("/communities", unverifiedHost, {
          method: "POST",
          json: input,
        })
      ).status,
    ).toBe(403);
    expect(
      (await ctx.call("/communities", null, { method: "POST", json: input }))
        .status,
    ).toBe(401);
  });

  it("makes the creator the owner and first member, and gives a clashing name its own slug", async () => {
    const host = await ctx.signIn({ role: "HOST" });
    const first = await ctx.json<{ slug: string }>(
      await ctx.call("/communities", host, { method: "POST", json: input }),
    );
    const second = await ctx.json<{ slug: string }>(
      await ctx.call("/communities", host, { method: "POST", json: input }),
    );
    expect(first.slug).toBe("abha-climbers");
    expect(second.slug).not.toBe(first.slug);

    const detail = await ctx.json<{
      community: { memberCount: number; tags: string[] };
      viewer: { isOwner: boolean; isMember: boolean };
    }>(await ctx.call(`/communities/${first.slug}`, host));
    expect(detail.community.memberCount).toBe(1);
    expect(detail.community.tags).toEqual(["climbing", "hiking"]);
    expect(detail.viewer).toMatchObject({ isOwner: true, isMember: true });
  });

  it("refuses markup in names and descriptions", async () => {
    const host = await ctx.signIn({ role: "HOST" });
    const response = await ctx.call("/communities", host, {
      method: "POST",
      json: {
        ...input,
        descriptionEn: "<script>alert(1)</script> a long enough text",
      },
    });
    expect(response.status).toBe(422);
  });
});
