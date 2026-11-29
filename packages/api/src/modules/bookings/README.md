# Bookings + payments

Owner: Booking + trips slice. Other slices call the functions in `service.ts` — never write to
`booking`, `booking_charge`, `payment` or `money_movement` yourselves.

## Money rules (one place: `@workspace/payments/pricing`)

- `subtotal = unitPrice × guests`, `fee = round(subtotal × 12%)`, `total = subtotal + fee`.
- Prices are VAT-inclusive: `vat = round(total × 15 / 115)` is a receipt line, not an extra charge.
- Guest cancel: full refund ≥ 24h before start, `round((total − fee) / 2)` inside 24h, refused at start.
  Same rule for every policy (only this rule exists today — MODERATE/STRICT need an owner decision).
- Host / admin / slot cancellation: full refund of everything still held.
- All integers in halalas.

## Flow

1. `createCheckout` — one transaction: idempotency claim `(user, booking.create, key)` → lock slot →
   atomic `seats_left - n` → `PENDING_PAYMENT` booking (`holdExpiresAt` = 15 min) → pending `payment` +
   `booking_charge`.
2. `ensureProviderPayment` — creates the hosted payment once (charge row locked), returns the URL.
3. Webhook (`POST /api/payments/webhooks/:provider`) or return page (`POST /api/bookings/:id/sync`)
   → `settleCharge` → **fetch from the provider**, check amount + currency, then CAPTURE row once
   (`operationKey = capture:<chargeId>`), booking `CONFIRMED`. A payment that lands after the hold
   is captured and refunded in full.
4. `expireHolds` (cron) — releases unpaid holds exactly once (`FOR UPDATE SKIP LOCKED`).

Lock order everywhere: slot → booking → charge.

## Service functions (`./service.ts`)

| Function                                                | For                                                                                                            |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `listHostBookings({ hostId, status?, from?, to? })`     | Host dashboard / calendar                                                                                      |
| `listSlotBookings(slotId)`                              | Host calendar, admin                                                                                           |
| `cancelSlot({ slotId, actor })`                         | Host (own listing) or admin cancels a session → full refund for every booking; returns `{ cancelled, failed }` |
| `settleCancelledSlot(slotId, actor)`                    | Moderation: refund all on an already-cancelled slot                                                            |
| `retryCancelledSlots()`                                 | Cron: refunds still owed on cancelled slots                                                                    |
| `cancelBooking({ bookingId, actor, reason?, system? })` | The ONE cancellation path (guest, host, admin, system)                                                         |
| `amendBooking({ bookingId, actor, guests, version })`   | Party-size change (guest or admin)                                                                             |
| `completeBooking` / `completeDueBookings`               | Completion; refuses cancelled slots and unpaid bookings                                                        |
| `settledTotals(tx, paymentId)`                          | Payouts: captured / refunded / held from the ledger                                                            |
| `getTrip(actor, id)` / `listTrips(userId)`              | Read models                                                                                                    |
| `expireHolds()`                                         | Cron                                                                                                           |

Payouts: count host earnings only from COMPLETED bookings with settled CAPTURE rows
(`settledTotals(...).held`), never from `booking.totalHalalas`.

## Routes (`/api/bookings`)

`GET /` trips · `GET /quote?slot&guests` · `POST /checkout` · `GET /:id` · `POST /:id/sync` ·
`POST /:id/pay` · `POST /:id/cancel` · `POST /:id/amend` · `GET /host` · `POST /slots/:slotId/cancel` ·
`POST /cron/expire-holds` and `POST /cron/sweep` (`Authorization: Bearer $CRON_SECRET`).

`/api/payments`: `POST /webhooks/:provider` · fake provider only: `GET /fake/:ref`, `POST /fake/settle`.

## Environment

`MOYASAR_SECRET_KEY`, `MOYASAR_WEBHOOK_SECRET` (both required together), optional `MOYASAR_API_URL`,
`PAYMENTS_ALLOW_FAKE` (`1` = fake provider allowed in a production build on localhost only),
`CRON_SECRET`, `URL` (public base URL for return/webhook links). Without `MOYASAR_SECRET_KEY` the fake
provider is used in development/test; production refuses to start payments.

Moyasar setup (human task): create the webhook in the Moyasar dashboard pointing at
`<URL>/api/payments/webhooks/moyasar` with the same secret token as `MOYASAR_WEBHOOK_SECRET`, and
enable mada, Apple Pay and STC Pay on the account (the hosted invoice page shows what is enabled).
