/**
 * Discover API, list side (`GET /api/experiences`, `/facets`) — run against a
 * REAL Postgres database (`<DATABASE_URL db>_test_discover`).
 *
 * Pins: only approved listings are public, responses carry no PII, Arabic and
 * English search, filters, sorting and pagination. Never weaken them.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  DAY,
  dayIn,
  future,
  get,
  GUEST_EMAIL,
  HOST_EMAIL,
  HOUR,
  PUBLIC_SLUGS,
  search,
  setupDiscover,
  slotDays,
  teardownDiscover,
  TIMEOUT,
} from "./experiences.fixtures";

import type {
  ExperienceDetailDto,
  ExperienceListDto,
  FacetsDto,
  ReviewPageDto,
} from "../modules/experiences/schema";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

beforeAll(async () => {
  await setupDiscover("discover");
}, TIMEOUT);

afterAll(teardownDiscover);

describe("only published listings are public", () => {
  it("lists approved, unlocked listings and nothing else", async () => {
    expect(await search("")).toEqual(PUBLIC_SLUGS);
  });

  it("never finds a hidden listing through search or filters", async () => {
    expect(await search("q=hidden")).toEqual([]);
    expect(await search("q=locked")).toEqual([]);
    expect(await search("q=heritage")).toEqual(["diriyah-heritage-walk"]);
    expect(await search("category=HERITAGE")).toEqual([
      "diriyah-heritage-walk",
    ]);
  });

  it.each([
    "hidden-draft",
    "hidden-pending",
    "hidden-rejected",
    "hidden-paused",
    "hidden-archived",
    "hidden-locked",
    "does-not-exist",
  ])("answers 404 for %s on every detail route", async (slug) => {
    for (const suffix of ["", "/slots", "/reviews", "/similar"]) {
      const { status } = await get(`/${slug}${suffix}`);
      expect(status).toBe(404);
    }
  });

  it("counts only public listings in the facets", async () => {
    const { body } = await get<FacetsDto>("/facets");

    expect(body.total).toBe(PUBLIC_SLUGS.length);
    expect(body.cities).toEqual([
      { city: "Riyadh", country: "SA", count: 3, label: "Riyadh" },
      { city: "Dubai", country: "AE", count: 1, label: "Dubai" },
      { city: "Jeddah", country: "SA", count: 1, label: "Jeddah" },
    ]);
    expect(
      body.categories.find((row) => row.category === "HERITAGE")?.count,
    ).toBe(1);
    expect(body.price).toEqual({ minHalalas: 9_000, maxHalalas: 45_000 });
    expect(
      body.audiences.find((row) => row.audience === "FAMILIES")?.count,
    ).toBe(2);
  });

  it("names cities in the requested language", async () => {
    const { body } = await get<FacetsDto>("/facets?locale=ar", "ar");

    expect(body.cities.map((row) => row.label)).toEqual([
      "الرياض",
      "دبي",
      "جدة",
    ]);
  });
});

describe("no PII leaves the API", () => {
  it("keeps emails and account fields out of every payload", async () => {
    const payloads = await Promise.all([
      get("?pageSize=48"),
      get("/facets"),
      get("/diriyah-heritage-walk"),
      get("/diriyah-heritage-walk/reviews"),
      get("/diriyah-heritage-walk/slots"),
      get("/diriyah-heritage-walk/similar"),
    ]);

    for (const { status, body } of payloads) {
      expect(status).toBe(200);
      const text = JSON.stringify(body);

      expect(text).not.toContain(HOST_EMAIL);
      expect(text).not.toContain(GUEST_EMAIL);
      expect(text).not.toContain("@test.local");
      expect(text).not.toMatch(
        /"(email|emailVerified|phone|role|banned|banReason|hostId|hostRevokedByAdmin|rejectionNote|suspendedByAdmin|viewCount|meetingPoint|latitude|longitude)"/,
      );
    }
  });

  it("shows the host's public profile only", async () => {
    const { body } = await get<ExperienceDetailDto>("/diriyah-heritage-walk");

    expect(Object.keys(body.host).sort()).toEqual([
      "bio",
      "city",
      "id",
      "image",
      "isVerified",
      "listingCount",
      "memberSince",
      "name",
    ]);
    expect(body.host).toMatchObject({
      id: "h_riyadh",
      name: "Noura Al-Harbi",
      listingCount: 3,
    });
  });

  it("shows review authors by first name only", async () => {
    const { body } = await get<ReviewPageDto>("/diriyah-heritage-walk/reviews");

    expect(body.items.map((item) => item.author.name).sort()).toEqual([
      "Khalid",
      "Sara",
      "Sara",
    ]);
    expect(JSON.stringify(body)).not.toContain("Al-Qahtani");
  });
});

describe("search", () => {
  it("finds a listing by English words, prefixes and stems", async () => {
    expect(await search("q=heritage walk")).toEqual(["diriyah-heritage-walk"]);
    expect(await search("q=diri")).toEqual(["diriyah-heritage-walk"]);
    expect(await search("q=HIKES")).toEqual(["edge-of-the-world-hike"]);
    expect(await search("q=coffee dunes")).toEqual(["desert-coffee-evening"]);
  });

  it("tolerates a typo in the title", async () => {
    expect(await search("q=diriya")).toEqual(["diriyah-heritage-walk"]);
  });

  it("finds a listing by Arabic words", async () => {
    expect(await search("q=الدرعية", "ar")).toEqual(["diriyah-heritage-walk"]);
    expect(await search("q=القهوة", "ar")).toEqual(["desert-coffee-evening"]);
    expect(await search("q=جولة تراثية", "ar")).toEqual([
      "diriyah-heritage-walk",
    ]);
  });

  it("matches Arabic spelling variants (أ/ا, ة/ه, ى/ي, diacritics)", async () => {
    /* ة typed as ه */
    expect(await search("q=الدرعيه", "ar")).toEqual(["diriyah-heritage-walk"]);
    /* أ typed as ا, ة typed as ه */
    expect(await search("q=امسيه", "ar")).toEqual(["desert-coffee-evening"]);
    /* ى typed as ي */
    expect(await search("q=مقهي", "ar")).toEqual(["desert-coffee-evening"]);
    /* إ typed as ا, with diacritics on the query */
    expect(await search("q=اِلى حافة", "ar")).toEqual([
      "edge-of-the-world-hike",
    ]);
    expect(await search("q=أُمْسِيَة", "ar")).toEqual(["desert-coffee-evening"]);
  });

  it("requires the Arabic terms of a mixed Arabic and English query", async () => {
    /* "heritage" alone finds the Diriyah walk; that listing has no "القهوة". */
    expect(await search("q=heritage")).toContain("diriyah-heritage-walk");
    expect(await search("q=heritage القهوة")).toEqual([]);
    expect(await search("q=hikes حافة")).toEqual(["edge-of-the-world-hike"]);
    expect(await search("q=coffee القهوة")).toEqual(["desert-coffee-evening"]);
  });

  it("matches a single letter whole, not as a prefix", async () => {
    expect(await search("q=d")).toEqual([]);
  });

  it("understands a city named in the query, in either language", async () => {
    expect(await search("q=رياض", "ar")).toEqual([
      "desert-coffee-evening",
      "diriyah-heritage-walk",
      "edge-of-the-world-hike",
    ]);
    expect(await search("q=جده", "ar")).toEqual(["al-balad-food-walk"]);
    expect(await search("q=jeddah")).toEqual(["al-balad-food-walk"]);
    expect(await search("q=coffee riyadh")).toEqual(["desert-coffee-evening"]);
  });

  it("returns nothing for words no listing has, and everything for punctuation", async () => {
    expect(await search("q=zeppelin")).toEqual([]);
    expect(await search("q=%21%21%21")).toEqual(PUBLIC_SLUGS);
    expect(await search("q='; drop table experience; --")).toEqual([]);
  });

  it("ranks a title match first", async () => {
    const { body } = await get<ExperienceListDto>("?q=walk");

    expect(body.items[0]?.slug).toBe("diriyah-heritage-walk");
  });

  it("falls back to the other language when a translation is missing", async () => {
    const { body } = await get<ExperienceListDto>("?city=Jeddah&locale=en");

    expect(body.items[0]).toMatchObject({
      slug: "al-balad-food-walk",
      title: "جولة المذاقات في البلد",
      cityLabel: "Jeddah",
    });
  });
});

