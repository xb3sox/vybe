import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
} from "drizzle-orm/pg-core";

import { createdAt, pk, tstz } from "./_shared";
import { user } from "./auth";
import { experience } from "./experiences";

export const community = pgTable(
  "community",
  {
    id: pk(),
    slug: text().notNull().unique(),
    nameAr: text().notNull(),
    nameEn: text().notNull(),
    descriptionAr: text().notNull(),
    descriptionEn: text().notNull(),
    icon: text().notNull().default("✨"),
    /** First-party upload key. */
    coverImage: text(),
    tags: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    city: text(),
    memberCount: integer().notNull().default(0),
    createdById: text().references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    check("community_member_count_non_negative", sql`${t.memberCount} >= 0`),
    index("community_member_count_idx").on(t.memberCount),
  ],
);

export const communityMembership = pgTable(
  "community_membership",
  {
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    communityId: text()
      .notNull()
      .references(() => community.id, { onDelete: "cascade" }),
    joinedAt: tstz().notNull().defaultNow(),
    /** Set = new-post notifications muted for this member. */
    mutedAt: tstz(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.communityId] }),
    index("community_membership_community_idx").on(t.communityId),
  ],
);

export const communityPost = pgTable(
  "community_post",
  {
    id: pk(),
    communityId: text()
      .notNull()
      .references(() => community.id, { onDelete: "cascade" }),
    authorId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    body: text().notNull(),
    /** Optional shared-experience card. */
    experienceId: text().references(() => experience.id, {
      onDelete: "set null",
    }),
    likeCount: integer().notNull().default(0),
    /** Hidden by moderation. */
    hidden: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    check("community_post_like_count_non_negative", sql`${t.likeCount} >= 0`),
    index("community_post_community_created_idx").on(
      t.communityId,
      t.createdAt,
    ),
    index("community_post_author_idx").on(t.authorId),
    index("community_post_experience_idx").on(t.experienceId),
  ],
);

export const postLike = pgTable(
  "post_like",
  {
    postId: text()
      .notNull()
      .references(() => communityPost.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.userId] }),
    index("post_like_user_idx").on(t.userId),
  ],
);

export const communityRelations = relations(community, ({ many }) => ({
  memberships: many(communityMembership),
  posts: many(communityPost),
}));

export const communityMembershipRelations = relations(
  communityMembership,
  ({ one }) => ({
    user: one(user, {
      fields: [communityMembership.userId],
      references: [user.id],
    }),
    community: one(community, {
      fields: [communityMembership.communityId],
      references: [community.id],
    }),
  }),
);

export const communityPostRelations = relations(
  communityPost,
  ({ one, many }) => ({
    community: one(community, {
      fields: [communityPost.communityId],
      references: [community.id],
    }),
    author: one(user, {
      fields: [communityPost.authorId],
      references: [user.id],
    }),
    experience: one(experience, {
      fields: [communityPost.experienceId],
      references: [experience.id],
    }),
    likes: many(postLike),
  }),
);

export const postLikeRelations = relations(postLike, ({ one }) => ({
  post: one(communityPost, {
    fields: [postLike.postId],
    references: [communityPost.id],
  }),
  user: one(user, { fields: [postLike.userId], references: [user.id] }),
}));

export type Community = typeof community.$inferSelect;
export type NewCommunity = typeof community.$inferInsert;
export type CommunityMembership = typeof communityMembership.$inferSelect;
export type CommunityPost = typeof communityPost.$inferSelect;
export type NewCommunityPost = typeof communityPost.$inferInsert;
export type PostLike = typeof postLike.$inferSelect;
