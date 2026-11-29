import { cache } from "react";

import {
  getCommunityBySlug,
  getCommunityFacets,
  listCommunities,
  listMembers,
} from "@workspace/api/lib/communities-server";

import { getFreshSession } from "~/lib/auth/server";

import type { ListCommunitiesInput } from "@workspace/api/lib/communities";

/*
 * Server-side data for the community pages. These call the same functions that
 * back `/api/communities`, in-process: no HTTP hop, no client fetching.
 * `cache` shares one result between `generateMetadata` and the page.
 */

/** The signed-in, active account, or `null`. Only marks "mine" and "member"; the API is the gate. */
export const getViewerId = cache(async () => {
  const session = await getFreshSession();
  const user = session?.user;

  return user && !user.banned && !user.deletedAt ? user.id : null;
});

export const getCommunities = (
  input: Pick<ListCommunitiesInput, "q" | "city" | "sort" | "page">,
  locale: string,
) => listCommunities({ pageSize: 12, ...input }, locale);

export const getFacets = cache((locale: string) => getCommunityFacets(locale));

export const getCommunity = cache(
  async (slug: string, locale: string, cursor?: string) =>
    getCommunityBySlug(slug, locale, await getViewerId(), cursor),
);

export const getMembers = async (slug: string, page: number) => {
  const viewerId = await getViewerId();

  return viewerId ? listMembers(slug, page, viewerId) : null;
};

/** Top communities for the home page rail. */
export const getTopCommunities = (locale: string, pageSize: number) =>
  listCommunities({ page: 1, pageSize }, locale);
