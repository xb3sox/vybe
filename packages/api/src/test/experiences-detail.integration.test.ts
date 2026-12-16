/**
 * Discover API, detail side (`GET /api/experiences/:slug` and its sub-routes)
 * — run against a REAL Postgres database (`<DATABASE_URL db>_test_discover_detail`).
 *
 * Pins: localized detail, live slot availability, visible-only review
 * summaries and similar listings. Never weaken them.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  get,
  HOUR,
  setupDiscover,
  slotDays,
  teardownDiscover,
  TIMEOUT,
} from "./experiences.fixtures";

import type {
  ExperienceDetailDto,
  ReviewPageDto,
  SlotDto,
} from "../modules/experiences/schema";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

let ctx: Awaited<ReturnType<typeof setupDiscover>>;

beforeAll(async () => {
  ctx = await setupDiscover("discover_detail");
}, TIMEOUT);

afterAll(teardownDiscover);

/** Slot ids of the Dubai listing, with an optional query string. */
const dubaiSlotIds = async (query: string) =>
  (
    await get<{ slots: SlotDto[] }>(`/dubai-creek-abra-tour/slots${query}`)
  ).body.slots.map((slot) => slot.id);

/** A Dubai session past the slot cap (#131). */
const dubaiSlot = (
  id: string,
  startsAt: number,
  seatsLeft: number,
  status: "OPEN" | "FULL" | "CANCELLED" = "OPEN",
) => ({
  id,
  experienceId: "e_dubai",
  startsAt: new Date(startsAt),
  endsAt: new Date(startsAt + HOUR),
  capacity: 8,
  seatsLeft,
  status,
});

