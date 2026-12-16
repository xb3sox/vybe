# ARCHITECTURE — actual system architecture and boundaries

What the system IS (verified against code). Product scope and users: `docs/PROJECT.md` ·
run/setup: `README.md` · component patterns: `docs/CONVENTIONS.md` · decisions:
`docs/DECISIONS.md`. If code and this file conflict, code wins — then fix this file.

## System shape

- **Next.js 16 App Router SPA on `/`** — the entire client experience is a single-page app
  rooted at `/` (client-side routing, no per-page server renders for the shell). Entry:
  `src/app/page.tsx` → `src/components/vybe/VybeApp.tsx` (views, dashboards, modals).
- **43 API routes** under `src/app/api/**` — REST-style JSON endpoints for auth, experiences,
  bookings, payments, messaging, community, admin, payouts, and health (`GET /api`). Every
  JSON route returns the envelope `{ ok, data | error }` (`uploads/[id]` serves raw image
  bytes).
- **Money is stored as integer cents** — every monetary column in Prisma is `Int`
  (`priceCents`, `totalCents`, `serviceFeeCents`, `refundCents`, `amountCents`, ...) and all
  backend arithmetic is exact integer math (`serviceFeeCents` / `hostShareCents` /
  `refundForCents` in `src/lib/constants.ts`). The **wire format stays USD dollars**
  (`centsToDollars` in `src/lib/serializers.ts` / `api-helpers.ts` is the single conversion
  boundary), so clients never see cents; money *inputs* are dollars validated to 2 decimal
  places. Legacy rows were converted ×100 losslessly by `scripts/migrate-money-cents.ts`
  (checksum-verified, idempotent).
- **Prisma + SQLite** at `db/custom.db` — schema in `prisma/schema.prisma` (17 models);
  zero-config local persistence. SQLite single-writer is an accepted trade-off (below).
- **Mini-service: chat** — `mini-services/chat-service` runs a socket.io server on **:3003**,
  proxied through the Next gateway via `/?XTransformPort=3003` (runtime URLs stay relative —
  constitution C-ARC1, enforced by `scripts/check-conventions.ts`).
- **Background jobs** — registered in `src/instrumentation.ts` for cleanup/scheduling work
  that runs alongside the server.
- **Edge gate** — `src/proxy.ts` (Next 16 `proxy` convention). The former `middleware.ts`
  file convention is deprecated by Next 16; both files present together is a **fatal boot
  error** ("Both middleware file … and proxy file … are detected"). The stale untracked
  `middleware.ts` remnant was removed in R17 after it crash-looped the dev server.

## Booking concurrency design

Bookings must stay correct under concurrent guests competing for limited slots:

1. **Conditional decrement** — slot availability is decremented with a guarded SQL update
   (`UPDATE ... SET booked = booked - 1 WHERE id = ? AND booked > 0`) so overselling is
   impossible; the update affects 0 rows when sold out.
2. **Idempotency** — clients pass an idempotency key; repeated submits of the same intent do
   not double-charge or double-book.
3. **`BEGIN IMMEDIATE` transactions** — payment/billing writes take SQLite's write lock up
   front, serializing competing ledger mutations and avoiding deferred-transaction upgrade
   deadlocks.

## Security model

- **JWT httpOnly cookie** (`vybe_session`) — HS256, 7-day expiry, `SameSite=Lax`, signed
  with `AUTH_SECRET`.
- **tokenVersion revocation** — bumping a user's `tokenVersion` instantly invalidates all
  previously issued sessions for that user.
- **RBAC per-route** — every API route authorizes via `requireUser` / `requireRole(...)`;
  the role check is the authority.
- **Edge proxy gate** — `src/proxy.ts` rejects missing/expired session JWTs early on
  `/api/admin/*` and `/api/host/*` (defense-in-depth; fail-open only when `AUTH_SECRET` is
  unset so route handlers still enforce auth).
- **Rate limiting** — sensitive endpoints (auth, bookings, payments) are rate-limited
  in-process; `clientIp()` trusts `X-Forwarded-For` ONLY when `TRUST_PROXY=1` (the documented
  topology is Caddy-fronted, which overwrites those headers). Without the flag every caller
  shares one conservative bucket; header spoofing can never mint fresh buckets.
