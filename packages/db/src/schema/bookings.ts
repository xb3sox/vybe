import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { BookingStatus, enumValues } from "@workspace/shared/constants";

import { createdAt, currency, pk, tstz, updatedAt } from "./_shared";
import { user } from "./auth";
import {
  availabilitySlot,
  cancellationPolicyEnum,
  experience,
} from "./experiences";

export const bookingStatusEnum = pgEnum(
  "booking_status",
  enumValues(BookingStatus),
);

export const booking = pgTable(
  "booking",
  {
    id: pk(),
    /** Human-facing reference, e.g. VYB-7K2M9Q. */
    code: text().notNull().unique(),
    guestId: text()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    hostId: text()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    experienceId: text()
      .notNull()
      .references(() => experience.id, { onDelete: "restrict" }),
    slotId: text().notNull(),
    guests: integer().notNull(),

    /* Price snapshot (integer halalas) — immune to later listing edits. */
    unitPriceHalalas: integer().notNull(),
    subtotalHalalas: integer().notNull(),
    serviceFeeHalalas: integer().notNull(),
    totalHalalas: integer().notNull(),
    refundedHalalas: integer().notNull().default(0),
    currency: currency(),

    /* Terms snapshot — what the guest agreed to at checkout. */
    titleAr: text().notNull(),
    titleEn: text().notNull(),
    startsAt: tstz().notNull(),
    endsAt: tstz().notNull(),
    timezone: text().notNull(),
    cancellationPolicy: cancellationPolicyEnum().notNull(),

    status: bookingStatusEnum()
      .notNull()
      .default(BookingStatus.PENDING_PAYMENT),
    /** Seats are held until this instant while payment is pending (required for PENDING_PAYMENT). */
    holdExpiresAt: tstz(),
    /** Amendments must send the version they read (optimistic lock). */
    version: integer().notNull().default(1),

    confirmedAt: tstz(),
    completedAt: tstz(),
    cancelledAt: tstz(),
    /** User id of whoever cancelled (guest, host or admin). No FK: history must survive. */
    cancelledById: text(),
    cancelReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    /* The slot must belong to the very experience being booked. */
    foreignKey({
      name: "booking_slot_experience_fk",
      columns: [t.slotId, t.experienceId],
      foreignColumns: [availabilitySlot.id, availabilitySlot.experienceId],
    }).onDelete("restrict"),
    check("booking_guests_positive", sql`${t.guests} > 0`),
    check(
      "booking_amounts_non_negative",
      sql`${t.unitPriceHalalas} >= 0 AND ${t.subtotalHalalas} >= 0 AND ${t.serviceFeeHalalas} >= 0 AND ${t.totalHalalas} >= 0 AND ${t.refundedHalalas} >= 0`,
    ),
    /* Widened to bigint so the product cannot overflow int4. */
    check(
      "booking_subtotal_consistent",
      sql`${t.subtotalHalalas}::bigint = ${t.unitPriceHalalas}::bigint * ${t.guests}::bigint`,
    ),
    check(
      "booking_total_consistent",
      sql`${t.totalHalalas} = ${t.subtotalHalalas} + ${t.serviceFeeHalalas}`,
    ),
    check(
      "booking_refund_within_total",
      sql`${t.refundedHalalas} <= ${t.totalHalalas}`,
    ),
    check("booking_ends_after_start", sql`${t.endsAt} > ${t.startsAt}`),
    /* A pending hold must expire, or the expiry scan would never release its seats. */
    check(
      "booking_pending_hold_expires",
      sql`${t.status} <> 'PENDING_PAYMENT' OR ${t.holdExpiresAt} IS NOT NULL`,
    ),
    /* One live (pending or confirmed) booking per guest per slot. */
    uniqueIndex("booking_guest_slot_active_key")
      .on(t.guestId, t.slotId)
      .where(sql`${t.status} IN ('PENDING_PAYMENT', 'CONFIRMED')`),
    index("booking_guest_status_idx").on(t.guestId, t.status),
    index("booking_host_status_idx").on(t.hostId, t.status),
    index("booking_experience_idx").on(t.experienceId),
    index("booking_slot_idx").on(t.slotId),
    /* Due-work scans: auto-completion and expired holds. */
    index("booking_status_ends_idx").on(t.status, t.endsAt),
    index("booking_status_hold_idx").on(t.status, t.holdExpiresAt),
    index("booking_created_idx").on(t.createdAt),
  ],
);

export const review = pgTable(
  "review",
  {
    id: pk(),
    /** One review per booking. */
    bookingId: text()
      .notNull()
      .unique()
      .references(() => booking.id, { onDelete: "restrict" }),
    experienceId: text()
      .notNull()
      .references(() => experience.id, { onDelete: "cascade" }),
    authorId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    rating: integer().notNull(),
    comment: text().notNull(),
    hostReply: text(),
    hostRepliedAt: tstz(),
    /** Hidden by moderation. */
    hidden: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    check("review_rating_range", sql`${t.rating} >= 1 AND ${t.rating} <= 5`),
    index("review_experience_created_idx").on(t.experienceId, t.createdAt),
    index("review_author_idx").on(t.authorId),
  ],
);

export const bookingRelations = relations(booking, ({ one }) => ({
  guest: one(user, {
    fields: [booking.guestId],
    references: [user.id],
    relationName: "bookingGuest",
  }),
  host: one(user, {
    fields: [booking.hostId],
    references: [user.id],
    relationName: "bookingHost",
  }),
  experience: one(experience, {
    fields: [booking.experienceId],
    references: [experience.id],
  }),
  slot: one(availabilitySlot, {
    fields: [booking.slotId],
    references: [availabilitySlot.id],
  }),
  review: one(review),
}));

export const reviewRelations = relations(review, ({ one }) => ({
  booking: one(booking, {
    fields: [review.bookingId],
    references: [booking.id],
  }),
  experience: one(experience, {
    fields: [review.experienceId],
    references: [experience.id],
  }),
  author: one(user, { fields: [review.authorId], references: [user.id] }),
}));

export type Booking = typeof booking.$inferSelect;
export type NewBooking = typeof booking.$inferInsert;
export type Review = typeof review.$inferSelect;
export type NewReview = typeof review.$inferInsert;
