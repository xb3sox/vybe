/**
 * Shared fixture for the Discover API tests: one empty, migrated database per
 * test file, seeded with public listings, hidden listings, slots and reviews.
 */
import { Hono } from "hono";
import { expect } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type { ExperienceListDto } from "../modules/experiences/schema";
import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";

export const TIMEOUT = 120_000;
export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

let db: typeof Db;
let schema: typeof Schema;
let eq: (typeof import("@workspace/db"))["eq"];
let app: Pick<Hono, "request">;

export const HOST_EMAIL = "host-private@test.local";
export const GUEST_EMAIL = "guest-private@test.local";

/** Local calendar day (YYYY-MM-DD) of an instant in an IANA zone. */
export const dayIn = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone }).format(date);

/** `days` from now at a fixed UTC hour, so a slot never straddles "now". */
export const future = (days: number, utcHour = 12) => {
  const date = new Date(Date.now() + days * DAY);
  date.setUTCHours(utcHour, 0, 0, 0);

  return date;
};

const base = {
  hostId: "h_riyadh",
  descriptionAr: "وصف",
  descriptionEn: "Description",
  category: "HERITAGE",
  city: "Riyadh",
  priceHalalas: 20_000,
  durationMinutes: 120,
  maxGuests: 8,
  status: "APPROVED",
  publishedAt: new Date(),
} satisfies Partial<Schema.NewExperience>;

const listings: Schema.NewExperience[] = [
  {
    ...base,
    id: "e_diriyah",
    slug: "diriyah-heritage-walk",
    titleAr: "جولة تراثية في الدرعية",
    titleEn: "Diriyah heritage walk",
    taglineAr: "مهد الدولة السعودية الأولى",
    taglineEn: "The birthplace of the first Saudi state",
    descriptionAr:
      "نتجول في أزقة حي الطريف الطينية ونتعرف على العمارة النجدية.",
    descriptionEn: "Walk the mud-brick lanes of At-Turaif with a local guide.",
    audience: ["EVERYONE", "FAMILIES"],
    priceHalalas: 18_000,
    featured: true,
    popularity: 50,
    ratingAverage: 4.5,
    reviewCount: 4,
    meetingPointAr: "بوابة البجيري",
    meetingPointEn: "Bujairi gate",
    latitude: 24.7337,
    longitude: 46.5727,
    includedEn: ["Licensed guide"],
    includedAr: ["مرشد مرخّص"],
  },
  {
    ...base,
    id: "e_coffee",
    slug: "desert-coffee-evening",
    titleAr: "أمسية القهوة في مقهى الصحراء",
    titleEn: "Desert coffee evening",
    descriptionAr: "قهوة سعودية على الرمال مع الغروب.",
    descriptionEn: "Saudi coffee on the dunes at sunset.",
    category: "DESERT",
    audience: ["WOMEN_ONLY"],
    priceHalalas: 32_000,
    maxGuests: 4,
    popularity: 40,
    ratingAverage: 5,
    reviewCount: 1,
  },
  {
    ...base,
    id: "e_hike",
    slug: "edge-of-the-world-hike",
    titleAr: "رحلة مشي إلى حافة العالم",
    titleEn: "Edge of the World sunset hike",
    descriptionAr: "مسير على جروف طويق.",
    descriptionEn: "A guided ridge walk above the Tuwaiq cliffs.",
    category: "ADVENTURE",
    audience: ["GROUPS"],
    priceHalalas: 45_000,
    maxGuests: 12,
    popularity: 30,
  },
  {
    ...base,
    id: "e_balad",
    hostId: "h_jeddah",
    slug: "al-balad-food-walk",
    titleAr: "جولة المذاقات في البلد",
    /* No English copy yet: the API must fall back to Arabic. */
    titleEn: "",
    descriptionAr: "نتذوق أطباق حجازية في جدة التاريخية.",
    descriptionEn: "",
    category: "FOOD",
    city: "Jeddah",
    audience: ["FAMILIES"],
    /* Needs four guests: a slot with fewer seats left is not bookable. */
    minGuests: 4,
    priceHalalas: 15_000,
    popularity: 20,
  },
  {
    ...base,
    id: "e_dubai",
    hostId: "h_jeddah",
    slug: "dubai-creek-abra-tour",
    titleAr: "جولة العبرة في خور دبي",
    titleEn: "Dubai Creek abra tour",
    category: "SEA",
    city: "Dubai",
    country: "AE",
    timezone: "Asia/Dubai",
    priceHalalas: 9_000,
    popularity: 10,
  },
  ...(
    [
      ["e_draft", "DRAFT"],
      ["e_pending", "PENDING"],
      ["e_rejected", "REJECTED"],
      ["e_paused", "PAUSED"],
      ["e_archived", "ARCHIVED"],
    ] as const
  ).map(([id, status]) => ({
    ...base,
    id,
    slug: `hidden-${status.toLowerCase()}`,
    titleAr: "تجربة مخفية في الدرعية",
    titleEn: "Hidden Diriyah heritage listing",
    status,
  })),
  {
    ...base,
    id: "e_locked",
    slug: "hidden-locked",
    titleAr: "تجربة موقوفة في الدرعية",
    titleEn: "Locked Diriyah heritage listing",
    suspendedByAdmin: true,
  },
];

export const PUBLIC_SLUGS = [
  "al-balad-food-walk",
  "desert-coffee-evening",
  "diriyah-heritage-walk",
  "dubai-creek-abra-tour",
  "edge-of-the-world-hike",
];

