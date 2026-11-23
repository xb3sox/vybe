---
name: create-feature
description: Implement a feature end-to-end in this VYBE repository (API route, UI view or component, schema change, or cross-cutting behavior) following established conventions. Use when adding or extending any user-visible capability or backend endpoint.
compatibility: Requires Bun, Next.js 16, Prisma 6 + SQLite, and a configured .env (DATABASE_URL, AUTH_SECRET).
---

# create-feature

Workflow: inspect → plan → implement → test → report. Read the referenced docs instead of guessing.

## 1. Inspect

- Read `AGENTS.md` (boundaries) and `docs/CONVENTIONS.md` (patterns) first.
- Open the nearest analog and replicate it: endpoint → `src/app/api/bookings/route.ts`;
  view → `src/components/vybe/views/*.tsx`; shared logic → `src/lib/`.
- Check `prisma/schema.prisma` for an existing model/field before adding one.
- Record goal, acceptance criteria, and target files in `CONTEXT.md`.

## 2. Plan

- Define the wire contract first: paths, DTO shapes, status codes, auth requirements.
- Prefer extending existing models; money columns are `*Cents`.
- List every file to touch. Get approval for Ask-First items (see `AGENTS.md`).

## 3. Implement

- Follow `docs/CONVENTIONS.md` "API route pattern" exactly (zod → authorize → ok/fail →
  rate limit → cents math → concurrency rules).
- Frontend: views in `src/components/vybe/views/` wired in `VybeApp.tsx`; state via
  `src/lib/store.ts`; fetches via `src/lib/api.ts`; primitives from `src/components/ui/`.

## 4. Test

- Extend `tests/api.test.ts` for every new/changed endpoint (orchestrator handles setup).
- Run `bun run test` (full suite green) then `bun run verify`.

## 5. Report

- Files changed, commands run, actual results verbatim; deferred work explicit.
- Never claim verification you did not run.

## Acceptance criteria

- [ ] Matches `docs/CONVENTIONS.md`; no duplicate helpers where `api-helpers.ts` covers it
- [ ] New/changed endpoints covered in `tests/api.test.ts`
- [ ] `bun run verify` → 0 errors; `bun run test` → full suite pass
- [ ] Wire contract matches the plan; Ask-First items approved before implementation
- [ ] Honest report with real outputs and deferred items

## Definition of done

Approved scope implemented, both gates green, docs touched only where behavior changed,
results reported with evidence.
