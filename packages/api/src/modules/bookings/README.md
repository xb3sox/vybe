# Bookings + payments

Owner: Booking + trips slice. Other slices call the functions in `service.ts` — never write to
`booking`, `booking_charge`, `payment` or `money_movement` yourselves.

## Money rules (one place: `@workspace/payments/pricing`)

- `subtotal = unitPrice × guests`, `fee = round(subtotal × 12%)`, `total = subtotal + fee`.
- Prices are VAT-inclusive: `vat = round(total × 15 / 115)` is a receipt line, not an extra charge.
- Guest cancel, by the policy **snapshotted on the booking** (`booking.cancellation_policy`, never the
  listing's current one); half = `round((total − fee) / 2)`; refused at start for every policy:
  - FLEXIBLE: full ≥ 24h before start, half inside 24h.
  - MODERATE: full ≥ 5 days, half from 5 days to 24h, nothing inside 24h.
  - STRICT: half ≥ 7 days, nothing after.
- Guest amend (smaller party): FLEXIBLE refunds the whole difference; MODERATE / STRICT refund the
  dropped seats by the same tier as a cancellation (`amendRefundFor`). An admin amend refunds the
  whole difference.
- Bigger party later: money kept on an earlier drop (still held above the current total) pays for
  the new seats first (`amendChargeFor`); the guest pays only the rest, or nothing.
- Host / admin / slot cancellation: full refund of everything still held, for every policy.
- Whether the host earns the part a guest does not get back is open (#97).
- All integers in halalas.

## Flow

1. `createCheckout` — one transaction: idempotency claim `(user, booking.create, key)` → lock slot →
   atomic `seats_left - n` → `PENDING_PAYMENT` booking (`holdExpiresAt` = 15 min, never past the
   session start) → pending `payment` + `booking_charge`. A total below the provider minimum
   (Moyasar: 100 halalas) is refused before any seat is held; a total of 0 is a free booking,
   confirmed at once with no invoice.
2. `ensureProviderPayment` — creates the hosted payment once (charge row locked), returns the URL.
3. Webhook (`POST /api/payments/webhooks/:provider`), invoice callback
   (`POST /api/payments/callbacks/:provider`) or return page (`POST /api/bookings/:id/sync`)
   → `settleCharge` → **fetch from the provider**, check the invoice AND the underlying captured
   charge (amount, currency, refunded), then CAPTURE row once (`capture:<chargeId>`), booking
   `CONFIRMED`. A payment that lands after the hold or the session start, or that was already
   refunded at the provider, is captured and refunded in full (its held seats are given back).
   An amount/currency mismatch moves the charge to `REVIEW`: seats released, money left for a human,
   never picked again by the expiry job.
4. `expireHolds` (cron) — releases unpaid holds exactly once (`FOR UPDATE SKIP LOCKED`).
5. `reconcileExpiredCharges` (cron, bounded batch, each charge at most every 15 min) — re-reads
   EXPIRED charges with a provider reference until the provider gives a final answer
   (`providerFinalAt`); a capture that landed while the provider was unreachable is refunded in full.

Lock order everywhere: slot → booking → charge. **No provider call runs inside those locks.**

## Refunds (`./refunds.ts`)

Provider refunds are not idempotent, so every refund is a `booking_refund` row written BEFORE the
request: (1) `planRefund` inside the short locked transaction records what is owed per charge,
(2) after commit the request is sent once (`postedAt` claimed atomically), (3) a short transaction
writes the REFUND ledger row. A timed-out request stays `PENDING`; `resolvePendingRefunds` (cron)
reads the charge back (`refunded >= base + amount` = done). An ambiguous request (timeout, 5xx)
is never re-sent: it is re-read every `REFUND_RETRY_GRACE_MS` and moves to `REVIEW` (still owed,
for a human) after `REFUND_REVIEW_AFTER_MS`. REVIEW attempts are still re-read hourly (never
re-sent): a refund that shows up later is ledgered and closes them; a partly visible one is ledgered
and the rest stays owed in REVIEW. Only a provider refusal (`payments.rejected`, 4xx:
nothing moved) is sent again. Refunds made outside Vybe (dashboard)
are reconciled into the ledger before anything new is computed. `cancelBooking` / `amendBooking`
return `refundedHalalas` (confirmed now) and `pendingRefundHalalas` (owed, retried by the cron).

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
| `resolvePendingRefunds()`                               | Cron: finish refunds that timed out or failed                                                                  |

Payouts: count host earnings only from COMPLETED bookings with settled CAPTURE rows
(`settledTotals(...).held`), never from `booking.totalHalalas`.

## Routes (`/api/bookings`)

`GET /` trips · `GET /quote?slot&guests` · `POST /checkout` · `GET /:id` · `POST /:id/sync` ·
`POST /:id/pay` · `POST /:id/cancel` · `POST /:id/amend` · `GET /host` · `POST /slots/:slotId/cancel` ·
`POST /cron/expire-holds` and `POST /cron/sweep` (`Authorization: Bearer $CRON_SECRET`).

`/api/payments`: `POST /webhooks/:provider` · `POST /callbacks/:provider` (invoice callback, a
trigger only) · fake provider only, never in production: `GET /fake/:ref`, `POST /fake/settle`.

## Environment

`MOYASAR_SECRET_KEY`, `MOYASAR_WEBHOOK_SECRET` (both required together), optional `MOYASAR_API_URL`,
`CRON_SECRET`, `URL` (public base URL for return/callback links). Without `MOYASAR_SECRET_KEY` the fake
provider is used in development/test. With `NODE_ENV=production` the fake provider and its simulator
routes are never available — missing keys fail closed.

Local smoke test of a production build with the fake provider: build normally, then start it with
`NODE_ENV=test` (e.g. `NODE_ENV=test pnpm --filter web start`), never on a public host.

Moyasar setup (human task): create the webhook in the Moyasar dashboard pointing at
`<URL>/api/payments/webhooks/moyasar` with the same secret token as `MOYASAR_WEBHOOK_SECRET`, and
enable mada, Apple Pay and STC Pay on the account (the hosted invoice page shows what is enabled).