describe("filters", () => {
  it("filter by city, category and audience", async () => {
    expect(await search("city=Jeddah")).toEqual(["al-balad-food-walk"]);
    expect(await search("category=DESERT")).toEqual(["desert-coffee-evening"]);
    expect(await search("audience=WOMEN_ONLY")).toEqual([
      "desert-coffee-evening",
    ]);
    expect(await search("audience=FAMILIES")).toEqual([
      "al-balad-food-walk",
      "diriyah-heritage-walk",
    ]);
    expect(await search("audience=FAMILIES,EVERYONE")).toEqual([
      "diriyah-heritage-walk",
    ]);
    expect(await search("city=Riyadh&category=FOOD")).toEqual([]);
  });

  it("filter by price range in halalas", async () => {
    expect(await search("maxPriceHalalas=15000")).toEqual([
      "al-balad-food-walk",
      "dubai-creek-abra-tour",
    ]);
    expect(await search("minPriceHalalas=18000&maxPriceHalalas=32000")).toEqual(
      ["desert-coffee-evening", "diriyah-heritage-walk"],
    );
  });

  it("filter by group size", async () => {
    expect(await search("guests=10")).toEqual(["edge-of-the-world-hike"]);
    expect(await search("guests=5")).not.toContain("desert-coffee-evening");
  });

  it("filter by date: open, future slots with enough seats only", async () => {
    const near = dayIn(slotDays.near, "Asia/Riyadh");
    const far = dayIn(slotDays.far, "Asia/Riyadh");

    /* Coffee is sold out and the hike slot is cancelled on that day. */
    expect(await search(`date=${near}`)).toEqual(["diriyah-heritage-walk"]);
    expect(await search(`date=${far}&guests=2`)).toEqual([
      "diriyah-heritage-walk",
    ]);
    expect(await search(`date=${far}&guests=3`)).toEqual([]);
    expect(
      await search(
        `date=${dayIn(new Date(Date.now() - 5 * DAY), "Asia/Riyadh")}`,
      ),
    ).toEqual([]);
  });

  it("never offers a date the picker could not book", async () => {
    const far = dayIn(slotDays.far, "Asia/Riyadh");
    const beyond = dayIn(slotDays.beyond, "Asia/Riyadh");

    /* Al-Balad needs four guests and has one seat left on that day. */
    expect(await search(`date=${far}`)).toEqual(["diriyah-heritage-walk"]);
    expect(await search(`date=${far}&city=Jeddah`)).toEqual([]);
    /* The hike's only open slot is past the booking window. */
    expect(await search(`date=${beyond}`)).toEqual([]);

    const { body } = await get<ExperienceListDto>("?pageSize=48");
    const nextDate = (slug: string) =>
      body.items.find((item) => item.slug === slug)?.nextSlotAt;

    expect(nextDate("al-balad-food-walk")).toBeNull();
    expect(nextDate("edge-of-the-world-hike")).toBeNull();
    expect(nextDate("diriyah-heritage-walk")).not.toBeNull();
  });

  it("accepts a day range up to the cap", async () => {
    expect((await get("?date=2030-01-01&dateTo=2030-02-01")).status).toBe(200);
  });

  it("reads the day in the listing's own time zone", async () => {
    const instant = new Date(future(5, 21).getTime() + HOUR / 2);
    const dubaiDay = dayIn(instant, "Asia/Dubai");
    const utcDay = dayIn(instant, "UTC");

    expect(dubaiDay).not.toBe(utcDay);
    expect(await search(`date=${dubaiDay}`)).toEqual(["dubai-creek-abra-tour"]);
    expect(await search(`date=${utcDay}`)).toEqual([]);
  });

  it("filter by a day range", async () => {
    const from = dayIn(slotDays.near, "Asia/Riyadh");
    const to = dayIn(future(6), "Asia/Riyadh");

    expect(await search(`date=${from}&dateTo=${to}`)).toEqual([
      "diriyah-heritage-walk",
      "dubai-creek-abra-tour",
    ]);
  });

  it.each([
    "date=2026-02-30",
    "date=0000-01-01",
    "date=2030-01-01&dateTo=0000-01-01",
    "date=2030-01-01&dateTo=2030-03-15",
    "date=tomorrow",
    "dateTo=2030-01-01",
    "date=2030-01-05&dateTo=2030-01-01",
    "category=NIGHTLIFE",
    "audience=EVERYONE,VIP",
    "guests=0",
    "guests=99",
    "pageSize=500",
    "page=0",
    "sort=random",
    "minPriceHalalas=-1",
    "minPriceHalalas=500&maxPriceHalalas=100",
    "minPriceHalalas=1.5",
  ])("rejects invalid input %s with 422", async (query) => {
    const { status } = await get(`?${query}`);

    expect(status).toBe(422);
  });
});

