import * as z from "zod";

import {
  AudienceTag,
  enumValues,
  ExperienceCategory,
} from "@workspace/shared/constants";

import type { CancellationPolicy } from "@workspace/shared/constants";

/*
 * Public contract of the experiences API. Client-safe: no database imports.
 * Money is integer halalas on the wire, dates are ISO strings.
 */

export const ExperienceSort = {
  RECOMMENDED: "recommended",
  RELEVANCE: "relevance",
  PRICE_ASC: "price_asc",
  PRICE_DESC: "price_desc",
  RATING: "rating",
  NEWEST: "newest",
} as const;
export type ExperienceSort =
  (typeof ExperienceSort)[keyof typeof ExperienceSort];

export const DEFAULT_PAGE_SIZE = 12;
export const MAX_PAGE_SIZE = 48;
export const MAX_SEARCH_GUESTS = 16;
export const REVIEWS_PAGE_SIZE = 6;
/** Slots can be booked (and are searched and listed) this many days ahead. */
export const SLOT_WINDOW_DAYS = 90;
/** Longest day range one search may ask for. */
export const MAX_DATE_RANGE_DAYS = 31;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Rejects shapes like 2026-02-30 that `Date` would silently roll over. */
export const isCalendarDay = (value: string) => {
  /* JavaScript accepts year 0000; PostgreSQL dates do not. */
  if (!ISO_DAY.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00.000Z`);

  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};

const day = z.string().refine(isCalendarDay, { message: "Invalid date" });

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from one calendar day to another (both already validated). */
export const daysBetween = (from: string, to: string) =>
  Math.round(
    (new Date(`${to}T00:00:00.000Z`).getTime() -
      new Date(`${from}T00:00:00.000Z`).getTime()) /
      DAY_MS,
  );

const csv = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .string()
    .transform((value) =>
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.enum(values)).max(values.length));

const localeParam = z.enum(["ar", "en"]).optional();

export const listExperiencesQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    city: z.string().trim().min(1).max(80).optional(),
    category: z.enum(enumValues(ExperienceCategory)).optional(),
    /** Comma-separated `AudienceTag` values; a listing must carry all of them. */
    audience: csv(enumValues(AudienceTag)).optional(),
    /** Calendar day in the listing's own time zone. */
    date: day.optional(),
    /** Inclusive end of a day range that starts at `date`. */
    dateTo: day.optional(),
    guests: z.coerce.number().int().min(1).max(MAX_SEARCH_GUESTS).optional(),
    minPriceHalalas: z.coerce.number().int().min(0).optional(),
    maxPriceHalalas: z.coerce.number().int().min(0).optional(),
    hostId: z.string().trim().min(1).max(64).optional(),
    featured: z.enum(["1"]).optional(),
    sort: z.enum(enumValues(ExperienceSort)).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(MAX_PAGE_SIZE)
      .default(DEFAULT_PAGE_SIZE),
    locale: localeParam,
  })
  .refine((v) => !v.dateTo || (!!v.date && v.dateTo >= v.date), {
    message: "Invalid date range",
    path: ["dateTo"],
  })
  .refine(
    (v) =>
      !v.date ||
      !v.dateTo ||
      daysBetween(v.date, v.dateTo) <= MAX_DATE_RANGE_DAYS,
    { message: "Date range too long", path: ["dateTo"] },
  )
  .refine(
    (v) =>
      v.minPriceHalalas === undefined ||
      v.maxPriceHalalas === undefined ||
      v.maxPriceHalalas >= v.minPriceHalalas,
    { message: "Invalid price range", path: ["maxPriceHalalas"] },
  );

export type ListExperiencesQuery = z.input<typeof listExperiencesQuerySchema>;
export type ListExperiencesInput = z.output<typeof listExperiencesQuerySchema>;

export const localeQuerySchema = z.object({ locale: localeParam });

export const slugParamSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(160)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});

/** `?slot=` on the slots route: an invited session (#81) to include past the cap. */
export const slotsQuerySchema = z.object({
  slot: z
    .string()
    .max(64)
    .regex(/^[\w-]+$/)
    .optional(),
});

export const reviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(24).default(REVIEWS_PAGE_SIZE),
});

/* ---------- Response shapes (PII-free by construction) ---------- */

export interface ExperienceCardDto {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  category: ExperienceCategory;
  audience: string[];
  /** Stable city key as stored ("Riyadh"). Use it for filters. */
  city: string;
  /** City name in the requested language. */
  cityLabel: string;
  country: string;
  priceHalalas: number;
  currency: string;
  durationMinutes: number;
  maxGuests: number;
  ratingAverage: number;
  reviewCount: number;
  /** First-party upload key of the cover photo, or null (designed placeholder). */
  image: string | null;
  /** Start of the next bookable slot, if any. */
  nextSlotAt: string | null;
  timezone: string;
  /** Only the public trust mark (#121). The detail widens this to the full host. */
  host: { isVerified: boolean };
}

export interface ExperienceListDto {
  items: ExperienceCardDto[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface FacetsDto {
  categories: { category: ExperienceCategory; count: number }[];
  cities: { city: string; label: string; country: string; count: number }[];
  audiences: { audience: string; count: number }[];
  price: { minHalalas: number; maxHalalas: number } | null;
  total: number;
}

export interface SlotDto {
  id: string;
  startsAt: string;
  endsAt: string;
  seatsLeft: number;
  /** The host's own price for this session (per person), or null = the listing price. */
  priceHalalas: number | null;
}

export interface PublicHostDto {
  id: string;
  name: string;
  image: string | null;
  bio: string | null;
  city: string | null;
  memberSince: string;
  listingCount: number;
  /** An admin checked this host's ID and called them (#121). No date, no admin. */
  isVerified: boolean;
}

export interface ReviewDto {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  author: { name: string; image: string | null };
  hostReply: string | null;
  hostRepliedAt: string | null;
}

export interface ReviewSummaryDto {
  average: number;
  count: number;
  /** Index 0 = one star … index 4 = five stars. */
  distribution: [number, number, number, number, number];
}

export interface ReviewPageDto {
  items: ReviewDto[];
  page: number;
  pageSize: number;
  total: number;
}

export interface ExperienceDetailDto extends ExperienceCardDto {
  description: string;
  highlights: string[];
  included: string[];
  toBring: string[];
  languages: string[];
  /** Public location is city + district only; the exact spot comes with a booking. */
  district: string | null;
  minGuests: number;
  cancellationPolicy: CancellationPolicy;
  images: string[];
  publishedAt: string | null;
  updatedAt: string;
  host: PublicHostDto;
  slots: SlotDto[];
  reviews: ReviewSummaryDto & { items: ReviewDto[] };
}
