import { and, desc, eq, inArray, isNull, sql } from "@workspace/db";
import {
  communityPost,
  communityPostMeta,
  experience,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";

import { isPublic, selectCards, toCard } from "../experiences/queries";
import { MAX_PINNED, POSTS_PAGE_SIZE } from "./schema";
import {
  commentCountOf,
  isActiveUser,
  isoMicros,
  likeCountOf,
  parseCursor,
  toAuthor,
} from "./sql";

import type { ExperienceCardDto } from "../experiences/schema";
import type { PostDto, PostPageDto } from "./schema";
import type { SQL } from "@workspace/db";

/** Rows of the post feed, with everything a card needs (counts come from visible rows only). */
const selectPosts = (viewerId: string | null) =>
  db
    .select({
      id: communityPost.id,
      communityId: communityPost.communityId,
      body: communityPost.body,
      createdAt: isoMicros(sql`${communityPost.createdAt}`),
      experienceId: communityPost.experienceId,
      pinnedAt: communityPostMeta.pinnedAt,
      editedAt: communityPostMeta.editedAt,
      likeCount: likeCountOf(),
      commentCount: commentCountOf(),
      likedByMe: viewerId
        ? sql<boolean>`EXISTS (SELECT 1 FROM post_like me WHERE me.post_id = ${communityPost}."id" AND me.user_id = ${viewerId})`
        : sql<boolean>`false`,
      authorId: user.id,
      authorName: user.name,
      authorEmail: user.email,
      authorImage: user.image,
    })
    .from(communityPost)
    .innerJoin(user, eq(user.id, communityPost.authorId))
    .leftJoin(
      communityPostMeta,
      eq(communityPostMeta.postId, communityPost.id),
    );

type PostRow = Awaited<ReturnType<typeof selectPosts>>[number];

/** Not hidden, written by an active account. Needs the author join of `selectPosts`. */
export const visiblePost = and(eq(communityPost.hidden, false), isActiveUser);

const toPost = (
  row: PostRow,
  viewerId: string | null,
  cards: Map<string, ExperienceCardDto>,
): PostDto => ({
  id: row.id,
  communityId: row.communityId,
  body: row.body,
  createdAt: row.createdAt,
  editedAt: row.editedAt?.toISOString() ?? null,
  pinned: row.pinnedAt !== null,
  likeCount: row.likeCount,
  commentCount: row.commentCount,
  likedByMe: row.likedByMe,
  isMine: viewerId !== null && row.authorId === viewerId,
  author: toAuthor({
    id: row.authorId,
    name: row.authorName,
    email: row.authorEmail,
    image: row.authorImage,
  }),
  experience: row.experienceId ? (cards.get(row.experienceId) ?? null) : null,
});

/** Shared listings people can still see (a paused or rejected one drops out quietly). */
const loadCards = async (rows: PostRow[], locale: string) => {
  const ids = [
    ...new Set(
      rows.flatMap((row) => (row.experienceId ? [row.experienceId] : [])),
    ),
  ];
  if (ids.length === 0) return new Map<string, ExperienceCardDto>();

  const cards = await selectCards().where(
    and(inArray(experience.id, ids), isPublic),
  );

  return new Map(cards.map((card) => [card.id, toCard(card, locale)]));
};

const hydrate = async (
  rows: PostRow[],
  viewerId: string | null,
  locale: string,
) => {
  const cards = await loadCards(rows, locale);

  return rows.map((row) => toPost(row, viewerId, cards));
};

/** Pinned posts of one community, newest pin first. */
export const getPinnedPosts = async (
  communityId: string,
  viewerId: string | null,
  locale: string,
) => {
  const rows = await selectPosts(viewerId)
    .where(
      and(
        eq(communityPost.communityId, communityId),
        sql`${communityPostMeta.pinnedAt} IS NOT NULL`,
        visiblePost,
      ),
    )
    .orderBy(desc(communityPostMeta.pinnedAt), desc(communityPost.id))
    .limit(MAX_PINNED);

  return hydrate(rows, viewerId, locale);
};

/** One page of the feed (newest first, pinned posts excluded), keyset-paginated. */
export const getFeed = async (
  communityId: string,
  viewerId: string | null,
  locale: string,
  cursor?: string,
): Promise<PostPageDto> => {
  const after = parseCursor(cursor);
  const where: (SQL | undefined)[] = [
    eq(communityPost.communityId, communityId),
    isNull(communityPostMeta.pinnedAt),
    visiblePost,
    after
      ? sql`(${communityPost.createdAt}, ${communityPost.id}) < (${after.at}::timestamptz, ${after.id})`
      : undefined,
  ];

  const rows = await selectPosts(viewerId)
    .where(and(...where))
    .orderBy(desc(communityPost.createdAt), desc(communityPost.id))
    .limit(POSTS_PAGE_SIZE + 1);

  const page = rows.slice(0, POSTS_PAGE_SIZE);
  const last = page.at(-1);

  return {
    items: await hydrate(page, viewerId, locale),
    nextCursor:
      rows.length > POSTS_PAGE_SIZE && last
        ? `${last.createdAt}~${last.id}`
        : null,
  };
};

/** One visible post as the viewer sees it, or `undefined` (hidden, suspended author or unknown). */
export const getPost = async (
  postId: string,
  viewerId: string | null,
  locale: string,
) => {
  const [row] = await selectPosts(viewerId).where(
    and(eq(communityPost.id, postId), visiblePost),
  );

  return row ? (await hydrate([row], viewerId, locale))[0] : undefined;
};
