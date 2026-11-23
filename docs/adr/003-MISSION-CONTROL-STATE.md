# ADR-003: Mission Control — git-persisted project state, read-only API, CLI writer

- Status: Accepted
- Date: 2026-11-15
- Round: R18 (`docs/PROGRESS.md` R18 ledger; plan: `docs/archive/rounds/R18.md`)

## Context

The Round 18 mandate requires a persistent, always-current control center (floating widget +
side panel) that answers WHERE ARE WE / WHAT IS BLOCKING US / WHAT REMAINS / WHAT HAPPENS
NEXT from real, evidence-backed state — plus independent verification records, blocker
intelligence, release gates, regression detection, and persistence across agent sessions and
application restarts. Conversation memory must not be the source of truth, and the state must
be updatable by agents as part of the existing constitution workflow.

The repository already has a product database (Prisma 6 + SQLite) whose lifecycle is
routinely destructive: `db:push --accept-data-loss`, seed wipes, and a test-DB harness that
deletes/regenerates `db/test.db` on every suite run. Schema changes are Ask-First
(C-W2/AGENTS.md).

## Decision

1. **State lives in git, not in the product DB**: `project-state/state.json` — a single
   schema-validated JSON document (zod `strictObject`, closed enums, `version` literal).
   Git provides persistence across restarts, a diffable audit trail, and zero new
   dependencies. Mixing meta-state into the product DB would create a destructive
   interaction (reseed/db:push could wipe project history) and would require an
   Ask-First schema migration for no integrity gain at this scale.
2. **Single writer**: `scripts/mc.ts` (agent CLI; `--file` override for safe probing) is the
   only sanctioned mutation path. It enforces transitions (VERIFIED requires a FRESH PASS
   verification record), appends a history entry on every mutation, and writes atomically
   (tmp + rename). The UI and the API are read-only.
3. **Read-only API**: `GET /api/mission-control` (force-dynamic) serves
   `{ state, computed }` through the standard `ok()/handleError()` envelope. No auth — the
   content is repo meta-documentation (statuses, gate states, evidence refs); no secrets, no
   PII (C-SEC7 equivalent discipline). Writes over HTTP are deliberately not offered.
4. **Freshness is computed, never permanent**: every verification record carries the commit
   it was verified at; a record is FRESH iff `commit === HEAD` and it is at most 14 days
   old. Advancing HEAD automatically demotes evidence (old evidence never stays valid just
   because it once passed — mandate §4). Per-record `checkedWhat` scoping (content-based
   staleness) is recorded as a backlog candidate, not silently assumed.
5. **Regression detection**: `mc.ts reconcile` re-runs `bun run verify` (and `bun run test`
   with `--with-tests`); on gate failure it reopens affected VERIFIED milestones
   (→ IN_PROGRESS) and auto-creates a CRITICAL, production-blocking `REG-*` blocker, which
   wins next-best-action precedence. History keeps the audit trail.
6. **Release governance**: readiness is `ready` ONLY when every mandatory release gate is
   PASS and `humanReleaseApproval` is GRANTED (`mc.ts set-approval` prints an explicit
   human-approval boundary warning). UNVERIFIED/FAIL/NOT_APPLICABLE mandatory gates block
   readiness — unknown is never treated as passed.

## Workflow integration (no new process)

- Work items: `docs/PROGRESS.md` pipeline stays the planning source of truth; Mission
  Control mirrors verified outcomes (milestones) rather than replacing the pipeline.
- Agents update state at meaningful actions: `mc.ts verify` after a gate/review run,
  `mc.ts reconcile` at round boundaries, `mc.ts add-blocker/resolve-blocker` when blockers
  change. AGENTS.md routing points to the CLI.
- The convention gate (C-X1) does not guard `project-state/` paths (not a routing source);
  the state file is instead guarded by the zod schema on every read (fail-closed).

## Consequences

- Positive: restart/session persistence via git; every status change auditable in git
  history and the state's own history array; no schema migration; UI needs no write auth.
- Costs: JSON file grows with history (mitigation: archive rounds of history with the round
  ledger when it gets large — same protocol as ledgers); concurrent CLI writers could race
  (accepted: single-agent, single-machine context; atomic rename keeps the file
  well-formed); the 14-day/commit freshness rule is coarse (content-based scoping is the
  recorded backlog candidate).
- Honest limits: in-session production build stays sandbox-forbidden (C-REL3 exception), so
  release gates G-INFRA/G-DEPLOY/G-MON/G-BACKUP/G-PERF remain UNVERIFIED and readiness is
  correctly NOT READY; the skills-research step of the mandate could not fetch
  `vercel-labs/skills` from this sandbox (network egress blocked, two timeout proofs) —
  recorded in the R18 ledger, not silently skipped.
