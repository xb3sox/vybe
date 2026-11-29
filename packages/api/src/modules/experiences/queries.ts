import {
  and,
  arrayContains,
  asc,
  count,
  desc,
  eq,
  gte,
  lte,
  sql,
} from "@workspace/db";
import { availabilitySlot, experience } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { ExperienceStatus, SlotStatus } from "@workspace/shared/constants";

import { getCityLabel } from "./cities";
import { ExperienceSort } from "./schema";
import { buildSearchClause } from "./search";

import type {
  ExperienceCardDto,
  ExperienceListDto,
  FacetsDto,
  ListExperiencesInput,
} from "./schema";
import type { SQL } from "@workspace/db";

/** The only rows the public API may ever return. */
export const isPublic = and(
  eq(experience.status, ExperienceStatus.APPROVED),
  eq(experience.suspendedByAdmin, false),
);

/** Picks the requested language and falls back to the other when it is empty. */
export const pick = (locale: string, ar: string | null, en: string | null) =>
  (locale === "ar" ? ar?.trim() || en?.trim() : en?.trim() || ar?.trim()) ?? "";

export const pickList = (locale: string, ar: string[], en: string[]) => {
  const [first, second] = locale === "ar" ? [ar, en] : [en, ar];

  return first.length > 0 ? first : second;
};

