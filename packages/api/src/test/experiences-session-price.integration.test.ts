/**
 * Search with per-session prices on a REAL Postgres database
 * (`<DATABASE_URL db>_test_searchprice`): cards show the cheapest bookable
 * session ("from"), price sorting and the facet range use session prices, and
 * date + party size + price bounds must hold for the SAME session.
 * Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: BookingsTest;
let queries: typeof import("../modules/experiences/queries");
let schemas: typeof import("../modules/experiences/schema");
let hostId = "";
const ids = { sessionPriced: "", plain: "", noSessions: "" };
let sessionDay = "";

beforeAll(async () => {
  t = await setupBookingsTest("searchprice");
  queries = await import("../modules/experiences/queries");
  schemas = await import("../modules/experiences/schema");

  /* Listing price 100 SAR, but its only open session costs 300 SAR. */
  const priced = await t.createListing({ priceHalalas: 10_000 });
  hostId = priced.hostId;
  ids.sessionPriced = priced.experienceId;
  await t.db
    .insert(t.schema.slotPrice)
    .values({ slotId: priced.slotId, priceHalalas: 30_000 });
  /* The calendar day in the listing's zone (Riyadh, UTC+3). */
  sessionDay = new Date(priced.startsAt.getTime() + 3 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  ids.plain = (
    await t.createListing({ hostId, priceHalalas: 20_000 })
  ).experienceId;

  /* No open session at all: the listing price still stands in. */
  const empty = await t.createListing({ hostId, priceHalalas: 15_000 });
  ids.noSessions = empty.experienceId;
  await t.db
    .delete(t.schema.availabilitySlot)
    .where(t.orm.eq(t.schema.availabilitySlot.id, empty.slotId));
}, TIMEOUT);

afterAll(async () => {
  await t?.db.$client.end();
});

const search = (query: Record<string, unknown>) =>
  queries.listExperiences(
    schemas.listExperiencesQuerySchema.parse({ hostId, ...query }),
    "en",
  );

const idsOf = (result: { items: { id: string }[] }) =>
  result.items.map((item) => item.id).sort();

describe("search with per-session prices (review P2)", () => {
  it("shows the cheapest bookable session as the card price", async () => {
    const { items } = await search({});
    const price = (id: string) =>
      items.find((item) => item.id === id)?.priceHalalas;
    expect(price(ids.sessionPriced)).toBe(30_000);
    expect(price(ids.plain)).toBe(20_000);
    expect(price(ids.noSessions)).toBe(15_000);
  });

  it("filters on the price of a real session", async () => {
    expect(idsOf(await search({ maxPriceHalalas: 25_000 }))).toEqual(
      [ids.plain, ids.noSessions].sort(),
    );
    expect(idsOf(await search({ minPriceHalalas: 25_000 }))).toEqual([
      ids.sessionPriced,
    ]);
    /* Date + price must hold for the same session. */
    expect(
      idsOf(await search({ date: sessionDay, maxPriceHalalas: 25_000 })),
    ).not.toContain(ids.sessionPriced);
    expect(
      idsOf(await search({ date: sessionDay, minPriceHalalas: 25_000 })),
    ).toEqual([ids.sessionPriced]);
  });

  it("sorts by the session price and widens the facet range", async () => {
    const { items } = await search({ sort: "price_asc" });
    expect(items.map((item) => item.id)).toEqual([
      ids.noSessions,
      ids.plain,
      ids.sessionPriced,
    ]);

    const facets = await queries.getFacets("en");
    expect(facets.price).toEqual({ minHalalas: 15_000, maxHalalas: 30_000 });
  });
});
