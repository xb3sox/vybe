import { headers } from "next/headers";
import { cache } from "react";

import { DEFAULT_PAGE_SIZE } from "@workspace/api/lib/experiences";
import {
  getExperienceBySlug,
  getFacets,
  getSimilarExperiences,
  listExperiences,
} from "@workspace/api/lib/experiences-server";
import { consumeRateLimit } from "@workspace/api/lib/rate-limit";
import { getClientIp } from "@workspace/auth/client-ip";

import type { ListExperiencesInput } from "@workspace/api/lib/experiences";

/*
 * Server-side data for the Discover pages. These call the same functions that
 * back `/api/experiences`, in-process: no HTTP hop, no client fetching.
 * `cache` shares one result between `generateMetadata` and the page.
 */

export const getExperience = cache(
  (slug: string, locale: string, invitedSlotId?: string) =>
    getExperienceBySlug(slug, locale, invitedSlotId),
);

export const getSimilar = cache((slug: string, locale: string) =>
  getSimilarExperiences(slug, locale),
);

export const getSearchFacets = cache((locale: string) => getFacets(locale));

/**
 * Server-rendered search skips the API, so it gets its own per-IP bucket
 * (same Postgres limiter, same trusted-IP rule). Over the limit the page
 * errors (the locale error boundary) instead of running the query.
 */
export const SEARCH_RATE_LIMIT = {
  name: "search:ip",
  limit: 120,
  windowMs: 60_000,
} as const;

export const searchExperiences = async (
  input: Partial<ListExperiencesInput>,
  locale: string,
) => {
  /* No trusted IP: one shared bucket with 10× the limit (same rule as the API). */
  const ip = getClientIp(await headers());
  const rule = ip
    ? SEARCH_RATE_LIMIT
    : {
        ...SEARCH_RATE_LIMIT,
        name: "search:ip:shared",
        limit: SEARCH_RATE_LIMIT.limit * 10,
      };
  if (!(await consumeRateLimit(rule, ip ?? "ip:unknown")).allowed) {
    throw new Error("Too many searches");
  }

  return listExperiences(
    { page: 1, pageSize: DEFAULT_PAGE_SIZE, ...input },
    locale,
  );
};
