# Jobs + transactional email

Owner: Emails + jobs slice. Operations guide: `docs/operations/jobs.md`.

## Sending an email from another slice

```ts
import { enqueueEmail } from "../jobs/enqueue";

await db.transaction(async (tx) => {
  // ...the change you are announcing...
  await enqueueEmail(tx, {
    userId,
    template: "host-payout-paid", // a VybeEmailTemplate id (packages/email)
    data: { amountHalalas, currency }, // facts only: ids, amounts, ISO dates
    dedupeKey: `payout-paid:${payoutId}`, // unique per logical email
  });
});
```

- Always inside the same transaction as the event. A repeated key is a no-op.
- Never store an address or rendered text. The sender reads the recipient at send time and
  renders in the locale saved on the user (`ar` by default).
- Booking events do not call this directly: `bookings/ledger.ts#notify` writes the in-app
  notification AND the matching email (`enqueueBookingEmail`).
- Auth emails (verify, reset, magic link) keep the kit's direct `sendEmail` path.

## Files

`enqueue.ts` (write side) · `outbox.ts` (claim with `FOR UPDATE SKIP LOCKED` + lease, retry with
backoff, 6 attempts) · `payloads.ts` (row to message, re-checks that it still makes sense) ·
`reminders.ts` (24h reminders, review requests) · `runner.ts` (job registry + `job_run` log) ·
`router.ts` (`/api/jobs`) · `auth.ts` (constant-time `CRON_SECRET`, fails closed).

## Routes (`Authorization: Bearer $CRON_SECRET`)

`POST|GET /api/jobs/run-all` · `POST /api/jobs/run/:job` with `job` one of `expire-holds`,
`complete-bookings`, `sweep`, `reminders`, `review-requests`, `uploads`, `send-outbox`,
`rate-limits`.

## Adding a template

1. Add the id and variables in `packages/email/src/types/vybe.ts`.
2. Add `templates/vybe/<name>.tsx` (copy a sibling) and register it in `templates/index.ts`.
3. Add keys to `emails.json` in `ar` and `en`; add the case to `test/emails-templates.test.ts`.
4. Enqueue it from the event with a dedupe key.
