# Scheduled jobs and transactional email

Vybe does its background work through plain HTTP calls to the app, so it runs on any
host and any scheduler. Nothing is deployed from this repository.

## The secret

Every job route needs `Authorization: Bearer <CRON_SECRET>`.

- `CRON_SECRET` is an environment variable of the **app** (any long random string).
- It is compared in constant time. If it is **not set**, every call answers 401 (fail closed).
- Never put it in git. In GitHub it is a repository **secret** named `CRON_SECRET`.

## The routes

| Route                        | What it does                                      |
| ---------------------------- | ------------------------------------------------- |
| `POST` or `GET /api/jobs/run-all` | Runs every job below, in this order          |
| `POST /api/jobs/run/:job`    | Runs one job (404 for an unknown name)            |

`run-all` answers 200 when every job succeeded and 500 when one failed (the rest still
run). The response has counts only. The reason for a failure is in the `job_run` table.

| Job                 | Work (each run is bounded, idempotent and safe from two workers at once)                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| `expire-holds`      | Releases seats of unpaid bookings after the 15 minute hold                                                |
| `complete-bookings` | Marks finished sessions `COMPLETED` (never on cancelled slots or unpaid bookings)                         |
| `sweep`             | Finishes refunds that timed out, and refunds still owed on cancelled slots                                |
| `reminders`         | Queues one reminder email per confirmed booking that starts within 24 hours                               |
| `review-requests`   | Queues one review request 2 hours after completion (up to 14 days), never if a review exists              |
| `uploads`           | Deletes photos that were never attached (24 hours) and retries failed deletions of the stored bytes       |
| `send-outbox`       | Sends queued emails in batches of 25                                                                      |

The older `POST /api/bookings/cron/expire-holds`, `/cron/sweep` and
`POST /api/uploads/cron/expire` still work with the same secret.

## Email outbox

Other code never sends mail directly. It calls `enqueueEmail(tx, ...)` inside the
transaction of the event (booking confirmed, cancelled, listing approved, payout paid ...),
so the email exists only if the change was committed. The `send-outbox` job then:

- claims due rows with `FOR UPDATE SKIP LOCKED` (two workers never take the same row),
- sends outside any database transaction,
- retries with exponential backoff (1, 2, 4, 8, 16 minutes ...) up to 6 attempts, then marks the row `FAILED`,
- never sends the same logical email twice: `dedupe_key` is unique (for example `booking-confirmed:<id>`, `booking-reminder-24h:<id>`).

The sign-in, reset-password and verify-email mails keep the kit's direct path (they must
arrive at once). The welcome email goes through the outbox after verification.

Each email uses the recipient's saved language (`user.locale`, default Arabic), the listing
time zone for dates, and shows no personal data beyond the recipient's own (a host sees the
guest's first name).

Rows that need a look: `select * from email_outbox where status = 'FAILED'`. Job history:
`select * from job_run order by started_at desc`.

## Schedulers

### GitHub Actions (included)

`.github/workflows/cron.yml` calls `run-all` every 5 minutes. To turn it on:

1. Repository **Settings > Secrets and variables > Actions**.
2. Variable `APP_URL` = the public address, for example `https://vybe.example`.
3. Secret `CRON_SECRET` = the same value as the app's `CRON_SECRET`.

Without `APP_URL` the workflow exits cleanly and does nothing. GitHub may delay scheduled
runs by several minutes under load, which the jobs tolerate (reminders look 24 hours ahead).

### Vercel Cron

Add to `vercel.json`. Vercel sends `Authorization: Bearer $CRON_SECRET` automatically when the
project has a `CRON_SECRET` environment variable, and it uses `GET`, which `run-all` accepts:

```json
{ "crons": [{ "path": "/api/jobs/run-all", "schedule": "*/5 * * * *" }] }
```

Hobby plans only allow daily schedules; use Pro or the GitHub workflow for every 5 minutes.

### Anything else

Any scheduler that can send an HTTP POST with a header works (a system cron with `curl`,
Cloudflare Cron Triggers, a Kubernetes CronJob):

```bash
curl --fail --silent --request POST \
  --header "Content-Type: application/json" \
  --header "Authorization: Bearer $CRON_SECRET" \
  https://vybe.example/api/jobs/run-all
```

Send `Content-Type: application/json` with a POST: the app refuses body-less, form-like POSTs as possible cross-site requests (403). GET needs no body. Run it every 5 minutes. More often is safe; less often only delays emails and cleanup.

## Local development

Emails go to Mailpit (web UI on http://localhost:8025). Set `CRON_SECRET` in
`apps/web/.env.local`, then trigger the jobs by hand:

```bash
curl -X POST -H "Content-Type: application/json" -H "Authorization: Bearer $CRON_SECRET" http://localhost:3202/api/jobs/run-all
```
