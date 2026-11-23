# VYBE conventions (observed practice, not aspiration)

Every rule cites a representative path. If code and this file conflict, code wins — then fix
this file. Rationale for non-obvious choices lives in `docs/ARCHITECTURE.md` and
`docs/archive/AUDITS.md`.

## Language & framework

- TypeScript 5 `strict: true`; `@/*` alias → `src/*`; runtime and package manager: Bun.
- Next.js 16 App Router; the UI is a single SPA at `/` (`src/app/page.tsx` →
  `src/components/vybe/VybeApp.tsx`); no per-page routes.

## Module organization

- `src/app/api/**/route.ts` — 43 REST endpoints; resource folders; `[id]` subroutes.
- `src/lib/` — `auth.ts` (JWT), `db.ts` (Prisma), `api-helpers.ts` (ok/fail/handleError/
  rateLimit/intParam/cents↔dollars), `constants.ts` (fee formulas), `serializers.ts` (DTOs),
  `store.ts` (zustand), `types.ts`. Check `api-helpers.ts` exports before writing new helpers.
- `src/components/ui/` — shadcn primitives, generated; never hand-edit.
- `mini-services/chat-service/` — separate Bun process (:3003), reached via
  `/?XTransformPort=3003`, never a direct port URL.

## API route pattern (strongest convention)

Representative: `src/app/api/bookings/route.ts`.

1. zod-parse body/params — never hand-rolled (`intParam()` for query ints).
2. Authorize via `requireUser` / `requireRole(...)` (`src/lib/auth.ts`) — the role check is
   the authority.
3. `ok(data)` on success; `fail(message, status)` on expected failure; throw
   `BookingError`/`PayoutError` for domain failures; unexpected → `handleError(e)`.
   Error shape is always `{ ok: false, error: string }`.
4. Rate-limit sensitive endpoints via `rateLimit()` + `clientIp()` (trust gated by `TRUST_PROXY`).
5. Money: integer cents internally (`constants.ts`), `centsToDollars` only at the wire;
   inputs are dollars validated to 2 decimals. No float math.
6. Concurrency: conditional SQL updates, idempotency keys, `BEGIN IMMEDIATE` for ledger
   writes — full rationale in `docs/ARCHITECTURE.md` "Booking concurrency design"; mirror `bookings/route.ts`.

## Naming, imports, formatting

- PascalCase component files; lowercase-kebab lib files; `*Cents` money columns.
- `@/...` imports; `"use client"` at the top of client files.
- No formatter; ESLint (`eslint.config.mjs`) is the only style gate — it deliberately relaxes
  many rules and ignores `tests/**`; do not "fix" those relaxations casually.

## Visual system

- Elevation is restrained (R15; hover lift retired by R49): custom cards carry no hover
  elevation at all — R49's hover-feedback policy is color/border/opacity transitions
  ≤ 200ms, one effect per surface, motion-reduce guarded on the card family. The one
  sanctioned static elevation is `.shadow-rest` (hero SearchBar only); Tailwind `shadow-*`
  utilities stay banned in
  `src/components/vybe/**` and `src/app/**`. Stock shadcn primitives
  (`src/components/ui/*`) keep library-default elevation (including `badge.tsx` and
  button.tsx's stock `shadow-xs` variants). Hand-edits to ui/ files require justification
  in the ledger; button.tsx's flame variant is a VYBE-owned customization whose glow
  shadow was removed in R14.
- Photo overlays follow the theme-token pattern (`bg-background/95 backdrop-blur border
  border-border/40 text-foreground`); volt accents always pair with `text-volt-ink`.

## Testing patterns

- Orchestrator `tests/run.ts` boots an isolated `next dev` on :3100 with a fresh seeded
  `db/test.db` and dedicated secrets; suite is `tests/api.test.ts` (Bun runner).
- Every new/changed endpoint gets tests there; the full suite stays green before reporting done.

## Mobile stacking contract (DS-5 — documentation note, kept)

- The experience booking bar assumes the MobileTabBar `h-14` with `pb-safe` INSIDE (footprint
  exactly 56px). If `viewportFit: "cover"` is ever added to the viewport meta, switch the bar
  to `bottom-14` (today's `calc(3.5rem+env)` would float). No viewportFit change has shipped.
  (Moved from the backlog register at R27; rule C-ACC3 cites this note.)
