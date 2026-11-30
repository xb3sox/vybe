import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  unique,
} from "drizzle-orm/pg-core";

import { createdAt, currency, pk, updatedAt } from "./_shared";
import { user } from "./auth";
import { booking } from "./bookings";
import { availabilitySlot } from "./experiences";
import { payout } from "./payments";

/** Host area tables (host feature). Foundation tables stay untouched. */

/** What a host tells us when they start hosting. The phone is never public. */
export const hostProfile = pgTable("host_profile", {
  userId: text()
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  displayName: text().notNull(),
  bioAr: text().notNull().default(""),
  bioEn: text().notNull().default(""),
  city: text().notNull(),
  /** E.164, Saudi mobile: +9665XXXXXXXX. */
  phone: text().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * One row per COMPLETED booking: the host's share, credited to `host_balance`
 * in the same transaction. The unique booking id makes the credit happen
 * exactly once, however many times accrual runs.
 */
export const hostEarning = pgTable(
  "host_earning",
  {
    id: pk(),
    bookingId: text()
      .notNull()
      .unique()
      .references(() => booking.id, { onDelete: "restrict" }),
    hostId: text()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    /** Money held for the booking when it was credited (captures − refunds). */
    heldHalalas: integer().notNull(),
    /** Vybe's cut of the listing price (host fee). */
    feeHalalas: integer().notNull(),
    /** Credited to the host. */
    amountHalalas: integer().notNull(),
    currency: currency(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "host_earning_amounts_non_negative",
      sql`${t.heldHalalas} >= 0 AND ${t.feeHalalas} >= 0 AND ${t.amountHalalas} >= 0`,
    ),
    index("host_earning_host_created_idx").on(t.hostId, t.createdAt),
  ],
);

/**
 * Where a host is paid. The IBAN is stored encrypted (AES-256-GCM) and only
 * ever read back masked; the payouts service decrypts it for the admin who
 * sends the transfer. Never log it.
 */
export const payoutDestination = pgTable("payout_destination", {
  hostId: text()
    .primaryKey()
    .references(() => user.id, { onDelete: "restrict" }),
  holderName: text().notNull(),
  ibanCiphertext: text().notNull(),
  /** Last four characters, for the masked label. */
  ibanLast4: text().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Why a host (or admin) cancelled a session. One row per cancelled slot. */
export const slotCancellation = pgTable("slot_cancellation", {
  slotId: text()
    .primaryKey()
    .references(() => availabilitySlot.id, { onDelete: "cascade" }),
  /** No FK: the trail must survive account deletion. */
  cancelledById: text().notNull(),
  reason: text().notNull(),
  createdAt: createdAt(),
});

/**
 * A host's own price for ONE session (per person, halalas, in the listing's
 * currency). No row = the listing price. Bookings snapshot the price they were
 * charged, so a later change never touches them.
 */
export const slotPrice = pgTable(
  "slot_price",
  {
    slotId: text()
      .primaryKey()
      .references(() => availabilitySlot.id, { onDelete: "cascade" }),
    priceHalalas: integer().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("slot_price_halalas_non_negative", sql`${t.priceHalalas} >= 0`),
  ],
);

/**
 * A debit against a host after a refund settled on a booking that was already
 * credited. One row per (booking, money still held): replaying the same refund
 * state changes nothing. `appliedHalalas` is what was actually taken from the
 * balance; the rest is recovered from the host's next earnings.
 */
export const hostEarningAdjustment = pgTable(
  "host_earning_adjustment",
  {
    id: pk(),
    bookingId: text()
      .notNull()
      .references(() => booking.id, { onDelete: "restrict" }),
    hostId: text()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    /** Money held for the booking after the refund that caused this row. */
    heldHalalas: integer().notNull(),
    amountHalalas: integer().notNull(),
    appliedHalalas: integer().notNull().default(0),
    currency: currency(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      "host_earning_adjustment_amounts_valid",
      sql`${t.heldHalalas} >= 0 AND ${t.amountHalalas} > 0 AND ${t.appliedHalalas} >= 0 AND ${t.appliedHalalas} <= ${t.amountHalalas}`,
    ),
    unique("host_earning_adjustment_booking_held_key").on(
      t.bookingId,
      t.heldHalalas,
    ),
    index("host_earning_adjustment_host_idx").on(t.hostId),
  ],
);

/**
 * The bank account a payout was REQUESTED for, frozen at request time: a later
 * change of the host's IBAN never redirects (or hides) a pending transfer.
 */
export const payoutDestinationSnapshot = pgTable(
  "payout_destination_snapshot",
  {
    payoutId: text()
      .primaryKey()
      .references(() => payout.id, { onDelete: "restrict" }),
    holderName: text().notNull(),
    ibanCiphertext: text().notNull(),
    ibanLast4: text().notNull(),
    createdAt: createdAt(),
  },
);

/**
 * Objects that must be removed from storage. Written in the same transaction
 * that marks an upload DELETED, removed once the driver confirms: a failed or
 * interrupted delete is retried by the sweep instead of leaking bytes.
 */
export const uploadObjectDeletion = pgTable(
  "upload_object_deletion",
  {
    key: text().primaryKey(),
    attempts: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("upload_object_deletion_created_idx").on(t.createdAt)],
);

export type HostProfile = typeof hostProfile.$inferSelect;
export type HostEarning = typeof hostEarning.$inferSelect;
export type PayoutDestination = typeof payoutDestination.$inferSelect;
export type SlotCancellation = typeof slotCancellation.$inferSelect;
export type HostEarningAdjustment = typeof hostEarningAdjustment.$inferSelect;
export type SlotPrice = typeof slotPrice.$inferSelect;
