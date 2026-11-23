# VYBE — agent operating instructions

Social experiences marketplace (discover/book/host, communities, messaging, payouts).
Next.js 16 SPA + 43 JSON API routes · TypeScript 5 strict · Bun · Prisma 6 + SQLite ·
Tailwind 4 + shadcn/ui · JWT auth · socket.io chat mini-service (:3003).

## Communication style (always — user directive 2026-11-23)

Ultra short. Clear. Simple. Emojis in every reply. Lead with the answer — no filler,
no restating the task. Applies in every session: chat, reports, summaries alike.

**Engineering constitution** — rules, precedence, workflow, DoD: `docs/CONSTITUTION.md`.
Read it first for anything beyond a trivial fix; enforcement evidence + measured metrics:
`docs/EVIDENCE.md`.

## Commands (verified; source: package.json)

```bash
bun install            # deps
bun run db:push        # schema → SQLite — runs with --accept-data-loss (destructive-capable)
bun run db:seed        # demo data (refuses a non-empty DB)
bun run dev            # dev server :3000 (crash-restarting supervisor)
bun run verify         # tsc --noEmit + eslint + convention gate — the static gate
bun run audit:conventions  # convention gate only (elevation/origins/secrets/emoji/doc paths)
bun run test           # isolated E2E suite :3100 — own db/server, never touches :3000/dev data
bun run build          # production build
bun run start          # preflight + next start :3000 (never serve standalone server.js)
```

No formatter exists (no prettier/biome) — ESLint is the only style gate. CI workflow is in-repo
(`.github/workflows/ci.yml`, R28) but dormant until a remote is pushed; `bun run verify` + test
are the local gates.

## Directory map

- `src/app/api/**` — 43 REST routes (resource folders, `[id]` subroutes; `uploads/[id]` serves
  binary image bytes, the rest JSON)
- `src/components/vybe/**` — SPA views/dashboards/modals, mounted once at `/` (`src/app/page.tsx`)
- `src/lib/**` — auth, db client, api helpers, money math, serializers, zustand store, types
- `prisma/schema.prisma` — 17 models · `src/proxy.ts` — edge gate (JWT, body cap, CSP nonce)
- `scripts/` — preflight, seed, dev supervisor, Mission Control CLI (`scripts/mc.ts`) ·
  `tests/` — API suite · `mini-services/chat-service`
- `project-state/state.json` — Mission Control state (git-persisted, zod-validated; mutated
  only by `scripts/mc.ts`; read-only API: GET /api/mission-control)
- `docs/` — knowledge base (R27 consolidation, ADR-004): PROJECT (product),
  ARCHITECTURE (system), CONSTITUTION, CONVENTIONS, ROADMAP (priorities + open-items
  register), PROGRESS (live ledger + work items), DECISIONS (index), EVIDENCE
  (traceability + baselines + ops protocol), ADRs, archive

## Documentation routing (read only what you need)

- Rules, workflow, Definition of Done, precedence → `docs/CONSTITUTION.md`
- Product vision, users, requirements → `docs/PROJECT.md`
- System architecture, security model, deployment, trade-offs → `docs/ARCHITECTURE.md`
- Setup, commands, demo accounts → `README.md`
- Code patterns to replicate → `docs/CONVENTIONS.md`
- Current round plan & status, work items (BACKLOG→READY→IN_PROGRESS→IN_REVIEW→VERIFIED→DONE)
  → `docs/PROGRESS.md` (closed rounds archive to `docs/archive/rounds/`)
- Live project status (milestones, blockers, release gates, next action) → `bun scripts/mc.ts
  show` or GET /api/mission-control; record gate/review evidence with `scripts/mc.ts verify`,
  run `scripts/mc.ts reconcile` at round boundaries (ADR-003)
- Priorities, milestones, open items, blocked register, deferred → `docs/ROADMAP.md`
  (absorbed the former backlog at R27 — ADR-004)
- Rule traceability, measured baselines, environmental hazards (OOM re-run protocol) →
  `docs/EVIDENCE.md`
- Decision index → `docs/DECISIONS.md` · full ADRs → `docs/adr/`
- Shipped history → `CHANGELOG.md` · audit/ledger history → `docs/archive/`
- Adding a feature → skill `.agents/skills/create-feature/SKILL.md`
- Temporary task notes → `CONTEXT.md` (git-ignored)

## Boundaries

**Always** — replicate the nearest existing pattern first (`docs/CONVENTIONS.md`); run
`bun run verify` (static + convention gate) and the relevant `bun run test` slice; report
actual output verbatim; keep changes minimal and consistent; no drive-by refactors.

**Ask First** (explicit approval) — schema changes (`db:push` is destructive-capable); new
dependencies; public API wire contract; auth/CSP/security config; `package.json` scripts;
`scripts/preflight.ts`, `scripts/dev-supervisor.sh` (boot contract); any
breaking change.

**Never** — commit or print secrets (`.env` is git-ignored); delete/weaken tests or skip
failing gates; claim unperformed verification; destructive ops on `db/custom.db` (`db:reset`,
`rm`) without approval; hand-edit `src/components/ui/**` (shadcn) or commit generated artifacts.

## Environment facts

- :3000 is supervisor-owned (start/stop via `bun run dev`); :3100 E2E; :3003 chat; :32xx/:33xx scratch.
- Demo accounts are seeded and dev-only (README "Demo accounts").
- Agent-spawned background processes may be reaped between commands; long-lived servers must run
  via `bun run dev` or inside a single command.
