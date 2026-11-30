import { CITY_NAMES } from "@workspace/api/lib/experiences";

import type { SearchFilters } from "./search-params";
import type { AnalyticsEvents } from "~/lib/analytics/events";

/**
 * The `search` analytics event: never the query text, and a city only when it
 * is one of ours (the URL accepts any string, which could be an email or a name).
 */
export const getSearchEventProps = (
  filters: Pick<SearchFilters, "q" | "date" | "city" | "category">,
  results: number,
): AnalyticsEvents["search"] => ({
  hasQuery: Boolean(filters.q),
  hasDate: Boolean(filters.date),
  ...(filters.city && Object.hasOwn(CITY_NAMES, filters.city)
    ? { city: filters.city }
    : {}),
  ...(filters.category ? { category: filters.category } : {}),
  results,
});
