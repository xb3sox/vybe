# Vybe v2

Experiences marketplace for Saudi Arabia + the Gulf (Arabic-first, English mirror).
Guests discover and book, hosts list and earn, admins moderate — plus communities and chat.
Built on the TurboStarter Core kit (licensed, **private repo — never make it public**).

## Run it

Requirements: Node 24+, pnpm 12, Docker.

```bash
pnpm install
cp .env.example .env.local                    # root: DATABASE_URL, URL, PORT, locale
cp apps/web/.env.example apps/web/.env.local  # web: auth, email (Mailpit), flags
pnpm services:start                           # Postgres :5432 + Mailpit (SMTP :1025, inbox http://localhost:8025)
pnpm db:create                                # creates the database named in DATABASE_URL (default: vybe)
pnpm db:migrate                               # apply migrations
pnpm db:seed                                  # Saudi/Gulf demo data (wipes the DB; dev only, see below)
pnpm dev                                      # http://localhost:3200
```

Port 3000 is reserved for the legacy app — v2 always uses `$PORT` (default 3200).

`pnpm db:seed` truncates every Vybe table, so it only runs when `VYBE_ALLOW_SEED=1` (already in
`.env.example`), `NODE_ENV` is not `production`, and `DATABASE_URL` points at a `vybe*` database on
localhost. `VYBE_SEED_ALLOW_ANY_DATABASE=1` lifts only the name/host check (disposable CI databases).
An existing `.env.local` made before this check needs `VYBE_ALLOW_SEED="1"` added once.

### Demo accounts (dev only)

Created by `pnpm db:seed`, all email-verified, all share `SEED_PASSWORD` from `apps/web/.env.example`:

| Role  | Email                   |
| ----- | ----------------------- |
| Guest | `guest@vybe.test`       |
| Host  | `host.riyadh@vybe.test` |
| Host  | `host.jeddah@vybe.test` |
| Admin | `admin@vybe.test`       |

## Checks

```bash
pnpm gate                 # typecheck + lint (incl. RTL + i18n parity) + tests + prod audit
pnpm --filter web build   # production build
```

## Layout

- `apps/web` — Next.js App Router (`src/app/[locale]`), feature UI in `src/modules/<feature>`
- `apps/mobile` — parked (kept in the tree, excluded from dev/build/lint/test)
- `packages/api` — Hono API, one module per feature in `src/modules/<feature>`
- `packages/db` — Drizzle schema (`src/schema`), migrations, seed
- `packages/auth` — Better Auth (email + password, verification, Google/Apple when keys are set)
- `packages/i18n` — `ar` (default) + `en`, one namespace file per feature

Conventions for contributors and AI agents: see the **Vybe** section in `AGENTS.md`.
