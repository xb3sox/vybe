import { relations, sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import {
  BookingChargeKind,
  BookingChargeStatus,
  enumValues,
} from "@workspace/shared/constants";

import { createdAt, currency, pk, tstz, updatedAt } from "./_shared";
import { user } from "./auth";
import { booking } from "./bookings";
import { payment } from "./payments";

export const bookingChargeKindEnum = pgEnum(
  "booking_charge_kind",
  enumValues(BookingChargeKind),
);
export const bookingChargeStatusEnum = pgEnum(
  "booking_charge_status",
  enumValues(BookingChargeStatus),
);

/**
 * One provider payment attempt for a booking (bookings feature).
 * `payment` stays the per-booking aggregate (amount = settled captures,
 * refunded = settled refunds); every capture/refund is also a `money_movement`
 * row keyed by the charge, so refunds can be routed to the right provider charge.
 */
export const bookingCharge = pgTable(
  "booking_charge",
  {
    id: pk(),
    bookingId: text()
      .notNull()
      .references(() => booking.id, { onDelete: "restrict" }),
    paymentId: text()
      .notNull()
      .references(() => payment.id, { onDelete: "restrict" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    kind: bookingChargeKindEnum().notNull(),
    status: bookingChargeStatusEnum()
      .notNull()
      .default(BookingChargeStatus.PENDING),
    amountHalalas: integer().notNull(),
    currency: currency(),
    provider: text().notNull(),
    /** Hosted session id at the provider (Moyasar invoice id). Null until created. */
    providerRef: text(),
    /** Captured charge id at the provider (Moyasar payment id) — refunds target it. */
    providerChargeRef: text(),
    redirectUrl: text(),
    method: text(),
    /** Party size this charge pays for (AMEND: the new size). */
    guests: integer().notNull(),
    /** AMEND only: the re-quoted terms applied when the charge settles. */
    newSubtotalHalalas: integer(),
    newServiceFeeHalalas: integer(),
    newTotalHalalas: integer(),
    /** AMEND only: booking version the amendment was quoted against. */
    bookingVersion: integer(),
    /** Seats (or extra seats) are held until this instant. */
    holdExpiresAt: tstz().notNull(),
    settledAt: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("booking_charge_amount_positive", sql`${t.amountHalalas} > 0`),
    check("booking_charge_guests_positive", sql`${t.guests} > 0`),
    check(
      "booking_charge_amend_terms",
      sql`${t.kind} <> 'AMEND' OR (${t.newSubtotalHalalas} IS NOT NULL AND ${t.newServiceFeeHalalas} IS NOT NULL AND ${t.newTotalHalalas} IS NOT NULL AND ${t.bookingVersion} IS NOT NULL)`,
    ),
    unique("booking_charge_provider_ref_key").on(t.provider, t.providerRef),
    /* At most one open party-size increase per booking. */
    uniqueIndex("booking_charge_one_pending_amend_key")
      .on(t.bookingId)
      .where(sql`${t.kind} = 'AMEND' AND ${t.status} = 'PENDING'`),
    index("booking_charge_booking_idx").on(t.bookingId),
    index("booking_charge_status_hold_idx").on(t.status, t.holdExpiresAt),
  ],
);

export const bookingChargeRelations = relations(bookingCharge, ({ one }) => ({
  booking: one(booking, {
    fields: [bookingCharge.bookingId],
    references: [booking.id],
  }),
  payment: one(payment, {
    fields: [bookingCharge.paymentId],
    references: [payment.id],
  }),
}));

export type BookingCharge = typeof bookingCharge.$inferSelect;
export type NewBookingCharge = typeof bookingCharge.$inferInsert;
