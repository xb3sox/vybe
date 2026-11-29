import { relations, sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
} from "drizzle-orm/pg-core";

import { createdAt, pk, tstz } from "./_shared";
import { user } from "./auth";
import { communityPost } from "./communities";

/** Communities feature tables. The foundation tables in `communities.ts` stay untouched. */

/** One level of replies under a post. Plain text; the owner can hide one. */
export const postComment = pgTable(
  "post_comment",
  {
    id: pk(),
    postId: text()
      .notNull()
      .references(() => communityPost.id, { onDelete: "cascade" }),
    authorId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    body: text().notNull(),
    /** Hidden by the community owner. */
    hidden: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index("post_comment_post_created_idx").on(t.postId, t.createdAt),
    index("post_comment_author_created_idx").on(t.authorId, t.createdAt),
  ],
);

/** Pin and edit state of a post (one row per post, created on first use). */
export const communityPostMeta = pgTable(
  "community_post_meta",
  {
    postId: text()
      .primaryKey()
      .references(() => communityPost.id, { onDelete: "cascade" }),
    /** Set = pinned to the top of its community. */
    pinnedAt: tstz(),
    editedAt: tstz(),
  },
  (t) => [
    index("community_post_meta_pinned_idx")
      .on(t.pinnedAt)
      .where(sql`${t.pinnedAt} IS NOT NULL`),
  ],
);

/**
 * Fixed one-minute write window per person and kind ("post", "comment"). It lives apart from
 * the content rows, so deleting a post or comment never hands the quota back.
 */
export const communityWriteUsage = pgTable(
  "community_write_usage",
  {
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    windowStart: tstz().notNull().defaultNow(),
    count: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind] })],
);

/** "This person already triggered a like notice for this post": survives unliking. */
export const postLikeNotice = pgTable(
  "post_like_notice",
  {
    postId: text()
      .notNull()
      .references(() => communityPost.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] })],
);

export const postCommentRelations = relations(postComment, ({ one }) => ({
  post: one(communityPost, {
    fields: [postComment.postId],
    references: [communityPost.id],
  }),
  author: one(user, { fields: [postComment.authorId], references: [user.id] }),
}));

export type PostComment = typeof postComment.$inferSelect;
export type CommunityPostMeta = typeof communityPostMeta.$inferSelect;
