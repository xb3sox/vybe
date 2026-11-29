import { relations, sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { createdAt, pk, tstz } from "./_shared";
import { user } from "./auth";
import { experience } from "./experiences";

/** A thread between two users, optionally about one experience. `userAId` < `userBId`. */
export const conversation = pgTable(
  "conversation",
  {
    id: pk(),
    userAId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    userBId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Listings are archived, never deleted, so the thread keeps its original association. */
    experienceId: text().references(() => experience.id, {
      onDelete: "restrict",
    }),
    lastMessageAt: tstz().notNull().defaultNow(),
    /* Per-side read-up-to and archive markers. */
    lastReadAAt: tstz(),
    lastReadBAt: tstz(),
    archivedAAt: tstz(),
    archivedBAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [
    check("conversation_user_order", sql`${t.userAId} < ${t.userBId}`),
    /* NULLs are distinct in a plain unique index, so uniqueness needs two partial ones. */
    uniqueIndex("conversation_pair_experience_key")
      .on(t.userAId, t.userBId, t.experienceId)
      .where(sql`${t.experienceId} IS NOT NULL`),
    uniqueIndex("conversation_pair_direct_key")
      .on(t.userAId, t.userBId)
      .where(sql`${t.experienceId} IS NULL`),
    index("conversation_user_a_last_idx").on(t.userAId, t.lastMessageAt),
    index("conversation_user_b_last_idx").on(t.userBId, t.lastMessageAt),
    index("conversation_experience_idx").on(t.experienceId),
  ],
);

export const message = pgTable(
  "message",
  {
    id: pk(),
    conversationId: text()
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    senderId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    body: text().notNull(),
    /** Client-generated dedupe key (retry / multi-transport race). */
    clientId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("message_sender_client_key").on(t.senderId, t.clientId),
    index("message_conversation_created_idx").on(t.conversationId, t.createdAt),
  ],
);

/** Directional block: blocker → blocked. Either direction stops messaging. */
export const blockedUser = pgTable(
  "blocked_user",
  {
    blockerId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    blockedId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    check("blocked_user_not_self", sql`${t.blockerId} <> ${t.blockedId}`),
    index("blocked_user_blocked_idx").on(t.blockedId),
  ],
);

export const conversationRelations = relations(
  conversation,
  ({ one, many }) => ({
    userA: one(user, {
      fields: [conversation.userAId],
      references: [user.id],
      relationName: "conversationUserA",
    }),
    userB: one(user, {
      fields: [conversation.userBId],
      references: [user.id],
      relationName: "conversationUserB",
    }),
    experience: one(experience, {
      fields: [conversation.experienceId],
      references: [experience.id],
    }),
    messages: many(message),
  }),
);

export const messageRelations = relations(message, ({ one }) => ({
  conversation: one(conversation, {
    fields: [message.conversationId],
    references: [conversation.id],
  }),
  sender: one(user, { fields: [message.senderId], references: [user.id] }),
}));

export type Conversation = typeof conversation.$inferSelect;
export type NewConversation = typeof conversation.$inferInsert;
export type Message = typeof message.$inferSelect;
export type NewMessage = typeof message.$inferInsert;
export type BlockedUser = typeof blockedUser.$inferSelect;
