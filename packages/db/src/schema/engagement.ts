import { relations, sql } from "drizzle-orm";
import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
} from "drizzle-orm/pg-core";

import {
  enumValues,
  NotificationType,
  ReminderWindow,
} from "@workspace/shared/constants";

import { createdAt, pk, tstz } from "./_shared";
import { user } from "./auth";
import { booking } from "./bookings";
import { experience } from "./experiences";

export const notificationTypeEnum = pgEnum(
  "notification_type",
  enumValues(NotificationType),
);
export const reminderWindowEnum = pgEnum(
  "reminder_window",
  enumValues(ReminderWindow),
);

/** Wishlist entry. */
export const favorite = pgTable(
  "favorite",
  {
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    experienceId: text()
      .notNull()
      .references(() => experience.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.experienceId] }),
    index("favorite_experience_idx").on(t.experienceId),
  ],
);

/**
 * In-app notification. Copy is NOT stored: the client renders it per locale
 * from `type` + `data` (e.g. `{ bookingId, titleAr, titleEn }`).
 */
export const notification = pgTable(
  "notification",
  {
    id: pk(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: notificationTypeEnum().notNull(),
    data: jsonb()
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    /** In-app path to open, e.g. `/trips`. */
    link: text(),
    readAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [
    index("notification_user_created_idx").on(t.userId, t.createdAt),
    index("notification_user_unread_idx")
      .on(t.userId)
      .where(sql`${t.readAt} IS NULL`),
  ],
);

/** Durable booking reminder: at most one per booking per window. */
export const reminder = pgTable(
  "reminder",
  {
    id: pk(),
    bookingId: text()
      .notNull()
      .references(() => booking.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    window: reminderWindowEnum().notNull(),
    scheduledFor: tstz().notNull(),
    /** Null = still due. Claim with `UPDATE … WHERE sent_at IS NULL`. */
    sentAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("reminder_booking_window_key").on(t.bookingId, t.window),
    index("reminder_due_idx")
      .on(t.scheduledFor)
      .where(sql`${t.sentAt} IS NULL`),
  ],
);

export const favoriteRelations = relations(favorite, ({ one }) => ({
  user: one(user, { fields: [favorite.userId], references: [user.id] }),
  experience: one(experience, {
    fields: [favorite.experienceId],
    references: [experience.id],
  }),
}));

export const notificationRelations = relations(notification, ({ one }) => ({
  user: one(user, { fields: [notification.userId], references: [user.id] }),
}));

export const reminderRelations = relations(reminder, ({ one }) => ({
  booking: one(booking, {
    fields: [reminder.bookingId],
    references: [booking.id],
  }),
}));

export type Favorite = typeof favorite.$inferSelect;
export type Notification = typeof notification.$inferSelect;
export type NewNotification = typeof notification.$inferInsert;
export type Reminder = typeof reminder.$inferSelect;
export type NewReminder = typeof reminder.$inferInsert;
