import { relations, sql } from "drizzle-orm";
import { boolean, index, pgTable, text } from "drizzle-orm/pg-core";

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

export const postCommentRelations = relations(postComment, ({ one }) => ({
  post: one(communityPost, {
    fields: [postComment.postId],
    references: [communityPost.id],
  }),
  author: one(user, { fields: [postComment.authorId], references: [user.id] }),
}));

export type PostComment = typeof postComment.$inferSelect;
export type CommunityPostMeta = typeof communityPostMeta.$inferSelect;
