import { cache } from "react";

import { DEFAULT_PAGE_SIZE } from "@workspace/api/lib/experiences";
import {
  getExperienceBySlug,
  getFacets,
  getSimilarExperiences,
  listExperiences,
} from "@workspace/api/lib/experiences-server";

import type { ListExperiencesInput } from "@workspace/api/lib/experiences";

/*
 * Server-side data for the Discover pages. These call the same functions that
 * back `/api/experiences`, in-process: no HTTP hop, no client fetching.
 * `cache` shares one result between `generateMetadata` and the page.
 */

export const getExperience = cache((slug: string, locale: string) =>
  getExperienceBySlug(slug, locale),
);

export const getSimilar = cache((slug: string, locale: string) =>
  getSimilarExperiences(slug, locale),
);

export const getSearchFacets = cache((locale: string) => getFacets(locale));

export const searchExperiences = (
  input: Partial<ListExperiencesInput>,
  locale: string,
) =>
  listExperiences({ page: 1, pageSize: DEFAULT_PAGE_SIZE, ...input }, locale);
