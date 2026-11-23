# ADR-002: Operating-system reconciliation (five pillars, knowledge base, review ladder)

- Status: Accepted
- Date: 2026-11-15
- Supersedes parts of: ADR-001 (structure only; rule IDs and the gate are preserved)

## Context

ADR-001 implemented the engineering constitution against the original mandate (eight
philosophies, nine-phase workflow, ledger vocabulary `docs/tasks.md`). A revised master
mandate then specified: five **consolidated** pillars ("not separate bureaucratic
frameworks"), a ten-phase workflow with an explicit BASELINE phase, a named knowledge base
(`AGENTS.md` + `docs/PROJECT.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`,
`docs/PROGRESS.md`, `docs/DECISIONS.md`), a work-item pipeline (BACKLOG → READY →
IN_PROGRESS → IN_REVIEW → VERIFIED → DONE, plus BLOCKED), a mandatory builder–reviewer
workflow with verdicts PASS / PASS WITH WARNINGS / REJECT and a three-correction-cycle cap,
and outcome verification against a baseline. Separately, DISCOVER found live failures
unrelated to documentation: the dev server crash-looped (untracked `src/middleware.ts`
conflicts fatally with `proxy.ts` in Next 16), `/robots.txt` 500ed (untracked
`public/robots.txt` conflicts with `src/app/robots.ts`), and `bun run verify` exited 2
(untracked scaffold remnants importing dependencies removed in R12).

## Decision

1. **Regroup, don't rebuild**: constitution v1.1 nests the eight articles under the five
   pillars; every C-* rule ID stays stable (the gate and ledgers R13–R16 cite them).
2. **Workflow**: BASELINE inserted after DISCOVER (pre-change gate results become the
   comparison target for VERIFY). Work-item pipeline defined in §1 and applied in
   `docs/PROGRESS.md`; round-ledger phase vocabulary unchanged.
3. **Knowledge base**: NEW `docs/PROJECT.md` (product), `docs/ARCHITECTURE.md` (system —
   moved from README, which is slimmed to run/setup), `docs/PROGRESS.md` (renamed from
   `docs/tasks.md`; adds project-status + work-item tables), `docs/DECISIONS.md` (decision
   index; full ADRs stay in `docs/adr/`). `docs/roadmap.md` → `docs/ROADMAP.md`.
   Stale root duplicates preserved verbatim under `docs/archive/legacy-root/`.
4. **Review ladder**: C-G3 adopts PASS / PASS WITH WARNINGS / REJECT with the 3-cycle cap
   and escalation; historical verdicts in R12–R16 ledgers stand as the documented
   equivalent.
5. **Gate scope**: `scripts/check-conventions.ts` ROUTING_SOURCES gains PROJECT,
   ARCHITECTURE, DECISIONS, ROADMAP, PROGRESS, and baselines.md (baselines added after the
   R17 review caught stale pointers there — the exact class C-X1 exists to prevent) —
   rule logic unchanged.

## Consequences

- One authoritative constitution; routing docs point to scoped knowledge-base files; no
  duplicated rule text. Doc-path integrity now guards the whole knowledge base.
- R17 also removed 28 untracked dead remnants (evidence per file in the R17 ledger) —
  this restored the green baseline rather than weakening any control.
- `docs/PROGRESS.md` is the single live ledger; `docs/backlog.md` dispositions map onto the
  work-item pipeline (Implemented → DONE, Identified → BACKLOG/READY, Blocked → BLOCKED,
  Deferred → parked with rationale).
- Constitution-change control followed §6 (this ADR + ledger record); gate changes were
  authorized by the implementing mandate and are limited to the routing-source list.

## Verification

- Post-repair baseline: `verify` EXIT=0 (225 tracked files), tests 116/116 (1463 assertions),
  `GET / → 200`, `/robots.txt` 200, CSP ×1 — evidence in `docs/PROGRESS.md` (R17, BASELINE +
  TEST phases) and re-run by the independent reviewer.
