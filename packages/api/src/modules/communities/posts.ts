import { and, count, eq, sql } from "@workspace/db";
import {
  community,
  communityPost,
  communityPostMeta,
  experience,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode, NotificationType } from "@workspace/shared/constants";

import { isPublic } from "../experiences/queries";
import { notify } from "../notifications/notify";
import { getPost } from "./feed";
import { assertMember, requireCommunity } from "./membership";
import { MAX_PINNED, POSTS_PER_MINUTE } from "./schema";
import { fail, isVisiblePost, lockFor, notFound } from "./sql";

import type { Tx } from "../notifications/notify";

type CreatePostInput = { body: string; experienceId?: string };

const assertShareable = async (experienceId: string) => {
  const [row] = await db
    .select({ id: experience.id })
    .from(experience)
    .where(and(eq(experience.id, experienceId), isPublic));

  if (!row) {
    throw fail(
      HttpStatusCode.UNPROCESSABLE_ENTITY,
      "communities:error.experienceUnavailable",
    );
  }
};

/** Members only. At most `POSTS_PER_MINUTE` a minute per person, counted in the database. */
export const createPost = async (
  slug: string,
  userId: string,
  input: CreatePostInput,
  locale: string,
) => {
  const target = await requireCommunity(slug);
  await assertMember(target.id, userId);
  if (input.experienceId) await assertShareable(input.experienceId);

  const created = await db.transaction(async (tx) => {
    await lockFor(tx, `community-post:${userId}`);
    const [recent] = await tx
      .select({ value: count() })
      .from(communityPost)
      .where(
        and(
          eq(communityPost.authorId, userId),
          sql`${communityPost.createdAt} > now() - interval '1 minute'`,
        ),
      );

    if ((recent?.value ?? 0) >= POSTS_PER_MINUTE) {
      throw fail(HttpStatusCode.TOO_MANY_REQUESTS, "communities:error.tooFast");
    }

    const [row] = await tx
      .insert(communityPost)
      .values({
        communityId: target.id,
        authorId: userId,
        body: input.body,
        experienceId: input.experienceId ?? null,
      })
      .returning({ id: communityPost.id });

    return row;
  });

  return created ? await getPost(created.id, userId, locale) : undefined;
};

/** Only the author. Anyone else (and a hidden post) is the same 404. */
export const editPost = async (
  postId: string,
  userId: string,
  body: string,
  locale: string,
) => {
  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(communityPost)
      .set({ body })
      .where(
        and(
          eq(communityPost.id, postId),
          eq(communityPost.authorId, userId),
          eq(communityPost.hidden, false),
        ),
      )
      .returning({ id: communityPost.id });

    if (!updated) throw notFound();

    await tx
      .insert(communityPostMeta)
      .values({ postId, editedAt: sql`now()` })
      .onConflictDoUpdate({
        target: communityPostMeta.postId,
        set: { editedAt: sql`now()` },
      });
  });

  const post = await getPost(postId, userId, locale);
  if (!post) throw notFound();

  return post;
};

interface PostContext {
  authorId: string;
  communityId: string;
  ownerId: string | null;
  slug: string;
  nameAr: string;
  nameEn: string;
}

/** A visible post with its community, locked so a decision is made on current data. */
const loadContext = async (
  tx: Tx,
  postId: string,
): Promise<PostContext | undefined> => {
  const [row] = await tx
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
    .where(and(eq(communityPost.id, postId), eq(communityPost.hidden, false)));

  return row;
};

/**
 * The author deletes their own post for good. The community owner takes someone
 * else's post down (hidden, so an admin can still review it) and the author is told.
 * Anyone else gets a 404.
 */
export const deletePost = (postId: string, actorId: string) =>
  db.transaction(async (tx) => {
    const post = await loadContext(tx, postId);
    if (!post) throw notFound();

    if (post.authorId === actorId) {
      await tx.delete(communityPost).where(eq(communityPost.id, postId));
      return { deleted: true, removedByModerator: false };
    }
    if (post.ownerId !== actorId) throw notFound();

    const [hidden] = await tx
      .update(communityPost)
      .set({ hidden: true })
      .where(and(eq(communityPost.id, postId), eq(communityPost.hidden, false)))
      .returning({ id: communityPost.id });

    if (hidden) {
      await notify(tx, {
        userId: post.authorId,
        type: NotificationType.COMMUNITY,
        data: {
          event: "post.removed",
          communityId: post.communityId,
          titleAr: post.nameAr,
          titleEn: post.nameEn,
        },
        link: `/communities/${post.slug}`,
      });
    }

    return { deleted: true, removedByModerator: true };
  });

/** Owner only, and only in their own community; everyone else sees a 404. */
export const setPinned = (postId: string, actorId: string, pinned: boolean) =>
  db.transaction(async (tx) => {
    const post = await loadContext(tx, postId);
    if (!post || post.ownerId !== actorId) throw notFound();

    await lockFor(tx, `community-pin:${post.communityId}`);

    if (pinned) {
      const [pins] = await tx
        .select({ value: count() })
        .from(communityPostMeta)
        .innerJoin(
          communityPost,
          eq(communityPost.id, communityPostMeta.postId),
        )
        .where(
          and(
            eq(communityPost.communityId, post.communityId),
            sql`${communityPostMeta.pinnedAt} IS NOT NULL`,
            isVisiblePost,
          ),
        );
      const [already] = await tx
        .select({ pinnedAt: communityPostMeta.pinnedAt })
        .from(communityPostMeta)
        .where(eq(communityPostMeta.postId, postId));

      if (!already?.pinnedAt && (pins?.value ?? 0) >= MAX_PINNED) {
        throw fail(HttpStatusCode.CONFLICT, "communities:error.pinLimit");
      }
    }

    await tx
      .insert(communityPostMeta)
      .values({ postId, pinnedAt: pinned ? sql`now()` : null })
      .onConflictDoUpdate({
        target: communityPostMeta.postId,
        set: { pinnedAt: pinned ? sql`now()` : null },
      });

    return { pinned };
  });
