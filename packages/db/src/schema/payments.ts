import { relations, sql } from "drizzle-orm";
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
} from "drizzle-orm/pg-core";

import {
  enumValues,
  MoneyMovementType,
  PaymentStatus,
  PayoutStatus,
} from "@workspace/shared/constants";

import { createdAt, currency, pk, tstz, updatedAt } from "./_shared";
import { user } from "./auth";
import { booking } from "./bookings";

/* `payment_status` is taken by the kit's billing schema. */
export const bookingPaymentStatusEnum = pgEnum(
  "booking_payment_status",
  enumValues(PaymentStatus),
);
export const moneyMovementTypeEnum = pgEnum(
  "money_movement_type",
  enumValues(MoneyMovementType),
);
export const payoutStatusEnum = pgEnum(
  "payout_status",
  enumValues(PayoutStatus),
);

/** One payment per booking. Card data is never stored — only provider references. */
export const payment = pgTable(
  "payment",
  {
    id: pk(),
    bookingId: text()
      .notNull()
      .unique()
      .references(() => booking.id, { onDelete: "restrict" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    amountHalalas: integer().notNull(),
    refundedHalalas: integer().notNull().default(0),
    currency: currency(),
    /** PSP name, e.g. "moyasar". "sandbox" marks simulated rows. */
    provider: text().notNull(),
    /** PSP payment id. Null until the provider creates the intent. */
    providerRef: text(),
    /** Display-safe method label from the PSP (mada, applepay, …). */
    method: text(),
    status: bookingPaymentStatusEnum().notNull().default(PaymentStatus.PENDING),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      "payment_amounts_valid",
      sql`${t.amountHalalas} >= 0 AND ${t.refundedHalalas} >= 0 AND ${t.refundedHalalas} <= ${t.amountHalalas}`,
    ),
    unique("payment_provider_ref_key").on(t.provider, t.providerRef),
    /* Target of the ledger's (payment, booking) pair FK. */
    unique("payment_id_booking_key").on(t.id, t.bookingId),
    index("payment_user_idx").on(t.userId),
    index("payment_status_idx").on(t.status),
  ],
);

/**
 * Append-only ledger of provider-confirmed money movements.
 * UPDATE and DELETE are rejected by a trigger (see the foundation migration).
 */
export const moneyMovement = pgTable(
  "money_movement",
  {
    id: pk(),
    type: moneyMovementTypeEnum().notNull(),
    paymentId: text().references(() => payment.id, { onDelete: "restrict" }),
    bookingId: text().references(() => booking.id, { onDelete: "restrict" }),
    payoutId: text().references(() => payout.id, { onDelete: "restrict" }),
    provider: text().notNull(),
    providerRef: text().notNull(),
    currency: currency(),
    amountHalalas: integer().notNull(),
    /** Idempotency key reused at the provider: one row per real-world operation. */
    operationKey: text().notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [
    check("money_movement_amount_positive", sql`${t.amountHalalas} > 0`),
    /* CAPTURE/REFUND belong to exactly one payment + its booking; PAYOUT to one payout. */
    check(
      "money_movement_subject_by_type",
      sql`(${t.type} IN ('CAPTURE', 'REFUND') AND ${t.paymentId} IS NOT NULL AND ${t.bookingId} IS NOT NULL AND ${t.payoutId} IS NULL)
        OR (${t.type} = 'PAYOUT' AND ${t.payoutId} IS NOT NULL AND ${t.paymentId} IS NULL AND ${t.bookingId} IS NULL)`,
    ),
    /* The booking must be the payment's own booking. */
    foreignKey({
      name: "money_movement_payment_booking_fk",
      columns: [t.paymentId, t.bookingId],
      foreignColumns: [payment.id, payment.bookingId],
    }).onDelete("restrict"),
    index("money_movement_payment_idx").on(t.paymentId),
    index("money_movement_booking_idx").on(t.bookingId),
    index("money_movement_payout_idx").on(t.payoutId),
    index("money_movement_provider_ref_idx").on(t.provider, t.providerRef),
  ],
);

/**
 * Stored request fingerprints + results, keyed (actor, operation, key).
 * A replay with the same fingerprint returns `result`; a different one is a conflict.
 */
export const idempotencyKey = pgTable(
  "idempotency_key",
  {
    /** User id, or "system" for jobs/webhooks. */
    actorId: text().notNull(),
    /** e.g. "booking.create", "booking.amend", "payout.request". */
    operation: text().notNull(),
    key: text().notNull(),
    /** Hash of the canonical request body. */
    requestFingerprint: text().notNull(),
    statusCode: integer(),
    /** Null while the first request is still in flight. */
    result: jsonb(),
    createdAt: createdAt(),
    expiresAt: tstz(),
  },
  (t) => [
    primaryKey({ columns: [t.actorId, t.operation, t.key] }),
    index("idempotency_key_expires_idx").on(t.expiresAt),
  ],
);

export const payout = pgTable(
  "payout",
  {
    id: pk(),
    hostId: text()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    amountHalalas: integer().notNull(),
    currency: currency(),
    method: text().notNull().default("BANK_TRANSFER"),
    status: payoutStatusEnum().notNull().default(PayoutStatus.PENDING),
    /** Masked destination only (e.g. "SA•• •••• 1234"). Full IBAN lives at the PSP. */
    destinationLabel: text(),
    providerRef: text(),
    note: text(),
    /**
     * Client-supplied request key, unique per host (`payout_host_operation_key`):
     * a retried payout request cannot double-reserve. Never send it to the PSP —
     * the provider idempotency key is `payout:<id>` (globally unique).
     */
    operationKey: text().notNull(),
    /** Admin who settled/rejected. No FK: the trail must survive account deletion. */
    reviewedById: text(),
    reviewedAt: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("payout_amount_positive", sql`${t.amountHalalas} > 0`),
    unique("payout_host_operation_key").on(t.hostId, t.operationKey),
    index("payout_host_status_idx").on(t.hostId, t.status),
    index("payout_status_created_idx").on(t.status, t.createdAt),
  ],
);

/**
 * One row per host per currency. Lock it (`SELECT … FOR UPDATE`) before
 * reserving a payout so concurrent requests cannot over-withdraw.
 */
export const hostBalance = pgTable(
  "host_balance",
  {
    hostId: text()
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    currency: currency(),
    /** Accrued from settled, completed bookings; payable now. */
    availableHalalas: bigint({ mode: "number" }).notNull().default(0),
    /** Reserved by PENDING payouts. */
    reservedHalalas: bigint({ mode: "number" }).notNull().default(0),
    /** Lifetime total paid out. */
    paidOutHalalas: bigint({ mode: "number" }).notNull().default(0),
    version: integer().notNull().default(1),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.hostId, t.currency] }),
    check(
      "host_balance_non_negative",
      sql`${t.availableHalalas} >= 0 AND ${t.reservedHalalas} >= 0 AND ${t.paidOutHalalas} >= 0`,
    ),
  ],
);

