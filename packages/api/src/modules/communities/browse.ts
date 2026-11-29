import {
  and,
  arrayContains,
  arrayOverlaps,
  count,
  desc,
  eq,
  ilike,
  inArray,
  or,
  sql,
} from "@workspace/db";
import {
  community,
  communityMembership,
  experience,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";

import { getCityLabel } from "../experiences/cities";
import { isPublic, pick, selectCards, toCard } from "../experiences/queries";
import { getFeed, getPinnedPosts } from "./feed";
import { CommunitySort } from "./schema";
import { isoMicros, memberCountOf } from "./sql";

import type {
  CommunityCardDto,
  CommunityDetailDto,
  CommunityFacetsDto,
  CommunityListDto,
  ListCommunitiesInput,
} from "./schema";
import type { SQL } from "@workspace/db";

const postCount = sql<number>`(SELECT count(*)::int FROM community_post p INNER JOIN "user" u ON u.id = p.author_id WHERE p.community_id = ${community}."id" AND p.hidden = false AND u.banned IS NOT TRUE AND u.deleted_at IS NULL)`;

const lastActivity = sql`(SELECT max(p.created_at) FROM community_post p INNER JOIN "user" u ON u.id = p.author_id WHERE p.community_id = ${community}."id" AND p.hidden = false AND u.banned IS NOT TRUE AND u.deleted_at IS NULL)`;

const members = memberCountOf();

const cardColumns = {
  id: community.id,
  slug: community.slug,
  nameAr: community.nameAr,
  nameEn: community.nameEn,
  descriptionAr: community.descriptionAr,
  descriptionEn: community.descriptionEn,
  icon: community.icon,
  city: community.city,
  tags: community.tags,
  ownerId: community.createdById,
  createdAt: community.createdAt,
  memberCount: members,
  postCount,
  lastActivityAt: isoMicros(lastActivity),
};

const selectCommunities = () => db.select(cardColumns).from(community);

type Row = Awaited<ReturnType<typeof selectCommunities>>[number];

export const toCommunityCard = (
  row: Row,
  locale: string,
): CommunityCardDto => ({
  id: row.id,
  slug: row.slug,
  name: pick(locale, row.nameAr, row.nameEn),
  description: pick(locale, row.descriptionAr, row.descriptionEn),
  icon: row.icon,
  city: row.city,
  cityLabel: row.city ? getCityLabel(row.city, locale) : null,
  tags: row.tags,
  memberCount: row.memberCount,
  postCount: row.postCount,
  lastActivityAt: row.lastActivityAt,
});

/** LIKE wildcards in what a person typed mean themselves. */
const escapeLike = (value: string) =>
  value.replaceAll(/[\\%_]/g, String.raw`\$&`);

const filters = ({ q, city, tag }: ListCommunitiesInput): SQL | undefined => {
  const term = q ? `%${escapeLike(q)}%` : null;

  return and(
    term
      ? or(
          ilike(community.nameAr, term),
          ilike(community.nameEn, term),
          ilike(community.descriptionAr, term),
          ilike(community.descriptionEn, term),
        )
      : undefined,
    city ? eq(community.city, city) : undefined,
    tag ? arrayContains(community.tags, [tag.toLowerCase()]) : undefined,
  );
};

/*
 * ponytail-debt: the default sort counts active members (and the activity sort finds the last
 * visible post) per matching community before LIMIT. Fine for a few hundred communities; when
 * they grow, keep indexed aggregates (active members, last visible post) updated on membership,
 * moderation and account-status changes, and order by those.
 */
export const listCommunities = async (
  input: ListCommunitiesInput,
  locale: string,
): Promise<CommunityListDto> => {
  const where = filters(input);
  const order =
    input.sort === CommunitySort.ACTIVITY
      ? [
          sql`${lastActivity} DESC NULLS LAST`,
          desc(members),
          desc(community.id),
        ]
      : [desc(members), desc(community.id)];

  const [rows, totals] = await Promise.all([
    selectCommunities()
      .where(where)
      .orderBy(...order)
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize),
    db.select({ value: count() }).from(community).where(where),
  ]);
  const total = totals[0]?.value ?? 0;

  return {
    items: rows.map((row) => toCommunityCard(row, locale)),
    page: input.page,
    pageSize: input.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / input.pageSize)),
  };
};