describe("experience detail", () => {
  it("returns the listing in the requested language", async () => {
    const [ar, en] = await Promise.all([
      get<ExperienceDetailDto>("/diriyah-heritage-walk", "ar"),
      get<ExperienceDetailDto>("/diriyah-heritage-walk", "en"),
    ]);

    expect(ar.body).toMatchObject({
      title: "جولة تراثية في الدرعية",
      cityLabel: "الرياض",
      included: ["مرشد مرخّص"],
    });
    expect(en.body).toMatchObject({
      title: "Diriyah heritage walk",
      cityLabel: "Riyadh",
      included: ["Licensed guide"],
      priceHalalas: 18_000,
      currency: "SAR",
      cancellationPolicy: "FLEXIBLE",
      timezone: "Asia/Riyadh",
    });
  });

  it("keeps the exact meeting spot out of the public listing", async () => {
    const { body } = await get<ExperienceDetailDto>("/diriyah-heritage-walk");
    const text = JSON.stringify(body);

    expect(body).not.toHaveProperty("meetingPoint");
    expect(body).not.toHaveProperty("latitude");
    expect(body).not.toHaveProperty("longitude");
    expect(text).not.toContain("Bujairi gate");
    expect(text).not.toContain("24.7337");
    expect(text).not.toContain("46.5727");
    expect(body.city).toBe("Riyadh");
  });

  it("hands the exact meeting spot to the booking slice only", async () => {
    const { getMeetingPointForBooking } =
      await import("../modules/experiences/detail");

    expect(await getMeetingPointForBooking("e_diriyah", "ar")).toEqual({
      meetingPoint: "بوابة البجيري",
      latitude: 24.7337,
      longitude: 46.5727,
    });
    expect(await getMeetingPointForBooking("missing", "en")).toBeNull();
  });

  it("lists upcoming slots only, soonest first, with seats left", async () => {
    const { body } = await get<ExperienceDetailDto>("/diriyah-heritage-walk");

    expect(body.slots.map((slot) => slot.id)).toEqual(["s_near", "s_far"]);
    expect(body.slots.map((slot) => slot.seatsLeft)).toEqual([8, 2]);
    expect(body.nextSlotAt).toBe(
      slotDays.near.toISOString().replace(".000Z", "Z"),
    );
  });

  it("reports a full slot as sold out and hides cancelled ones", async () => {
    const coffee = await get<{ slots: SlotDto[] }>(
      "/desert-coffee-evening/slots",
    );
    const hike = await get<{ slots: SlotDto[] }>(
      "/edge-of-the-world-hike/slots",
    );

    expect(coffee.body.slots).toMatchObject([{ id: "s_full", seatsLeft: 0 }]);
    expect(hike.body.slots).toEqual([]);
  });

  it("reflects a seat change at once (live availability)", async () => {
    await ctx.db
      .update(ctx.schema.availabilitySlot)
      .set({ seatsLeft: 5 })
      .where(ctx.eq(ctx.schema.availabilitySlot.id, "s_near"));

    const { body } = await get<{ slots: SlotDto[] }>(
      "/diriyah-heritage-walk/slots",
    );

    expect(body.slots[0]).toMatchObject({ id: "s_near", seatsLeft: 5 });

    await ctx.db
      .update(ctx.schema.availabilitySlot)
      .set({ seatsLeft: 8 })
      .where(ctx.eq(ctx.schema.availabilitySlot.id, "s_near"));
  });

  it("summarises visible reviews only", async () => {
    const { body } = await get<ExperienceDetailDto>("/diriyah-heritage-walk");

    expect(body.reviews.count).toBe(3);
    expect(body.reviews.average).toBe(4.3);
    expect(body.reviews.distribution).toEqual([0, 0, 0, 2, 1]);
    expect(body.reviews.items.map((item) => item.id)).toEqual([
      "r1",
      "r2",
      "r3",
    ]);
    expect(body.reviews.items[0]).toMatchObject({
      rating: 5,
      comment: "Loved it",
      hostReply: "Thank you",
    });
  });

  it("pages reviews", async () => {
    const { body } = await get<ReviewPageDto>(
      "/diriyah-heritage-walk/reviews?pageSize=2&page=2",
    );

    expect(body).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    expect(body.items.map((item) => item.id)).toEqual(["r3"]);
  });

  it("suggests similar public listings, never itself", async () => {
    const { body } = await get<{ items: { slug: string }[] }>(
      "/diriyah-heritage-walk/similar",
    );
    const slugs = body.items.map((item) => item.slug);

    expect(slugs).not.toContain("diriyah-heritage-walk");
    expect(slugs.sort()).toEqual([
      "desert-coffee-evening",
      "edge-of-the-world-hike",
    ]);
  });

  it("rejects a malformed slug", async () => {
    expect((await get("/Not%20A%20Slug")).status).toBe(422);
  });

  it("includes an invited slot beyond the slot cap (#81)", async () => {
    /* 200 earlier sessions push `s_dubai` past the capped list. */
    const start = Date.now() + 2 * HOUR;
    await ctx.db.insert(ctx.schema.availabilitySlot).values(
      Array.from({ length: 200 }, (_, index) => ({
        id: `s_bulk_${index}`,
        experienceId: "e_dubai",
        startsAt: new Date(start + index * 60_000),
        endsAt: new Date(start + index * 60_000 + HOUR),
        capacity: 8,
        seatsLeft: 8,
      })),
    );

    expect(await dubaiSlotIds("")).not.toContain("s_dubai");
    const invited = await dubaiSlotIds("?slot=s_dubai");
    expect(invited).toHaveLength(201);
    expect(invited.at(-1)).toBe("s_dubai");
    /* Never another listing's, past, full, cancelled or out-of-window session (#131). */
    const late = Date.now() + 4 * 24 * HOUR;
    await ctx.db
      .insert(ctx.schema.availabilitySlot)
      .values([
        dubaiSlot("s_dubai_past", Date.now() - 2 * HOUR, 8),
        dubaiSlot("s_dubai_full", late, 0, "FULL"),
        dubaiSlot("s_dubai_no_seats", late + 2 * HOUR, 0),
        dubaiSlot("s_dubai_cancelled", late + 4 * HOUR, 8, "CANCELLED"),
      ]);
    for (const other of [
      "s_near",
      "s_cancelled",
      "s_too_far",
      "s_dubai_past",
      "s_dubai_full",
      "s_dubai_no_seats",
      "s_dubai_cancelled",
      "nope",
    ]) {
      expect(await dubaiSlotIds(`?slot=${other}`)).toHaveLength(200);
    }

    const { getExperienceBySlug } =
      await import("../modules/experiences/detail");
    const detail = await getExperienceBySlug(
      "dubai-creek-abra-tour",
      "en",
      "s_dubai",
    );
    expect(detail?.slots.at(-1)?.id).toBe("s_dubai");
  });
});
