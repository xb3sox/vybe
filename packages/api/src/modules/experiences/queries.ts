import {
  and,
  arrayContains,
  asc,
  count,
  desc,
  eq,
  gte,
  lte,
  or,
  sql,
} from "@workspace/db";
import { availabilitySlot, experience, slotPrice } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import {
  ExperienceStatus,
  HttpStatusCode,
  SlotStatus,
} from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { getCityLabel } from "./cities";
import { ExperienceSort, SLOT_WINDOW_DAYS } from "./schema";
import { buildSearchClause } from "./search";
import { isVerifiedHost } from "./verified-host";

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

/** Slots start in the future and inside the booking window. */
export const inBookingWindow = and(
  sql`${availabilitySlot.startsAt} > now()`,
  sql`${availabilitySlot.startsAt} < now() + make_interval(days => ${SLOT_WINDOW_DAYS})`,
);

/**
 * A slot of the current listing that can really be booked for `guests` people:
 * open, inside the booking window, and with seats for the party AND for the
 * listing's own minimum. Search, the card's "next date" and the picker all
 * follow this one rule (the picker applies the same seat rule in the browser).
 */
export const bookableSlot = (guests = 1) =>
  and(
    eq(availabilitySlot.experienceId, experience.id),
    eq(availabilitySlot.status, SlotStatus.OPEN),
    inBookingWindow,
    sql`${availabilitySlot.seatsLeft} >= greatest(${guests}, ${experience.minGuests})`,
  );

/** Per-person price of the slot in scope: its own price (`slot_price`), else the listing's. */
const sessionPriceSql = sql`coalesce((select ${slotPrice.priceHalalas} from ${slotPrice} where ${slotPrice.slotId} = ${availabilitySlot.id}), ${experience.priceHalalas})`;

/**
 * The "from" price on cards and for price sorting: the cheapest bookable
 * session (each at its own price), or the listing price when none is open.
 * A correlated subquery on the (experience_id, starts_at) index and the
 * slot_price primary key. TODO(scale): store it on the listing if search
 * volume needs it precomputed.
 */
export const fromPriceSql =
  sql<number>`coalesce((select min(${sessionPriceSql}) from ${availabilitySlot} where ${bookableSlot()}), ${experience.priceHalalas})`.mapWith(
    Number,
  );

/** The dearest bookable session (or the listing price): the price facet's upper end. */
const toPriceSql = sql<number>`coalesce((select max(${sessionPriceSql}) from ${availabilitySlot} where ${bookableSlot()}), ${experience.priceHalalas})`;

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
  /** "From" price: the cheapest bookable session (sessions can have their own price). */
  priceHalalas: fromPriceSql,
  currency: experience.currency,
  durationMinutes: experience.durationMinutes,
  maxGuests: experience.maxGuests,
  ratingAverage: experience.ratingAverage,
  reviewCount: experience.reviewCount,
  images: experience.images,
  nextSlotAt,
  hostIsVerified: isVerifiedHost(experience.hostId),
};

/** The database, or a transaction on it. */
type Executor = Pick<typeof db, "select">;

export const selectCards = (executor: Executor = db) =>
  executor.select(cardColumns).from(experience);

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
  host: { isVerified: row.hostIsVerified },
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
      return [asc(fromPriceSql), byId];
    case ExperienceSort.PRICE_DESC:
      return [desc(fromPriceSql), byId];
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

interface SessionFilter {
  guests: number;
  /** Calendar day range in the listing's own time zone. */
  from?: string;
  to?: string;
  minPriceHalalas?: number;
  maxPriceHalalas?: number;
}

