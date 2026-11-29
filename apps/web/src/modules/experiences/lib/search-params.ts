import * as z from "zod";

import {
  daysBetween,
  ExperienceSort,
  isCalendarDay,
  MAX_DATE_RANGE_DAYS,
  MAX_SEARCH_GUESTS,
} from "@workspace/api/lib/experiences";
import {
  AudienceTag,
  enumValues,
  ExperienceCategory,
  HALALAS_PER_UNIT,
} from "@workspace/shared/constants";

import type { ListExperiencesInput } from "@workspace/api/lib/experiences";

/*
 * The search page keeps every filter in the URL, so a search can be shared,
 * bookmarked and walked back through. Prices are whole SAR in the URL and
 * halalas on the API.
 */

export const SEARCH_PAGE_SIZE = 12;

export interface SearchFilters {
  q?: string;
  city?: string;
  category?: ExperienceCategory;
  audience: AudienceTag[];
  /** YYYY-MM-DD */
  date?: string;
  /** YYYY-MM-DD, inclusive end of a range that starts at `date`. */
  to?: string;
  guests?: number;
  /** Whole SAR. */
  min?: number;
  /** Whole SAR. */
  max?: number;
  sort?: ExperienceSort;
  page: number;
}

export type RawSearchParams = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value)?.trim() || undefined;

const positiveInt = (max: number) =>
  z.coerce.number().int().min(1).max(max).optional().catch(undefined);

const price = z.coerce
  .number()
  .int()
  .min(0)
  .max(1_000_000)
  .optional()
  .catch(undefined);

const AUDIENCES = new Set<string>(enumValues(AudienceTag));

/** A usable end date: valid, not before the start, and within the range cap. */
const isRange = (from: string | undefined, to: string | undefined) =>
  !!from &&
  !!to &&
  isCalendarDay(to) &&
  to >= from &&
  daysBetween(from, to) <= MAX_DATE_RANGE_DAYS;

/** Reads filters from the URL. Anything invalid is dropped, never thrown. */
export const parseSearchParams = (raw: RawSearchParams): SearchFilters => {
  const date = first(raw.date);
  const to = first(raw.to);
  const validDate = date && isCalendarDay(date) ? date : undefined;
  const min = price.parse(first(raw.min));
  const max = price.parse(first(raw.max));
  const audienceValues = [raw.audience ?? []]
    .flat()
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter((value): value is AudienceTag => AUDIENCES.has(value));

  return {
    q: first(raw.q)?.slice(0, 120),
    city: first(raw.city)?.slice(0, 80),
    category: z
      .enum(enumValues(ExperienceCategory))
      .optional()
      .catch(undefined)
      .parse(first(raw.category)),
    audience: [...new Set(audienceValues)],
    date: validDate,
    to: isRange(validDate, to) ? to : undefined,
    guests: positiveInt(MAX_SEARCH_GUESTS).parse(first(raw.guests)),
    min,
    max: max !== undefined && min !== undefined && max < min ? undefined : max,
    sort: z
      .enum(enumValues(ExperienceSort))
      .optional()
      .catch(undefined)
      .parse(first(raw.sort)),
    page: positiveInt(1000).parse(first(raw.page)) ?? 1,
  };
};

export const toApiInput = (
  filters: SearchFilters,
): Partial<ListExperiencesInput> => ({
  q: filters.q,
  city: filters.city,
  category: filters.category,
  audience: filters.audience.length > 0 ? filters.audience : undefined,
  date: filters.date,
  dateTo: filters.to,
  guests: filters.guests,
  minPriceHalalas:
    filters.min === undefined ? undefined : filters.min * HALALAS_PER_UNIT,
  maxPriceHalalas:
    filters.max === undefined ? undefined : filters.max * HALALAS_PER_UNIT,
  sort: filters.sort,
  page: filters.page,
  pageSize: SEARCH_PAGE_SIZE,
});

/** A clean query string: empty values and defaults are left out. */
export const toQueryString = (filters: Partial<SearchFilters>) => {
  const params = new URLSearchParams();
  const set = (key: string, value: string | number | undefined) => {
    if (value !== undefined && value !== "") params.set(key, String(value));
  };

  set("q", filters.q?.trim());
  set("city", filters.city);
  set("category", filters.category);
  set("audience", filters.audience?.join(","));
  set("date", filters.date);
  set("to", filters.date ? filters.to : undefined);
  set("guests", filters.guests);
  set("min", filters.min);
  set("max", filters.max);
  set("sort", filters.sort);
  set("page", filters.page && filters.page > 1 ? filters.page : undefined);

  const query = params.toString();

  return query ? `?${query}` : "";
};

/** How many filters narrow the result (sort and page do not). */
export const countActiveFilters = (filters: SearchFilters) =>
  [
    filters.q,
    filters.city,
    filters.category,
    filters.date,
    filters.guests,
    filters.min,
    filters.max,
  ].filter((value) => value !== undefined).length + filters.audience.length;
