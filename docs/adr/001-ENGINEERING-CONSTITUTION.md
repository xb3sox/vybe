# ADR-001: Engineering constitution with automated convention gate

- Status: Accepted
- Date: 2026-11-15

## Context

Rules for agents working in this repo were real but scattered: boundaries in `AGENTS.md`,
patterns in `docs/CONVENTIONS.md`, security facts in `README.md`, deferrals in
`docs/backlog.md`. Several binding rules had no automated enforcement and depended on agent
discipline alone: the elevation policy (shadow ban, reconciled R14→R15), the relative-origin
gateway contract, secret hygiene, and doc-path integrity (docs drift class, R15). A master
mandate required a project-specific, enforceable AI engineering operating system — not a
proposal — integrated into the existing workflow while preserving the working application.

## Decision

1. `docs/CONSTITUTION.md` is the single rule authority (eight philosophies + cross-cutting
   controls + mandatory workflow + DoD), sitting above `AGENTS.md` in precedence and linking
   to scoped docs instead of duplicating them.
2. `scripts/check-conventions.ts` (zero dependencies, Bun) enforces what can be enforced
   mechanically: elevation policy in `src/components/vybe/**` + `src/app/**`, relative
   runtime origins, secret patterns over tracked files, emoji-free runtime surfaces, and
   doc-path existence for routing docs.
3. The `verify` gate chain becomes `tsc --noEmit && lint && audit:conventions`, so the
   convention gate runs on every verification, not by memory. Standalone: `bun run audit:conventions`.

## Consequences

- Rules that were advisory (elevation, origins, secrets, doc paths) now fail the gate —
  violations surface immediately, drift gets caught in-round.
- `verify` gains a sub-second check; the chain stays under its previous cost profile.
- The gate itself is maintained code: false positives are bugs in the gate, fixed there, not
  bypassed. Rule changes follow constitution §6 (ADR + ledger).
- Ask-First items touched by this decision (`package.json` scripts, boot-adjacent tooling)
  were explicitly authorized by the implementing mandate and are recorded in the Round 16
  ledger (`docs/tasks.md`).