const slugs = async (query: string) => {
  const { body } = await get<ExperienceListDto>(`?${query}`);

  return body.items.map((item) => item.slug);
};

describe("sorting and pagination", () => {
  it("puts featured and popular listings first by default", async () => {
    expect(await slugs("")).toEqual([
      "diriyah-heritage-walk",
      "desert-coffee-evening",
      "edge-of-the-world-hike",
      "al-balad-food-walk",
      "dubai-creek-abra-tour",
    ]);
  });

  it("sorts by price both ways", async () => {
    const ascending = await slugs("sort=price_asc");

    expect(ascending[0]).toBe("dubai-creek-abra-tour");
    expect(ascending.at(-1)).toBe("edge-of-the-world-hike");
    expect(await slugs("sort=price_desc")).toEqual([...ascending].reverse());
  });

  it("does not let a single review outrank an established rating", async () => {
    expect((await slugs("sort=rating"))[0]).toBe("diriyah-heritage-walk");
  });

  it("pages without overlap and reports honest totals", async () => {
    const pages = await Promise.all(
      [1, 2, 3, 4].map((page) =>
        get<ExperienceListDto>(`?pageSize=2&page=${page}&sort=price_asc`),
      ),
    );
    const seen = pages.flatMap(({ body }) => body.items.map((i) => i.slug));

    expect(pages.map(({ body }) => body.items.length)).toEqual([2, 2, 1, 0]);
    expect(new Set(seen).size).toBe(PUBLIC_SLUGS.length);
    expect([...seen].sort()).toEqual(PUBLIC_SLUGS);

    for (const { body } of pages) {
      expect(body).toMatchObject({ total: 5, totalPages: 3, pageSize: 2 });
    }
  });

  it("defaults to 12 per page", async () => {
    const { body } = await get<ExperienceListDto>("");

    expect(body).toMatchObject({ page: 1, pageSize: 12 });
  });

  it.each([
    "",
    "/facets",
    "/diriyah-heritage-walk",
    "/diriyah-heritage-walk/slots",
    "/diriyah-heritage-walk/reviews",
    "/diriyah-heritage-walk/similar",
  ])("never lets a shared cache keep %s", async (path) => {
    /* Moderation and language negotiation must reach every visitor at once. */
    expect((await get(path)).headers.get("cache-control")).toBe("no-store");
  });
});