export const get = async <T>(path: string, locale = "en") => {
  const response = await app.request(`/api/experiences${path}`, {
    headers: { cookie: `locale=${locale}` },
  });

  return {
    status: response.status,
    headers: response.headers,
    body: (await response.json()) as T,
  };
};

export const search = async (query: string, locale = "en") => {
  const { status, body } = await get<ExperienceListDto>(
    `?${new URLSearchParams({ pageSize: "48", locale, ...parse(query) })}`,
    locale,
  );
  expect(status).toBe(200);

  return body.items.map((item) => item.slug).sort();
};

const parse = (query: string) =>
  Object.fromEntries(new URLSearchParams(query).entries());

export const slotDays = {
  near: future(3),
  far: future(10),
  beyond: future(120),
};

/** Creates `<db>_test_<suffix>`, seeds it and wires the router under test. */
export const setupDiscover = async (suffix: string) => {
  const { url } = await createTestDatabase(suffix);

  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret",
    BETTER_AUTH_URL: "http://localhost:3200",
  });

  ({ eq } = await import("@workspace/db"));
  schema = await import("@workspace/db/schema");
  ({ db } = await import("@workspace/db/server"));

  await db.insert(schema.user).values([
    {
      id: "h_riyadh",
      name: "Noura Al-Harbi",
      email: HOST_EMAIL,
      role: "HOST",
      bio: "Riyadh guide",
      city: "Riyadh",
    },
    { id: "h_jeddah", name: "Omar", email: "omar@test.local", role: "HOST" },
    { id: "g_one", name: "Sara Al-Qahtani", email: GUEST_EMAIL },
    { id: "g_two", name: "Khalid", email: "khalid@test.local" },
  ]);
  await db.insert(schema.experience).values(listings);

  const slot = (
    id: string,
    experienceId: string,
    startsAt: Date,
    overrides: Partial<Schema.NewAvailabilitySlot> = {},
  ) => ({
    id,
    experienceId,
    startsAt,
    endsAt: new Date(startsAt.getTime() + 2 * HOUR),
    capacity: 8,
    seatsLeft: 8,
    ...overrides,
  });

  await db.insert(schema.availabilitySlot).values([
    slot("s_past", "e_diriyah", new Date(Date.now() - 5 * DAY)),
    slot("s_near", "e_diriyah", slotDays.near),
    slot("s_far", "e_diriyah", slotDays.far, { seatsLeft: 2 }),
    slot("s_full", "e_coffee", slotDays.near, {
      capacity: 4,
      seatsLeft: 0,
      status: "FULL",
    }),
    slot("s_cancelled", "e_hike", slotDays.near, { status: "CANCELLED" }),
    /* 21:30 UTC is already the next calendar day in Dubai (UTC+4). */
    slot("s_dubai", "e_dubai", new Date(future(5, 21).getTime() + HOUR / 2)),
    slot("s_draft", "e_draft", slotDays.near),
    /* One seat left, but the listing needs four guests. */
    slot("s_too_few", "e_balad", slotDays.far, { seatsLeft: 1 }),
    /* Open, but beyond the 90-day booking window. */
    slot("s_too_far", "e_hike", slotDays.beyond),
  ]);

  const pastStart = new Date(Date.now() - 5 * DAY);
  const reviews = [
    { id: "r1", guestId: "g_one", rating: 5, comment: "Loved it" },
    { id: "r2", guestId: "g_two", rating: 4, comment: "Very good" },
    { id: "r3", guestId: "g_one", rating: 4, comment: "Good", hidden: false },
    { id: "r4", guestId: "g_two", rating: 1, comment: "Spam", hidden: true },
  ];

  await db.insert(schema.booking).values(
    reviews.map((item, index) => ({
      id: `b_${item.id}`,
      code: `VYB-TEST-${index}`,
      guestId: item.guestId,
      hostId: "h_riyadh",
      experienceId: "e_diriyah",
      slotId: "s_past",
      guests: 1,
      unitPriceHalalas: 18_000,
      subtotalHalalas: 18_000,
      serviceFeeHalalas: 2_160,
      totalHalalas: 20_160,
      titleAr: "جولة",
      titleEn: "Walk",
      startsAt: pastStart,
      endsAt: new Date(pastStart.getTime() + 2 * HOUR),
      timezone: "Asia/Riyadh",
      cancellationPolicy: "FLEXIBLE" as const,
      status: "COMPLETED" as const,
    })),
  );
  await db.insert(schema.review).values(
    reviews.map((item, index) => ({
      id: item.id,
      bookingId: `b_${item.id}`,
      experienceId: "e_diriyah",
      authorId: item.guestId,
      rating: item.rating,
      comment: item.comment,
      hidden: item.hidden ?? false,
      hostReply: index === 0 ? "Thank you" : null,
      createdAt: new Date(Date.now() - index * HOUR),
    })),
  );

  const { experiencesRouter } = await import("../modules/experiences/router");
  const { onError } = await import("../utils/on-error");
  const { localize } = await import("../middleware");

  /* Same wiring as `appRouter` for the router under test. */
  app = new Hono<{ Variables: { locale: string } }>()
    .basePath("/api")
    .use(localize)
    .route("/experiences", experiencesRouter)
    .onError(onError);

  return { db, schema, eq };
};

export const teardownDiscover = async () => {
  await db?.$client.end();
};