- **Content-Security-Policy** — documents are served a CSP generated per request in
  `src/proxy.ts`: `script-src 'nonce-<per-request>' 'strict-dynamic'` (Next applies the
  nonce via the documented request-header mechanism), `style-src 'self' 'unsafe-inline'`
  (chart `<style>` injection + framer-motion style attributes; CSS cannot execute script),
  `img-src 'self' data: blob: https:`, self-hosted fonts, `connect-src 'self'`, and
  hardening defaults (`object-src 'none'`, `base-uri 'self'`, `form-action 'self'`,
  `frame-ancestors 'self' https://z.ai https://*.z.ai https://space-z.ai
  https://*.space-z.ai`). Dev additionally allows `unsafe-eval` for react-refresh/HMR;
  production builds do not. Three regression tests pin the policy, nonce freshness, and the
  nonce-on-script-tags mechanism.
- **Headers** — `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` are set
  globally in `next.config.ts`. Frame-busting is handled exclusively by the CSP
  `frame-ancestors` allowlist — `X-Frame-Options` is deliberately NOT sent because it cannot
  express the multi-origin allowlist the platform preview panel requires and is ignored by
  browsers when `frame-ancestors` is present.

## Self-healing boot (availability)

`scripts/preflight.ts` runs before every `next dev` / `next start` and repairs the two
recurring failure classes that previously took the site down:

- **Fonts are self-hosted** (`src/fonts/*.woff2`, wired via `next/font/local` in
  `layout.tsx`) — `next/font/google` fetches at build time and one flaky cold boot left a
  cached broken import map that 500ed every route. Local files remove the external
  build-time dependency (CSP `font-src 'self'` fully first-party).
- **Empty database auto-seeds**: when the boot probe finds 0 users, preflight runs the
  deterministic seed. `scripts/seed.ts` refuses a non-empty database (data-loss guard), so
  the auto-seed can never wipe existing data. A missing DB file fails closed with an explicit
  fix command; a failed auto-seed degrades to a warning and the app boots empty.
- **Dev-server crash supervisor**: `bun run dev` runs `scripts/dev-supervisor.sh`, a restart
  loop around `next dev` (exponential backoff 3s→6s→…→60s cap, reset after any stable run
  ≥ 10 min). Motivation: the sandbox starts `bun run dev` exactly once at boot; when the
  boot-spawned server died mid-session (2026-11-12, suspected OOM), nothing restarted it.
  Agent-spawned processes cannot persist in this sandbox (cgroup teardown), so the boot
  entrypoint itself must self-heal. Preflight runs before every restart attempt; supervisor
  events append to `dev.log` under the `[dev-supervisor]` marker; TERM/INT stop cleanly.

## Deployment notes

- **Production serving**: `bun run build` produces the build in `.next/` (validated:
  compile ✓, type gates ✓, all routes prerender-checked in an isolated `NEXT_DIST_DIR`);
  `bun run start` serves it with the **full** `next start` server (preflight runs first).
  Do NOT serve this app via the standalone `server.js` bundle: with Next 16 Turbopack builds
  the minimal standalone server does not ship a `/_next/static` handler (verified
  empirically — every static chunk 404s), which kills JS hydration. `next start` serves
  `.next/static` natively.
- **Env injection**: provide `DATABASE_URL` and `AUTH_SECRET` at runtime; never bake them
  into the image.
- **Reverse proxy**: terminate TLS at a reverse proxy (nginx/Caddy) and enable `HTTPS`/
  `Secure` cookies. Websocket upgrades (chat on :3003) must be proxied with `Upgrade`/
  `Connection` headers — the in-app `XTransformPort` gateway is a dev convenience.
- **robots/sitemap**: served by the app-router metadata routes (`src/app/robots.ts`,
  `src/app/sitemap.ts`). A static public/robots.txt file alongside them is a **fatal
  conflict** in Next 16 ("A conflicting public file and page file was found" — the route
  500s); the stale remnant was removed in R17.

### Backups and restore (G-BACKUP)

`scripts/backup.ts` is the executable arm of this runbook (resolves blocker B4). It has no
dependencies beyond `@prisma/client` and resolves `DATABASE_URL` exactly like preflight — the
project-root `.env` value wins over an inherited environment variable, so a platform-injected
`DATABASE_URL` pointing at another checkout can never be backed up by mistake.