const isoUtc = (value: SQL) =>
  sql<
    string | null
  >`to_char(${value} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

/** A slot that can still be booked for `guests` people. */
export const bookableSlot = (guests = 1) =>
  and(
    eq(availabilitySlot.experienceId, experience.id),
    eq(availabilitySlot.status, SlotStatus.OPEN),
    sql`${availabilitySlot.startsAt} > now()`,
    gte(availabilitySlot.seatsLeft, guests),
  );

const nextSlotAt = isoUtc(
  sql`(select min(${availabilitySlot.startsAt}) from ${availabilitySlot} where ${bookableSlot()})`,
);

export const cardColumns = {
  id: experience.id,
  slug: experience.slug,
  titleAr: experience.titleAr,
  titleEn: experience.titleEn,
  taglineAr: experience.taglineAr,
  taglineEn: experience.taglineEn,
  category: experience.category,
  audience: experience.audience,
  city: experience.city,
  country: experience.country,
  timezone: experience.timezone,
  priceHalalas: experience.priceHalalas,
  currency: experience.currency,
  durationMinutes: experience.durationMinutes,
  maxGuests: experience.maxGuests,
  ratingAverage: experience.ratingAverage,
  reviewCount: experience.reviewCount,
  images: experience.images,
  nextSlotAt,
};

export const selectCards = () => db.select(cardColumns).from(experience);

type CardRow = Awaited<ReturnType<typeof selectCards>>[number];

export const toCard = (row: CardRow, locale: string): ExperienceCardDto => ({
  id: row.id,
  slug: row.slug,
  title: pick(locale, row.titleAr, row.titleEn),
  tagline: pick(locale, row.taglineAr, row.taglineEn),
  category: row.category,
  audience: row.audience,
  city: row.city,
  cityLabel: getCityLabel(row.city, locale),
  country: row.country,
  priceHalalas: row.priceHalalas,
  currency: row.currency,
  durationMinutes: row.durationMinutes,
  maxGuests: row.maxGuests,
  ratingAverage: Math.round(row.ratingAverage * 10) / 10,
  reviewCount: row.reviewCount,
  image: row.images[0] ?? null,
  nextSlotAt: row.nextSlotAt,
  timezone: row.timezone,
});

const recommended = [
  desc(experience.featured),
  desc(experience.popularity),
  desc(experience.ratingAverage),
];

/** Every order ends on the unique id, so pages never reshuffle equal rows. */
const orderFor = (sort: ExperienceSort, rank?: SQL<number>): SQL[] => {
  const byId = desc(experience.id);

  switch (sort) {
    case ExperienceSort.PRICE_ASC:
      return [asc(experience.priceHalalas), byId];
    case ExperienceSort.PRICE_DESC:
      return [desc(experience.priceHalalas), byId];
    case ExperienceSort.RATING:
      return [
        /* A 5.0 from one review must not outrank a 4.8 from fifty. */
        desc(sql`${experience.reviewCount} >= 3`),
        desc(experience.ratingAverage),
        desc(experience.reviewCount),
        byId,
      ];
    case ExperienceSort.NEWEST:
      return [
        sql`${experience.publishedAt} desc nulls last`,
        desc(experience.createdAt),
        byId,
      ];
    case ExperienceSort.RELEVANCE:
      return rank ? [desc(rank), ...recommended, byId] : [...recommended, byId];
    default:
      return [...recommended, byId];
  }
};

/** Slot on a calendar day (or day range) of the listing's own time zone. */
const hasSlotBetween = (from: string, to: string, guests: number) =>
  sql`exists (select 1 from ${availabilitySlot} where ${bookableSlot(guests)} and (${availabilitySlot.startsAt} AT TIME ZONE ${experience.timezone})::date between ${from}::date and ${to}::date)`;

export const listExperiences = async (
  input: ListExperiencesInput,
  locale: string,
): Promise<ExperienceListDto> => {
  const search = input.q ? buildSearchClause(input.q) : null;
  const guests = input.guests ?? 1;

  const where = and(
    isPublic,
    search?.where,
    input.city ? eq(experience.city, input.city) : undefined,
    input.category ? eq(experience.category, input.category) : undefined,
    input.audience?.length
      ? arrayContains(experience.audience, input.audience)
      : undefined,
    input.hostId ? eq(experience.hostId, input.hostId) : undefined,
    input.featured ? eq(experience.featured, true) : undefined,
    input.guests
      ? and(
          gte(experience.maxGuests, input.guests),
          lte(experience.minGuests, input.guests),
        )
      : undefined,
    input.minPriceHalalas === undefined
      ? undefined
      : gte(experience.priceHalalas, input.minPriceHalalas),
    input.maxPriceHalalas === undefined
      ? undefined
      : lte(experience.priceHalalas, input.maxPriceHalalas),
    input.date
      ? hasSlotBetween(input.date, input.dateTo ?? input.date, guests)
      : undefined,
  );

  const sort =
    input.sort ??
    (search ? ExperienceSort.RELEVANCE : ExperienceSort.RECOMMENDED);

  const [rows, totals] = await Promise.all([
    selectCards()
      .where(where)
      .orderBy(...orderFor(sort, search?.rank))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize),
    db.select({ total: count() }).from(experience).where(where),
  ]);

  const total = totals[0]?.total ?? 0;

  return {
    items: rows.map((row) => toCard(row, locale)),
    page: input.page,
    pageSize: input.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / input.pageSize)),
  };
};

/** Counts behind the category, city and audience rails. Public listings only. */
export const getFacets = async (locale: string): Promise<FacetsDto> => {
  const [categories, cities, audiences, totals] = await Promise.all([
    db
      .select({ category: experience.category, count: count() })
      .from(experience)
      .where(isPublic)
      .groupBy(experience.category)
      .orderBy(desc(count()), asc(experience.category)),
    db
      .select({
        city: experience.city,
        country: sql<string>`min(${experience.country})`,
        count: count(),
      })
      .from(experience)
      .where(isPublic)
      .groupBy(experience.city)
      .orderBy(desc(count()), asc(experience.city)),
    db.execute<{ audience: string; count: number }>(
      sql`select tag as audience, count(*)::int as count from ${experience}, unnest(${experience.audience}) as tag where ${isPublic} group by tag order by count desc, tag asc`,
    ),
    db
      .select({
        total: count(),
        min: sql<number | null>`min(${experience.priceHalalas})`,
        max: sql<number | null>`max(${experience.priceHalalas})`,
      })
      .from(experience)
      .where(isPublic),
  ]);

  const summary = totals[0];

  return {
    categories,
    cities: cities.map((row) => ({
      ...row,
      label: getCityLabel(row.city, locale),
    })),
    audiences: audiences.map((row) => ({
      audience: row.audience,
      count: row.count,
    })),
    price:
      summary?.min === null ||
      summary?.min === undefined ||
      summary.max === null
        ? null
        : { minHalalas: summary.min, maxHalalas: summary.max },
    total: summary?.total ?? 0,
  };
};

/** Slugs for the sitemap. */
export const listPublicSlugs = async () =>
  db
    .select({ slug: experience.slug, updatedAt: experience.updatedAt })
    .from(experience)
    .where(isPublic)
    .orderBy(asc(experience.slug));
