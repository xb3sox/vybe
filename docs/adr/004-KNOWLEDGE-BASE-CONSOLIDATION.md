# ADR-004: Knowledge-base consolidation to essential-core docs

- Status: Accepted
- Date: 2026-11-17

## Context

The user mandate for R27 (verbatim): "continue consolidate and using essentiual and core docs
instead of using duplicate and many docs for same purpose." It continues the R26-W3 first pass
(one canonical docs home; `docs/plans/` removed) toward an essential-core set. The audit that
motivated it: `docs/` had accumulated 13 living docs with same-purpose overlap —
UX-RESEARCH/DESIGN-DECISIONS/IMPLEMENTATION-PLAN (closed-round artifacts of the shipped
R20/R21 redesign), traceability + baselines (two constitution-evidence meta-docs), and a
backlog/ROADMAP pair tracking the same open/blocked/deferred items; PROGRESS.md carried the
closed R19/R20/R22 full ledgers inline despite the documented archive protocol; four living
docs claimed "34 API routes" against a measured 39 (numeric drift, the R16 hazard class).
Constraints: archives preserve content verbatim (never deleted, never edited); ADRs and
archived ledgers are historical records (references stay as written); `project-state/state.json`
is single-writer (`scripts/mc.ts`); the C-X1 doc-path gate in `scripts/check-conventions.ts`
must keep passing — and its ROUTING_SOURCES list names the living routing docs explicitly.

## Decision

`docs/` is consolidated to exactly eight living docs, each with exactly one purpose:
PROJECT (product), ARCHITECTURE (system), constitution (rules/workflow/DoD), conventions (code
patterns), ROADMAP (priorities + open-items register + blocked + deferred), PROGRESS (live
round ledger + work-item pipeline + condensed closed-round index), DECISIONS (decision index;
full records in `docs/adr/`), evidence (rule traceability + measured baselines + environmental
operating protocol). Root keeps the four entry docs (README, AGENTS, CLAUDE, CHANGELOG —
append-only history). Concretely, at R27:

1. Round artifacts archived verbatim (git mv + archive header, zero content edits):
   `UX-RESEARCH/DESIGN-DECISIONS/IMPLEMENTATION-PLAN` → `docs/archive/rounds/R20.md`;
   the backlog register → `docs/archive/BACKLOG-THROUGH-R26.md` (closed).
2. The backlog's live content was absorbed: actionable open items, Blocked register, and
   deferred items → `docs/ROADMAP.md`; the OOM re-run protocol and durable-evidence
   practice → `docs/EVIDENCE.md`; the DS-5 mobile-stacking contract → `docs/CONVENTIONS.md`.
3. `traceability.md` + `baselines.md` merged into one `docs/EVIDENCE.md`, numbers refreshed
   with embedded reproduction commands (the refresh caught the 34→39 route drift).
4. Closed round ledgers extracted byte-verbatim from PROGRESS.md into
   `docs/archive/rounds/R19.md`, `R20.md`, `R22.md`; the R26 W3
   follow-through appended as a dated addendum to `R26.md`.
5. Every living reference re-pointed across AGENTS/CLAUDE pointers, constitution (§1,
   C-W3, C-F2, C-O1/O2, C-ACC3, §4 DoD), README, DECISIONS, PROJECT, ROADMAP, PROGRESS,
   `src/lib/mission-control/state.ts` fallback text, and five marketing-component comments.
6. `scripts/check-conventions.ts` ROUTING_SOURCES re-pointed: `docs/baselines.md` →
   `docs/EVIDENCE.md`; `docs/backlog.md` dropped because its live content now lives in
   ROADMAP.md and EVIDENCE.md (both already scanned). Gate-affecting tooling change,
   executed under the user's explicit mandate: coverage is preserved or increased (the
   former traceability content itself became a scanned routing source); no rule weakened.

New documentation needs a reason none of the eight homes can carry before a ninth living doc
is created; round-specific artifacts go straight to `docs/archive/rounds/` instead.

## Consequences

- Easier: routing (AGENTS.md maps 8 homes), onboarding, and drift control — one doc per
  purpose; C-X1 scans a tighter, fully-current routing set; evidence numbers refreshed with
  reproduction commands.
- Locked in: the gate's routing-source list must track the eight homes (a future split/merge
  of a living doc requires updating ROUTING_SOURCES in the same change — a gate-affecting
  edit, Ask-First per constitution §6 unless explicitly user-mandated like this one).
- Known accepted gaps, disclosed in the R27 ledger: `project-state/state.json` carries one
  stale prose reference ("Ready backlog items in docs/backlog.md" — single-writer state, no
  CLI verb covers prose edits; left untouched); historical ADR-001/002 and archived ledgers
  keep their original `docs/backlog.md` mentions by design (records of their time; archives
  are not gate-scanned).
- A new ADR is required if the eight-home structure is ever re-split or re-merged
  (constitution §6).
