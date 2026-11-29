import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  pgEnum,
  pgTable,
  real,
  text,
  unique,
} from "drizzle-orm/pg-core";

import {
  CancellationPolicy,
  DEFAULT_COUNTRY,
  DEFAULT_TIMEZONE,
  enumValues,
  ExperienceCategory,
  ExperienceStatus,
  SlotStatus,
} from "@workspace/shared/constants";

import { createdAt, currency, pk, tstz, updatedAt } from "./_shared";
import { user } from "./auth";

export const experienceStatusEnum = pgEnum(
  "experience_status",
  enumValues(ExperienceStatus),
);
export const experienceCategoryEnum = pgEnum(
  "experience_category",
  enumValues(ExperienceCategory),
);
export const cancellationPolicyEnum = pgEnum(
  "cancellation_policy",
  enumValues(CancellationPolicy),
);
export const slotStatusEnum = pgEnum("slot_status", enumValues(SlotStatus));

const textArray = () =>
  text()
    .array()
    .notNull()
    .default(sql`'{}'::text[]`);

export const experience = pgTable(
  "experience",
  {
    id: pk(),
    hostId: text()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    slug: text().notNull().unique(),

    titleAr: text().notNull(),
    titleEn: text().notNull(),
    taglineAr: text().notNull().default(""),
    taglineEn: text().notNull().default(""),
    descriptionAr: text().notNull(),
    descriptionEn: text().notNull(),

    category: experienceCategoryEnum().notNull(),
    tags: textArray(),
    /** `AudienceTag` values (women-only, families, …). */
    audience: textArray(),
    languages: textArray(),

    city: text().notNull(),
    district: text(),
    /** ISO 3166-1 alpha-2. */
    country: text().notNull().default(DEFAULT_COUNTRY),
    /** IANA zone of the venue. Slot times are entered and shown in this zone. */
    timezone: text().notNull().default(DEFAULT_TIMEZONE),
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    meetingPointAr: text(),
    meetingPointEn: text(),

    priceHalalas: integer().notNull(),
    currency: currency(),
    durationMinutes: integer().notNull(),
    minGuests: integer().notNull().default(1),
    maxGuests: integer().notNull(),
    cancellationPolicy: cancellationPolicyEnum()
      .notNull()
      .default(CancellationPolicy.FLEXIBLE),

    /** First-party upload keys only — never remote URLs. Empty = designed placeholder. */
    images: textArray(),
    highlightsAr: textArray(),
    highlightsEn: textArray(),
    includedAr: textArray(),
    includedEn: textArray(),
    toBringAr: textArray(),
    toBringEn: textArray(),

    status: experienceStatusEnum().notNull().default(ExperienceStatus.DRAFT),
    /** Admin lock (reject / pause / suspend): blocks host self-resume. */
    suspendedByAdmin: boolean().notNull().default(false),
    /** Set only when a host suspension paused this row; reactivation restores exactly these. */
    pausedBySuspension: boolean().notNull().default(false),
    rejectionNote: text(),
    featured: boolean().notNull().default(false),

    ratingAverage: real().notNull().default(0),
    reviewCount: integer().notNull().default(0),
    bookingCount: integer().notNull().default(0),
    viewCount: integer().notNull().default(0),
    popularity: integer().notNull().default(0),

    /** Optimistic-lock counter: every conditional write must match and bump it. */
    version: integer().notNull().default(1),
    publishedAt: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("experience_price_non_negative", sql`${t.priceHalalas} >= 0`),
    check("experience_duration_positive", sql`${t.durationMinutes} > 0`),
    check(
      "experience_guests_range",
      sql`${t.minGuests} >= 1 AND ${t.maxGuests} >= ${t.minGuests}`,
    ),
    check(
      "experience_rating_range",
      sql`${t.ratingAverage} >= 0 AND ${t.ratingAverage} <= 5`,
    ),
    index("experience_host_idx").on(t.hostId),
    index("experience_status_city_idx").on(t.status, t.city),
    index("experience_status_category_idx").on(t.status, t.category),
    index("experience_status_featured_popularity_idx").on(
      t.status,
      t.featured,
      t.popularity,
    ),
    index("experience_status_rating_idx").on(t.status, t.ratingAverage),
    index("experience_status_price_idx").on(t.status, t.priceHalalas),
    index("experience_status_created_idx").on(t.status, t.createdAt),
  ],
);

export const availabilitySlot = pgTable(
  "availability_slot",
  {
    id: pk(),
    experienceId: text()
      .notNull()
      .references(() => experience.id, { onDelete: "cascade" }),
    startsAt: tstz().notNull(),
    /** Stored at creation — never derived from the (editable) listing duration. */
    endsAt: tstz().notNull(),
    capacity: integer().notNull(),
    seatsLeft: integer().notNull(),
    status: slotStatusEnum().notNull().default(SlotStatus.OPEN),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("availability_slot_capacity_positive", sql`${t.capacity} > 0`),
    /* Overselling is impossible: an atomic `seats_left = seats_left - n` fails here. */
    check(
      "availability_slot_seats_range",
      sql`${t.seatsLeft} >= 0 AND ${t.seatsLeft} <= ${t.capacity}`,
    ),
    check(
      "availability_slot_ends_after_start",
      sql`${t.endsAt} > ${t.startsAt}`,
    ),
    unique("availability_slot_experience_start_key").on(
      t.experienceId,
      t.startsAt,
    ),
    /* Target of booking's composite FK (slot must belong to the booked experience). */
    unique("availability_slot_id_experience_key").on(t.id, t.experienceId),
    index("availability_slot_status_start_idx").on(t.status, t.startsAt),
  ],
);

export const experienceRelations = relations(experience, ({ one, many }) => ({
  host: one(user, { fields: [experience.hostId], references: [user.id] }),
  slots: many(availabilitySlot),
}));

export const availabilitySlotRelations = relations(
  availabilitySlot,
  ({ one }) => ({
    experience: one(experience, {
      fields: [availabilitySlot.experienceId],
      references: [experience.id],
    }),
  }),
);

export type Experience = typeof experience.$inferSelect;
export type NewExperience = typeof experience.$inferInsert;
export type AvailabilitySlot = typeof availabilitySlot.$inferSelect;
export type NewAvailabilitySlot = typeof availabilitySlot.$inferInsert;