export const paymentRelations = relations(payment, ({ one, many }) => ({
  booking: one(booking, {
    fields: [payment.bookingId],
    references: [booking.id],
  }),
  user: one(user, { fields: [payment.userId], references: [user.id] }),
  movements: many(moneyMovement),
}));

export const moneyMovementRelations = relations(moneyMovement, ({ one }) => ({
  payment: one(payment, {
    fields: [moneyMovement.paymentId],
    references: [payment.id],
  }),
  payout: one(payout, {
    fields: [moneyMovement.payoutId],
    references: [payout.id],
  }),
}));

export const payoutRelations = relations(payout, ({ one }) => ({
  host: one(user, { fields: [payout.hostId], references: [user.id] }),
}));

export const hostBalanceRelations = relations(hostBalance, ({ one }) => ({
  host: one(user, { fields: [hostBalance.hostId], references: [user.id] }),
}));

export type Payment = typeof payment.$inferSelect;
export type NewPayment = typeof payment.$inferInsert;
export type MoneyMovement = typeof moneyMovement.$inferSelect;
export type NewMoneyMovement = typeof moneyMovement.$inferInsert;
export type IdempotencyKey = typeof idempotencyKey.$inferSelect;
export type Payout = typeof payout.$inferSelect;
export type NewPayout = typeof payout.$inferInsert;
export type HostBalance = typeof hostBalance.$inferSelect;
