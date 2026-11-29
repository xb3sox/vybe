import { CommunitySort } from "@workspace/api/lib/communities";

export type RawSearchParams = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value)?.trim() || undefined;

export interface BrowseFilters {
  q?: string;
  city?: string;
  sort?: CommunitySort;
  page: number;
}

/** What the browse page reads from its URL. Anything unknown is ignored. */
export const parseBrowseParams = (raw: RawSearchParams): BrowseFilters => {
  const sort = first(raw.sort);
  const page = Number(first(raw.page));

  return {
    q: first(raw.q)?.slice(0, 80),
    city: first(raw.city)?.slice(0, 40),
    sort:
      sort === CommunitySort.ACTIVITY || sort === CommunitySort.MEMBERS
        ? sort
        : undefined,
    page: Number.isInteger(page) && page > 0 && page <= 500 ? page : 1,
  };
};

export const toBrowseQuery = (filters: Partial<BrowseFilters>) => {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.city) params.set("city", filters.city);
  if (filters.sort) params.set("sort", filters.sort);
  if (filters.page && filters.page > 1)
    params.set("page", String(filters.page));
  const query = params.toString();

  return query ? `?${query}` : "";
};

export const CommunityTab = {
  POSTS: "posts",
  EXPERIENCES: "experiences",
  ABOUT: "about",
} as const;
export type CommunityTab = (typeof CommunityTab)[keyof typeof CommunityTab];

export const parseTab = (
  value: string | string[] | undefined,
): CommunityTab => {
  const tab = first(value);

  return tab === CommunityTab.EXPERIENCES || tab === CommunityTab.ABOUT
    ? tab
    : CommunityTab.POSTS;
};

/** The same shape the API checks, so a mangled cursor falls back to the first page. */
export const parseCursor = (value: string | string[] | undefined) => {
  const cursor = first(value);

  return cursor && /^[0-9TZ:.-]+~[A-Za-z0-9_-]+$/.test(cursor)
    ? cursor
    : undefined;
};

export const parsePage = (value: string | string[] | undefined) => {
  const page = Number(first(value));

  return Number.isInteger(page) && page > 0 && page <= 500 ? page : 1;
};
