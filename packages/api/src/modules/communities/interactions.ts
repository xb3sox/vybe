import { and, asc, eq, sql } from "@workspace/db";
import {
  community,
  communityPost,
  notification,
  postComment,
  postLike,
  postLikeNotice,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { NotificationType } from "@workspace/shared/constants";

import { notify } from "../notifications/notify";
import { assertMember } from "./membership";
import { COMMENTS_PAGE_SIZE, COMMENTS_PER_MINUTE } from "./schema";
import {
  isActiveUser,
  isoMicros,
  isVisiblePost,
  likeCountOf,
  lockFor,
  notFound,
  parseCursor,
  toAuthor,
} from "./sql";
import { consumeWrite, WriteKind } from "./usage";

import type { Tx } from "../notifications/notify";
import type { CommentDto, CommentPageDto } from "./schema";

interface PostScope {
  authorId: string;
  communityId: string;
  ownerId: string | null;
  slug: string;
  nameAr: string;
  nameEn: string;
}

/** A post people can see, with the community facts a notification needs. */
const loadScope = async (
  executor: Pick<typeof db, "select">,
  postId: string,
  lockPost = false,
): Promise<PostScope> => {
  const query = executor
    .select({
      authorId: communityPost.authorId,
      communityId: communityPost.communityId,
      ownerId: community.createdById,
      slug: community.slug,
      nameAr: community.nameAr,
      nameEn: community.nameEn,
    })
    .from(communityPost)
    .innerJoin(community, eq(community.id, communityPost.communityId))
    .where(and(eq(communityPost.id, postId), isVisiblePost));
  /* Same lock order as deleting the post: the post row first, then its likes. */
  const [row] = await (lockPost
    ? query.for("update", { of: communityPost })
    : query);

  if (!row) throw notFound();

  return row;
};

const noticeData = (scope: PostScope, postId: string, event: string) => ({
  event,
  postId,
  communityId: scope.communityId,
  titleAr: scope.nameAr,
  titleEn: scope.nameEn,
});

/*
 * One unread "likes" notice per post, however many people like it: the count
 * on it follows the real number of likes, and reading it starts a fresh one.
 */
const noticeLike = async (
  tx: Tx,
  scope: PostScope,
  postId: string,
  likes: number,
) => {
  await lockFor(tx, `community-like-notice:${postId}`);
  const unreadLike = and(
    eq(notification.userId, scope.authorId),
    eq(notification.type, NotificationType.COMMUNITY),
    sql`${notification.readAt} IS NULL`,
    sql`${notification.data}->>'event' = 'post.like'`,
    sql`${notification.data}->>'postId' = ${postId}`,
  );
  const [existing] = await tx
    .select({ id: notification.id })
    .from(notification)
    .where(unreadLike);

  if (existing) {
    await tx
      .update(notification)
      .set({
        data: sql`${notification.data} || jsonb_build_object('count', ${likes}::int)`,
        createdAt: sql`now()`,
      })
      .where(eq(notification.id, existing.id));
    return;
  }

  await notify(tx, {
    userId: scope.authorId,
    type: NotificationType.COMMUNITY,
    data: { ...noticeData(scope, postId, "post.like"), count: likes },
    link: `/communities/${scope.slug}`,
  });
};

/** Idempotent set-state: liking twice is one like, un-liking twice is none. Members only. */
export const setLiked = (postId: string, userId: string, liked: boolean) =>
  db.transaction(async (tx) => {
    const scope = await loadScope(tx, postId, true);
    await assertMember(scope.communityId, userId, tx, true);
    let isNewLike = false;

    if (liked) {
      const added = await tx
        .insert(postLike)
        .values({ postId, userId })
        .onConflictDoNothing()
        .returning({ userId: postLike.userId });

      if (added.length > 0) {
        isNewLike = true;
        await tx
          .update(communityPost)
          .set({ likeCount: sql`${communityPost.likeCount} + 1` })
          .where(eq(communityPost.id, postId));
      }
    } else {
      const removed = await tx
        .delete(postLike)
        .where(and(eq(postLike.postId, postId), eq(postLike.userId, userId)))
        .returning({ userId: postLike.userId });

      if (removed.length > 0) {
        await tx
          .update(communityPost)
          .set({ likeCount: sql`${communityPost.likeCount} - 1` })
          .where(eq(communityPost.id, postId));
      }
    }

    const [shown] = await tx
      .select({ value: likeCountOf() })
      .from(communityPost)
      .where(eq(communityPost.id, postId));
    const likeCount = shown?.value ?? 0;

    /* Only a real new like, and only the first time this person likes this post. */
    if (isNewLike && scope.authorId !== userId) {
      const [first] = await tx
        .insert(postLikeNotice)
        .values({ postId, userId })
        .onConflictDoNothing()
        .returning({ userId: postLikeNotice.userId });

      if (first) await noticeLike(tx, scope, postId, likeCount);
    }

    return { liked, likeCount };
  });

const selectComments = () =>
  db
    .select({
      id: postComment.id,
      postId: postComment.postId,
      body: postComment.body,
      createdAt: isoMicros(sql`${postComment.createdAt}`),
      authorId: user.id,
      authorName: user.name,
      authorEmail: user.email,
      authorImage: user.image,
    })
    .from(postComment)
    .innerJoin(user, eq(user.id, postComment.authorId));

type CommentRow = Awaited<ReturnType<typeof selectComments>>[number];

const toComment = (
  row: CommentRow,
  viewerId: string | null,
  ownerId: string | null,
): CommentDto => ({
  id: row.id,
  postId: row.postId,
  body: row.body,
  createdAt: row.createdAt,
  isMine: viewerId !== null && row.authorId === viewerId,
  canRemove:
    viewerId !== null && (row.authorId === viewerId || ownerId === viewerId),
  author: toAuthor({
    id: row.authorId,
    name: row.authorName,
    email: row.authorEmail,
    image: row.authorImage,
  }),
});

/** Oldest first, one level only. Hidden comments and suspended authors are never listed. */
export const listComments = async (
  postId: string,
  viewerId: string | null,
  cursor?: string,
): Promise<CommentPageDto> => {
  const scope = await loadScope(db, postId);
  const after = parseCursor(cursor);

  const rows = await selectComments()
    .where(
      and(
        eq(postComment.postId, postId),
        eq(postComment.hidden, false),
        isActiveUser,
        /* The parent's visibility is judged in this same statement, not an earlier one. */
        sql`EXISTS (SELECT 1 FROM ${communityPost} WHERE ${communityPost.id} = ${postComment.postId} AND ${isVisiblePost})`,
        after
          ? sql`(${postComment.createdAt}, ${postComment.id}) > (${after.at}::timestamptz, ${after.id})`
          : undefined,
      ),
    )
    .orderBy(asc(postComment.createdAt), asc(postComment.id))
    .limit(COMMENTS_PAGE_SIZE + 1);

  const page = rows.slice(0, COMMENTS_PAGE_SIZE);
  const last = page.at(-1);

  return {
    items: page.map((row) => toComment(row, viewerId, scope.ownerId)),
    nextCursor:
      rows.length > COMMENTS_PAGE_SIZE && last
        ? `${last.createdAt}~${last.id}`
        : null,
  };
};

/** Members only, `COMMENTS_PER_MINUTE` a minute per person (counted in the database). */
export const createComment = async (
  postId: string,
  userId: string,
  body: string,
): Promise<CommentDto> => {
  const scope = await loadScope(db, postId);

  const id = await db.transaction(async (tx) => {
    await assertMember(scope.communityId, userId, tx, true);
    await consumeWrite(tx, userId, WriteKind.COMMENT, COMMENTS_PER_MINUTE);

    const [row] = await tx
      .insert(postComment)
      .values({ postId, authorId: userId, body })
      .returning({ id: postComment.id });

    if (row && scope.authorId !== userId) {
      await notify(tx, {
        userId: scope.authorId,
        type: NotificationType.COMMUNITY,
        data: {
          ...noticeData(scope, postId, "post.comment"),
          commentId: row.id,
        },
        link: `/communities/${scope.slug}`,
      });
    }

    return row?.id;
  });

  const [row] = id ? await selectComments().where(eq(postComment.id, id)) : [];
  if (!row) throw notFound();

  return toComment(row, userId, scope.ownerId);
};

/** The author deletes their comment; the community owner hides someone else's. Others: 404. */
export const deleteComment = (commentId: string, actorId: string) =>
  db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        authorId: postComment.authorId,
        ownerId: community.createdById,
      })
      .from(postComment)
      .innerJoin(communityPost, eq(communityPost.id, postComment.postId))
      .innerJoin(community, eq(community.id, communityPost.communityId))
      .where(and(eq(postComment.id, commentId), eq(postComment.hidden, false)));

    if (!row) throw notFound();

    if (row.authorId === actorId) {
      await tx.delete(postComment).where(eq(postComment.id, commentId));
    } else if (row.ownerId === actorId) {
      await tx
        .update(postComment)
        .set({ hidden: true })
        .where(eq(postComment.id, commentId));
    } else {
      throw notFound();
    }

    /* A removed comment must not leave its notice behind to be replayed. */
    await tx
      .delete(notification)
      .where(
        and(
          eq(notification.type, NotificationType.COMMUNITY),
          sql`${notification.data}->>'commentId' = ${commentId}`,
        ),
      );

    return { deleted: true };
  });
