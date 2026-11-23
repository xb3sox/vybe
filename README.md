# VYBE — Never bored again

VYBE is a **social experiences marketplace**: discover unforgettable experiences, book them
with real-time slot availability, meet people who get you, and earn by hosting your own. It
bundles guest/host/admin roles, a community feed, messaging, wishlist, trips, payouts, and
an in-app payment ledger into a single Next.js application.

- Product vision, users, requirements → `docs/PROJECT.md`
- System architecture, security model, deployment, accepted trade-offs → `docs/ARCHITECTURE.md`
- Engineering rules and workflow → `docs/CONSTITUTION.md`

## Quickstart

```bash
bun install
bunx prisma generate       # generate the Prisma client
bun run db:push            # create/sync db/custom.db from prisma/schema.prisma
bun run db:seed            # seed demo data (bun scripts/seed.ts)
bun run dev                # Next.js dev server on http://localhost:3000
```

Other useful commands:

```bash
bun run test               # isolated E2E suite on :3100 (own db/server; never touches dev data)
bun run lint               # eslint
bun run verify             # bunx tsc --noEmit && bun run lint && bun run audit:conventions
bun run build              # production build
bun run start              # preflight + next start :3000
bun scripts/backup.ts      # consistent SQLite backup + host uploads -> backups/ (--list / --verify <id> / --restore <id>)
```

Backups, retention and the restore procedure: `docs/ARCHITECTURE.md` "Backups and restore".

## Environment contract

Copy `.env.example` to `.env` and fill in:

| Variable       | Required | Notes |
| -------------- | -------- | ----- |
| `DATABASE_URL` | yes      | SQLite file DSN, e.g. `file:./db/custom.db` |
| `AUTH_SECRET`  | yes      | 64-hex-char secret for JWT signing. Generate with `openssl rand -hex 32`. Sessions are invalid across secret rotations. |

Never commit `.env`. The chat mini-service reads its config from the project-root `.env`
(`CHAT_SERVICE_PORT`, default 3003).

## Demo accounts

These accounts exist after seeding and are **development-only** — they are stripped from the
production UI and should be removed before real deployment.

| Role  | Email           | Password   |
| ----- | --------------- | ---------- |
| Guest | `demo@vybe.io`  | `Demo123!` |
| Host  | `maya@vybe.io`  | `Host123!` |
| Host  | `aurora@vybe.io`| `Host123!` |
| Admin | `admin@vybe.io` | `Admin123!` |

## Testing

`bun run test` boots a fully isolated E2E environment and runs the API suite
(`tests/api.test.ts`; live count in `docs/EVIDENCE.md`) through Bun's built-in test runner —
no extra framework to install. The orchestrator (`tests/run.ts`) creates a fresh
`db/test.db`, pushes the schema, seeds it, starts an isolated `next dev` on port 3100 (own
`.next-test` build dir, dedicated `AUTH_SECRET`, `TRUST_PROXY=1`, dedicated chat-service
port) and tears everything down afterwards. Coverage spans the four role journeys, booking
money math (verified against DB rows), oversell races, idempotent replays, RBAC, rate limits
(with `Retry-After`), refunds/payouts and moderation. The dev server on :3000 and the demo
database are never touched.

## Where the rest went

Everything that describes how the system works — architecture overview, booking concurrency
design, security model (JWT, RBAC, CSP), self-healing boot, deployment notes, known
limitations and accepted trade-offs — lives in `docs/ARCHITECTURE.md`. Delivery status:
`docs/PROGRESS.md` · priorities + open items: `docs/ROADMAP.md` · decisions: `docs/DECISIONS.md`
· rule traceability + measured baselines: `docs/EVIDENCE.md` · change history:
`CHANGELOG.md`.