- **What a backup is**: `PRAGMA wal_checkpoint(TRUNCATE)` folds the WAL into the main file,
  then `VACUUM INTO` writes a transactionally consistent, compact copy. The app may stay
  online. `db/uploads/` (host imagery — runtime data that lives outside the database) is
  copied alongside, and `manifest.json` records size, `sha256`, user count and app version.
- **Where**: `backups/vybe-<UTC timestamp>/` (git-ignored). Retention keeps the newest 14 and
  prunes the rest.
- **When**: schedule it on the production host (`cron`/systemd timer), at least daily; take
  an extra one right before a schema migration or a deploy.
- **Restore** (`--restore <id>`): the candidate is integrity-checked first (`PRAGMA
  integrity_check` must be `ok` with > 0 users — an unusable backup is refused, never
  applied). The script refuses while something answers on the app port: stop the app, restore,
  run `bun scripts/preflight.ts`, start. The replaced live file is always kept as
  `backups/pre-restore-<ts>.db`, so a bad restore is itself reversible. `--force` overrides
  the running-app guard (only when you are certain the app is down).
- **Off-site**: the `backups/` directory lives on the same disk as the database — copy it
  somewhere else (object storage, another host) as part of the schedule; a backup that shares
  a disk with its source is not a backup.
- **Gate status**: the script closes the *definition* gap (B4). Release gate **G-BACKUP
  stays UNVERIFIED** until a restore drill has been run on the production host and recorded
  with `bun scripts/mc.ts set-gate --id G-BACKUP ...`.

## Known limitations & external credentials required for full production

VYBE is feature-complete as a demo, but a real production rollout needs third-party
services:

- **Payment processor** (e.g. Stripe API keys) — payments are a **simulated in-app ledger**
  today; no real money moves.
- **First-party image storage** (S3 / Cloudflare R2) — experience photos are self-hosted
  under `public/img/experiences/` (listed in `scripts/seed-images.json`); host uploads live in `db/uploads/`. You need
  your own bucket + upload pipeline.
- **SMTP / email provider** — notifications and email verification need a real mail service.
- **Error tracking** (e.g. Sentry DSN) — no production telemetry is wired up.
- **Optional: map tiles** — if the VibeMap feature is upgraded beyond its current static
  implementation, a tile provider key is needed.

**Deferred engineering items (deliberate, documented):**

- **In-memory per-process state** — rate-limit buckets, the conversation find-or-create
  mutex, view-count dedupe, and chat presence live in process memory. A restart resets them;
  a second app instance bypasses them. Fine for the single-process demo; move to a shared
  store (Redis) before horizontal scaling.
- **SQLite single-writer ceiling** — search uses `LIKE` scans (no FTS5 index) and SQLite
  serializes writes. Move to Postgres (and add FTS/trigram indexes) when listing volume grows.
- **RTL / i18n** — the UI ships LTR. RTL-readiness Tier 1 is done (the `rtl:` custom variant
  is registered in `globals.css`; shared surfaces use logical properties with
  `rtl:rotate-180` on directional icons) — flipping to RTL now needs a locale layer plus a
  Tier-2/3 sweep of views and dashboards.
- **Chat auto-spawn is dev-only** — `src/instrumentation.ts` respawns the chat mini-service
  only outside production (opt back in with `CHAT_SERVICE_AUTOSPAWN=1`). Production must
  supervise the chat service itself (process manager / container).
- **`db:push --accept-data-loss`** — schema changes in development use push, not migrations,
  for speed. A `0_init` migration baseline is recorded; switch to `prisma migrate dev`
  before managing a real production database.
- **View-count and chat-history caps** — `viewCount` dedupe is per-process (metric only),
  and conversation history loads via cursor pagination
  (`GET /api/conversations/:id?before=<cursor>&take=1..200` returning `hasMore` +
  `oldestCursor`) so threads of any length remain readable.

**Accepted trade-offs (deliberate, reviewed):**

- **Registration confirms account existence** — `POST /api/auth/register` returns
  `409 "An account with this email already exists"`. Without an email-verification flow, a
  generic response would strand legitimate users who mistype their address; the enumeration
  trade-off is accepted until verification emails land.
- **Post-start bookings cannot be cancelled through the API** — once a slot starts, the
  booking lifecycle belongs exclusively to the auto-complete job and moderation paths. This
  intentionally closes a full-refund hole; admin dispute resolution for started bookings is
  a support-process concern.
- **Demo accounts are seeded and dev-only** — stripped from the production UI and removed
  before real deployment (list in `README.md`).