/** ONE bookable session matches the party size, the dates AND the price bounds (at its own price). */
const hasMatchingSession = (filter: SessionFilter) => {
  const conditions: SQL[] = [sql`${bookableSlot(filter.guests)}`];
  if (filter.from && filter.to) {
    conditions.push(
      sql`(${availabilitySlot.startsAt} AT TIME ZONE ${experience.timezone})::date between ${filter.from}::date and ${filter.to}::date`,
    );
  }
  if (filter.minPriceHalalas !== undefined) {
    conditions.push(sql`${sessionPriceSql} >= ${filter.minPriceHalalas}`);
  }
  if (filter.maxPriceHalalas !== undefined) {
    conditions.push(sql`${sessionPriceSql} <= ${filter.maxPriceHalalas}`);
  }
  return sql`exists (select 1 from ${availabilitySlot} where ${sql.join(conditions, sql` and `)})`;
};

/**
 * Date and price filters. With a date: a session on those days, for the
 * party, inside the price bounds. Price only: such a session on any day — or,
 * for a listing with no open session at all, its listing price (it still
 * shows, as before).
 */
const sessionFilter = (input: ListExperiencesInput, guests: number) => {
  const hasPrice =
    input.minPriceHalalas !== undefined || input.maxPriceHalalas !== undefined;
  if (!input.date && !hasPrice) return undefined;

  const matching = hasMatchingSession({
    guests,
    from: input.date,
    to: input.date ? (input.dateTo ?? input.date) : undefined,
    minPriceHalalas: input.minPriceHalalas,
    maxPriceHalalas: input.maxPriceHalalas,
  });
  if (input.date) return matching;

  return or(
    matching,
    and(
      sql`not exists (select 1 from ${availabilitySlot} where ${bookableSlot(guests)})`,
      input.minPriceHalalas === undefined
        ? undefined
        : gte(experience.priceHalalas, input.minPriceHalalas),
      input.maxPriceHalalas === undefined
        ? undefined
        : lte(experience.priceHalalas, input.maxPriceHalalas),
    ),
  );
};

/** A search may not hold a connection longer than this. */
const SEARCH_TIMEOUT_MS = 4000;
const QUERY_CANCELED = "57014";

const isTimeout = (error: unknown) => {
  const source = (error as { cause?: unknown }).cause ?? error;

  return (source as { code?: string }).code === QUERY_CANCELED;
};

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
    sessionFilter(input, guests),
  );

  const sort =
    input.sort ??
    (search ? ExperienceSort.RELEVANCE : ExperienceSort.RECOMMENDED);

  /*
   * Bounded work: both statements run under a statement timeout, so a broad
   * anonymous search cannot keep the database busy. The API route and the
   * server-rendered pages both come through here.
   */
  const { rows, total } = await db
    .transaction(async (tx) => {
      await tx.execute(
        sql.raw(`set local statement_timeout = ${SEARCH_TIMEOUT_MS}`),
      );

      const rows = await selectCards(tx)
        .where(where)
        .orderBy(...orderFor(sort, search?.rank))
        .limit(input.pageSize)
        .offset((input.page - 1) * input.pageSize);
      const totals = await tx
        .select({ total: count() })
        .from(experience)
        .where(where);

      return { rows, total: totals[0]?.total ?? 0 };
    })
    .catch((error: unknown) => {
      if (!isTimeout(error)) throw error;

      throw new HttpException(HttpStatusCode.SERVICE_UNAVAILABLE, {
        code: "error.general",
      });
    });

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
        /* Session prices count: the range a price filter can actually match. */
        min: sql<number | null>`min(${fromPriceSql})`.mapWith(Number),
        max: sql<number | null>`max(${toPriceSql})`.mapWith(Number),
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

/**
 * A sitemap file holds 50,000 URLs and every listing takes two (ar + en).
 * TODO(sitemap index): past this many listings, split into a sitemap index.
 */
const MAX_SITEMAP_SLUGS = 20_000;

/** Slugs for the sitemap, newest changes first so the cap drops the stalest. */
export const listPublicSlugs = async () =>
  db
    .select({ slug: experience.slug, updatedAt: experience.updatedAt })
    .from(experience)
    .where(isPublic)
    .orderBy(desc(experience.updatedAt), asc(experience.slug))
    .limit(MAX_SITEMAP_SLUGS);
