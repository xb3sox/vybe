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
| `POST` or `GET /api/jobs/run-all` | Runs every job below, in this order (outbox first) |
| `POST /api/jobs/run/:job`    | Runs one job (404 for an unknown name)            |

`run-all` answers 200 when every job succeeded and 500 when one failed (the rest still
run). The response has counts only. The reason for a failure is in the `job_run` table.

| Job                 | Work (each run is bounded, idempotent and safe from two workers at once)                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| `expire-holds`      | Releases seats of unpaid bookings after the 15 minute hold                                                |
| `complete-bookings` | Marks finished sessions `COMPLETED` (never on cancelled slots or unpaid bookings)                         |
| `sweep`             | Finishes due refunds (an unresolved one is retried 10 minutes later, so stuck ones never starve newer ones) and refunds owed on cancelled slots, at most 40 bookings and 45 s per run; then re-applies the host-listings rule for up to 50 hosts whose listings disagree with their suspension or role (audited as `user.listings.sync`) |
| `reminders`         | Queues one reminder email per confirmed booking that starts within 24 hours                               |
| `review-requests`   | Queues one review request 2 hours after the session ended and it was completed (up to 14 days), never if a review exists or the booking was fully refunded              |
| `uploads`           | Deletes photos that were never attached (24 hours) and retries failed deletions of the stored bytes       |
| `send-outbox`       | Sends queued emails in batches of 25                                                                      |

The older `POST /api/bookings/cron/expire-holds`, `/cron/sweep` and
`POST /api/uploads/cron/expire` still work with the same secret.

## Email outbox

Other code never sends mail directly. It calls `enqueueEmail(tx, ...)` inside the
transaction of the event (booking confirmed, cancelled, listing approved, payout paid ...),
so the email exists only if the change was committed. The `send-outbox` job then:

- claims ONE due row at a time right before sending it (`FOR UPDATE SKIP LOCKED` + a 3 minute lease, provider call capped at 60 s),
- passes the row id as a stable `Message-ID`, so a re-send after a crash is recognisable (a provider that dedupes on it will drop it),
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

**Recommended: the deployment platform's own scheduler** (Vercel cron, a Kubernetes CronJob,
Cloudflare Cron Triggers ...) calling the endpoint every 5 minutes. It does not depend on
which git branch is the default.

### Vercel Cron (primary)

Add to `vercel.json`. Vercel sends `Authorization: Bearer $CRON_SECRET` automatically when the
project has a `CRON_SECRET` environment variable, and it uses `GET`, which `run-all` accepts:

```json
{ "crons": [{ "path": "/api/jobs/run-all", "schedule": "*/5 * * * *" }] }
```

Hobby plans only allow daily schedules; use Pro for every 5 minutes.

### GitHub Actions (alternative, included)

`.github/workflows/cron.yml` calls `run-all` every 5 minutes.

**GitHub only fires `schedule` workflows from the repository's default branch** (today `main`).
While the workflow lives only on `v2` it will not run on its own, so do not rely on it until it
is on the default branch. To use it:

1. Repository **Settings > Secrets and variables > Actions**.
2. Variable `CRON_ENABLED` = `true` (the explicit switch; without it the job is skipped).
3. Variable `APP_URL` = the public address, for example `https://vybe.example`.
4. Secret `CRON_SECRET` = the same value as the app's `CRON_SECRET`.

When `CRON_ENABLED` is `true` and `APP_URL` or `CRON_SECRET` is missing, the run **fails** on
purpose. GitHub may delay scheduled runs by several minutes under load, which the jobs tolerate.

### Anything else

Any scheduler that can send an HTTP request with a header works:

```bash
curl --fail --silent --request POST   --header "Authorization: Bearer $CRON_SECRET"   https://vybe.example/api/jobs/run-all
```

Requests to `/api/jobs/*` that carry a Bearer header and no cookies skip the CSRF origin check
(there is no browser credential to forge); the secret is still required. Run it every 5
minutes. More often is safe; less often only delays emails and cleanup.

## Local development

Emails go to Mailpit (web UI on http://localhost:8025). Set `CRON_SECRET` in
`apps/web/.env.local`, then trigger the jobs by hand:

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3202/api/jobs/run-all
```