/** Cities and interests that have a community (drives the filter chips). */
export const getCommunityFacets = async (
  locale: string,
): Promise<CommunityFacetsDto> => {
  const [cities, tags, totals] = await Promise.all([
    db
      .select({ city: community.city, value: count() })
      .from(community)
      .where(sql`${community.city} IS NOT NULL`)
      .groupBy(community.city)
      .orderBy(desc(count()), community.city),
    db.execute<{ tag: string; value: number }>(
      sql`SELECT t AS tag, count(*)::int AS value FROM community, unnest(tags) AS t GROUP BY t ORDER BY value DESC, t LIMIT 12`,
    ),
    db.select({ value: count() }).from(community),
  ]);

  return {
    cities: cities.flatMap((row) =>
      row.city
        ? [
            {
              city: row.city,
              label: getCityLabel(row.city, locale),
              count: row.value,
            },
          ]
        : [],
    ),
    tags: tags.map((row) => ({ tag: row.tag, count: row.value })),
    total: totals[0]?.value ?? 0,
  };
};

const LINKED_LIMIT = 8;

/**
 * Public listings that belong with this community: shared in one of its visible posts,
 * or sharing one of its interests (the community tags match the listing's category or tags).
 */
const getLinkedExperiences = async (
  communityId: string,
  tags: string[],
  locale: string,
) => {
  const shared = sql`${experience.id} IN (SELECT p.experience_id FROM community_post p INNER JOIN "user" u ON u.id = p.author_id WHERE p.community_id = ${communityId} AND p.experience_id IS NOT NULL AND p.hidden = false AND u.banned IS NOT TRUE AND u.deleted_at IS NULL)`;
  const interests =
    tags.length > 0
      ? or(
          inArray(sql`lower(${experience.category}::text)`, tags),
          arrayOverlaps(experience.tags, tags),
        )
      : sql`false`;

  const rows = await selectCards()
    .where(and(isPublic, or(shared, interests)))
    .orderBy(
      desc(sql`CASE WHEN ${shared} THEN 1 ELSE 0 END`),
      desc(experience.popularity),
      desc(experience.id),
    )
    .limit(LINKED_LIMIT);

  return rows.map((row) => toCard(row, locale));
};

const isMemberOf = async (communityId: string, userId: string) => {
  const [row] = await db
    .select({ userId: communityMembership.userId })
    .from(communityMembership)
    .where(
      and(
        eq(communityMembership.communityId, communityId),
        eq(communityMembership.userId, userId),
      ),
    );

  return Boolean(row);
};

/** Public page data for one community; `viewerId` only adds "am I a member" and "did I like it". */
export const getCommunityBySlug = async (
  slug: string,
  locale: string,
  viewerId: string | null,
  cursor?: string,
): Promise<CommunityDetailDto | null> => {
  const [row] = await selectCommunities().where(eq(community.slug, slug));
  if (!row) return null;

  const [linkedExperiences, pinned, posts, isMember] = await Promise.all([
    getLinkedExperiences(row.id, row.tags, locale),
    cursor ? Promise.resolve([]) : getPinnedPosts(row.id, viewerId, locale),
    getFeed(row.id, viewerId, locale, cursor),
    viewerId ? isMemberOf(row.id, viewerId) : Promise.resolve(false),
  ]);

  return {
    community: {
      ...toCommunityCard(row, locale),
      nameAr: row.nameAr,
      nameEn: row.nameEn,
      descriptionAr: row.descriptionAr,
      descriptionEn: row.descriptionEn,
      createdAt: row.createdAt.toISOString(),
    },
    viewer: {
      signedIn: viewerId !== null,
      isMember,
      isOwner: viewerId !== null && row.ownerId === viewerId,
    },
    linkedExperiences,
    pinned,
    posts,
  };
};

/** Slugs for the sitemap. */
export const listCommunitySlugs = () =>
  db
    .select({ slug: community.slug, createdAt: community.createdAt })
    .from(community)
    .orderBy(community.slug);
