# AGENTS.md

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root — prefer `apps/web/node_modules/next/dist/docs/` or the workspace hoist) before writing any Next.js code. Heed deprecation notices.

This block is written for Next.js 16.4. Verify patterns against bundled docs when upgrading.

<!-- END:nextjs-agent-rules -->

Guide for AI agents working on the Turbostarter monorepo.

## Agent rules

**DO:**

- Read existing files before editing; understand imports and structure first
- Keep diffs minimal and scoped to the request
- Use `pnpm --filter <pkg>` for package-specific commands
- Use `pnpm with-env` for commands needing environment variables
- Add dependencies via `pnpm add -F <pkg>` in the appropriate package
- Follow existing code style, naming, and file layout
- Use explicit types; prefer `interface` over `type` for objects
- Use Zod for validation
- Check `packages/*` for shared helpers before duplicating logic
- Import from package entry points (`@workspace/ui-web`, not deep paths)

**DON'T:**

- Commit, push, or modify git state unless explicitly asked (working an `agent` issue below counts as asked; Vybe: see Autonomy)
- Run destructive commands (`reset --hard`, force-push) without permission
- Invent ad-hoc scripts; use repo commands from the table below
- Reformat unrelated code or make drive-by changes
- Delete or rewrite unrelated code
- Use `any` or unsafe type casts
- Use enums (prefer maps/objects)
- Use classes (prefer functions)

## Agent workflow

GitHub is the source of truth: issues hold the goal, **Done when** (measurable) and dependencies (blocked-by); this repo's Project board (`gh repo view --json projectsV2`) holds priority and status. The owner picks: board order plus the `agent` label means ready.

1. **Start clean**: remove your worktrees whose PR is merged or closed (clean ones only); `gh pr update-branch` your open auto-merge PRs that are behind. If the base branch's CI is red, fix that first.
2. **Pick**: the issue number you were given, else `gh issue list -l agent --search "no:assignee -is:blocked -label:blocked -label:human sort:created-asc" --limit 1`. Skip it if it has a linked open PR. No **Done when** list (or Acceptance / Definition of done) → comment what is missing, label `blocked`, pick the next. None → stop.
3. **Claim**: `gh issue edit <n> --add-assignee @me`; board Status → `Building`.
4. **Build**: `git worktree add` from `origin/main`, branch `<type>/<n>-<slug>`. CodeGraph before reading files. Failing test first, then the smallest change that meets every Done-when item. Subagents only for wide search or independent review.
5. **Verify**: `pnpm format && pnpm lint && pnpm typecheck && pnpm test && pnpm audit:deps` (an advisory your change did not add: note it in the PR, fix it in its own issue). UI: browser screenshot, clean console, axe. Sensitive paths: `security-and-hardening` review. Touched pages: Lighthouse. Architecture: core `code-reviewer` + lint.
6. **Review**: the other vendor reviews (`codex review --base origin/main` if Claude built it; core `code-reviewer` if Codex did), asked for real bugs only, not style. Fix confirmed findings.
7. **PR**: `Closes #<n>`, gate output, screenshots, Done-when checklist; board → `Review`. Then `gh pr merge --auto --squash`; GitHub merges when required checks pass.
8. **Sensitive** (auth, db/migrations, billing, tenancy, data deletion, CI/workflows, dependencies, deploy): label the PR `human`, no auto-merge; the owner merges. Exception: a security patch (a pnpm override or upgrade bounded to the vulnerable major, e.g. `"ws@>=8 <8.23.0": ^8.23.1`, with only the matching lockfile change) may auto-merge once `pnpm audit:deps`, every required check and the review are green. Production releases need the owner's approval on the `Production` environment.
9. **Feedback**: fix CI failures and review comments on the same branch. Before each retry, comment what failed and what you will change. Max **2 retries** per problem, then label the issue `blocked` (or `human` for owner-only work), comment what is needed, unassign, stop.
10. **Record**: progress as issue comments, review output in the PR (no loose files), decisions as ADRs. Never claim done without evidence.
11. **Learn**: a mistake seen a second time becomes a lint rule, test or CI step in the same PR.

No paid-API fallback; tests and CI never call real paid providers.

## Where to look first

| Task            | Start here                                       |
| --------------- | ------------------------------------------------ |
| Auth logic      | `packages/auth/` → then app-specific usage       |
| API endpoints   | `packages/api/src/modules/`                      |
| Database schema | `packages/db/src/schema/`                        |
| UI components   | `packages/ui/web/` or `packages/ui/mobile/`      |
| Billing         | `packages/billing/{shared,web,mobile}/`          |
| Feature flags   | `packages/flags/` → `flags-web` / `flags-mobile` |
| Translations    | `packages/i18n/src/translations/`                |
| Email templates | `packages/email/src/templates/`                  |
| Web pages       | `apps/web/src/app/[locale]/`                     |
| Mobile screens  | `apps/mobile/src/app/`                           |

## Project structure

```
apps/
  web/         Next.js App Router (src/app/[locale]/{(site),auth,admin})
  mobile/      Expo Router — PARKED: kept in the tree, excluded from dev/build/lint/test

packages/
  api/         @workspace/api       Hono modules (admin,ai,auth,billing,organization,storage)
  auth/        @workspace/auth      Better Auth server + clients (src/client/{web,mobile}.ts)
  billing/     @workspace/billing   Shared + web (Stripe,LemonSqueezy,Polar) + mobile (RevenueCat,Superwall)
  flags/       @workspace/flags     OpenFeature helpers + flags-web / flags-mobile
  cms/         @workspace/cms       MDX content (blog, legal)
  db/          @workspace/db        Drizzle schema, migrations, scripts
  email/       @workspace/email     React Email templates + providers
  i18n/        @workspace/i18n      Translations + server/client utils
  shared/      @workspace/shared    Constants, schema, logger, hooks, utils
  storage/     @workspace/storage   S3 storage providers
  analytics/   @workspace/analytics[-web|-mobile]
  monitoring/  @workspace/monitoring[-web|-mobile]
  ui/          @workspace/ui[-web|-mobile]

tooling/       oxfmt, oxlint, typescript, vitest, github, scripts
```

## Commands

| Task               | Command                                                    |
| ------------------ | ---------------------------------------------------------- |
| Install deps       | `pnpm install`                                             |
| Dev (all/specific) | `pnpm dev` / `pnpm --filter <app> dev`                     |
| Build              | `pnpm build` / `pnpm --filter <app> build`                 |
| Mobile run         | `pnpm --filter mobile ios` / `android`                     |
| Lint/Format        | `pnpm lint` / `pnpm format`                                |
| Fix lint/format    | `pnpm lint:fix` / `pnpm format:fix`                        |
| Test               | `pnpm test`                                                |
| Clean              | `pnpm clean`                                               |
| Services           | `pnpm services:setup` / `services:start` / `services:stop` |
| DB create/migrate  | `pnpm db:create` / `pnpm db:migrate`                       |
| DB generate / seed | `pnpm db:generate --name <name>` / `pnpm db:seed`          |
| Gate               | `pnpm gate`                                                |
| DB studio          | `pnpm with-env pnpm -F @workspace/db db:studio`            |

Environment: create `.env.local` at repo root with `DATABASE_URL`, `PRODUCT_NAME`, `URL`, `DEFAULT_LOCALE`.

## Code conventions

- TypeScript: functional, declarative; no classes
- Naming: `isLoading`, `hasError`, `handleClick`
- File layout: exported component → subcomponents → helpers → types
- Error handling: guard clauses, early returns
- JSX: declarative, minimal curly braces
- Commits: Conventional Commits

## App-specific

**Web:** RSC by default; `use client` only when needed; `Suspense` for client components; `nuqs` for URL state; `@workspace/ui-web`. Next.js 16.4: `proxy.ts` (not middleware); error boundaries use `retry` (not `reset`); TypeScript 7 via project-local `tsc`; locale via `next/root-params` (`~/lib/i18n`).

**Mobile:** SafeAreaProvider; minimize hooks; memoize; `expo-image`; `@workspace/ui-mobile`. To run or check the app, use `npx @expo/agent-cli` from `apps/mobile` (`status`, `dev`, `smoke`) instead of raw Expo/EAS CLI; it is experimental and falls back to Expo CLI. `expo start` also prints an Expo Device Hub link for driving simulators/emulators from the browser.

## Troubleshooting

| Issue            | Fix                                          |
| ---------------- | -------------------------------------------- |
| Version mismatch | Check `package.json#packageManager`          |
| Services refused | `pnpm services:start`, verify Docker running |
| Env not loaded   | Create `.env` at root; use `pnpm with-env`   |
| Module issues    | `pnpm clean && pnpm install`                 |

---

## Vybe

> This section overrides anything above it when the two disagree.

### Product

Vybe is an experiences marketplace for **Saudi Arabia + the Gulf**, **Arabic-first** with an English mirror.
Guests discover and book experiences, hosts list and earn, admins moderate; plus communities and chat.
Culturally appropriate content only (no alcohol, no nightlife). Money is SAR.

### Talking to the owner

Ultra short. Clear. Simple words. Emojis welcome ✅. Lead with the result, then what is left. No walls of text.

### Autonomy

- Work on branch `v2` (or a branch cut from it) and land changes through a **PR into `v2`**. Never touch `main`. In Agent workflow, read `origin/main` as `origin/v2`. Board: GitHub Project #17 "Vybe".
- Schema, dependency and auth changes are sensitive: label the PR `human`; the owner merges it (Agent workflow, step 7). Commit with Conventional Commits.
- Verify step for Vybe: `pnpm gate` and `pnpm --filter web build` (The gate, below).
- The repo is **private** and contains licensed TurboStarter code: never publish it, never make anything public.
- **Never weaken a test or a gate to get green.** If something cannot be done, say so plainly in the PR.
- No secrets in git. `.env.local` files stay untracked.

### Who owns what

Stay inside the folders of your feature. Everything else is shared: change it only when you must, in a small separate commit.

| Feature          | Routes (`apps/web/src/app/[locale]/…`)                     | Web module (`apps/web/src/modules/`) | API module (`packages/api/src/modules/`) | i18n namespace               |
| ---------------- | ---------------------------------------------------------- | ------------------------------------ | ---------------------------------------- | ---------------------------- |
| Discover         | `(site)/page.tsx`, `(site)/experiences/**`                 | `home`, `experiences`                | `experiences`                            | `home`, `experiences`        |
| Booking + trips  | `(site)/(protected)/trips/**`                              | `bookings`                           | `bookings`, `payments`                   | `bookings`                   |
| Reviews          | (inside experience + trips pages)                          | `reviews`                            | `reviews`                                | `reviews`                    |
| Wishlist         | `(site)/(protected)/wishlist/**`                           | `wishlist`                           | `wishlist`                               | `wishlist`                   |
| Communities      | `(site)/communities/**`                                    | `communities`                        | `communities`                            | `communities`                |
| Messages         | `(site)/(protected)/messages/**`                           | `messages`                           | `messages`                               | `messages`                   |
| Notifications    | (header bell)                                              | `notifications`                      | `notifications`                          | `notifications`              |
| Profile          | `(site)/profile/**`                                        | `profile`                            | `profile`                                | `profile`                    |
| Account settings | `(site)/(protected)/account/**`                            | `user`, `auth` (kit)                 | `user`, `auth` (kit)                     | `auth`                       |
| Host             | `(site)/host/**`, `(site)/become-a-host`                   | `host`                               | `host`, `payouts`, `uploads`             | `host`                       |
| Admin            | `admin/**`                                                 | `moderation` (+ kit `admin`)         | `moderation` (+ kit `admin`)             | `moderation` (+ kit `admin`) |
| Static pages     | `(site)/how-it-works`, `trust`, `help`, `legal`, `contact` | `pages`                              | —                                        | `pages`, `help`              |

Shared (foundation-owned): `packages/db/src/schema/*`, `packages/auth`, `packages/api/src/{index,middleware}.ts`,
`packages/i18n/src/{config.ts,translations/*/index.ts,translations/*/shell.json}`, `packages/shared/src/constants/marketplace.ts`,
`apps/web/src/modules/common/**`, `apps/web/src/config/paths.ts`, `apps/web/src/lib/**`, root config files.

### How to add things

- **API route**: edit `packages/api/src/modules/<feature>/router.ts` (already registered at `/api/<feature>` in `packages/api/src/index.ts`).
  Chain the guards from `packages/api/src/middleware.ts`:
  `requireUser` (signed in + active, fresh DB read) → `requireVerified` (every money/social write) → `requireRole("HOST" | "ADMIN")` (admins pass both), plus `validate("json", zodSchema)`.
  Every admin mutation writes an `admin_audit_log` row in the same transaction.
- **Page guards (UX only, the API is the real gate)**: `requireSession()` / `requireRole([...])` from `~/lib/auth/guards`. Routes under `(site)/(protected)` already require a session; `(site)/host` requires HOST/ADMIN; `admin` requires ADMIN.
- **Translations**: add keys to `packages/i18n/src/translations/en/<feature>.json` **and** `ar/<feature>.json` (same keys — `pnpm lint:i18n` fails otherwise). Always use namespaced keys: `t("bookings:trips.title")`, `useTranslation("bookings")`, `getTranslation({ ns: "bookings" })` from `~/lib/i18n`. A new namespace must be registered in `config.ts` and both `index.ts` files.
- **Paths**: never hard-code hrefs — use `pathsConfig` from `~/config/paths`.
- **Formatting**: `formatMoney`, `formatNumber`, `formatDate`, `formatTime`, `formatDateTime` from `@workspace/i18n`. Times are shown in the `timezone` of the listing (default `Asia/Riyadh`).
- **Enums / business constants**: `@workspace/shared/constants` (`BookingStatus`, `UserRole`, `SERVICE_FEE_BPS`, …). No TypeScript `enum`s.

### Database

- Foundation schema lives in `packages/db/src/schema/` (one file per domain). After the foundation, **do not edit those files**:
  put new tables/columns in a new file `packages/db/src/schema/<feature>-ext.ts`, export it from `schema/index.ts`, then run
  `pnpm db:generate --name <feature>_<change>` to create **your own migration**. Never edit an existing migration.
- `packages/db/src/schema/auth.ts` is hand-maintained (do not run the Better Auth CLI generator). New `user` columns must also be declared in `user.additionalFields` in `packages/auth/src/server.ts`.
- **Money is integer halalas** (1 SAR = 100) in columns named `*_halalas`, with a `currency` column (default `SAR`) and non-negative CHECKs. Never floats, never decimal SAR in the database or on the wire.
- Financial foreign keys are `ON DELETE RESTRICT`; `money_movement` is append-only (a trigger rejects UPDATE/DELETE). Archive or tombstone instead of deleting.
- Change seats with atomic deltas (`seats_left = seats_left - n`) and let the CHECK reject overselling; use `version` columns for conditional writes; lock `host_balance` before reserving a payout; use `idempotency_key (actor_id, operation, key)` for retried mutations.
- Listing images are first-party upload keys only — never remote URLs. No image → render the designed placeholder.

### Your own port and database

Each parallel agent works in its own worktree with its own `.env.local` files:

- **Port**: `3200` is the foundation. Take `3201`–`3299`; set `PORT` and `URL` in the root `.env.local` (port `3000` belongs to the legacy app — never use it).
- **Database**: `vybe_<name>` on the shared Postgres (`localhost:5432`). Set `DATABASE_URL=…/vybe_<name>`, then
  `pnpm db:create && pnpm db:migrate && pnpm db:seed` (the seed wipes the DB: it needs `VYBE_ALLOW_SEED=1` in the root
  `.env.local`, and refuses production, non-`vybe*` names and non-localhost hosts).
- **Integration tests**: `createTestDatabase("<suffix>")` from `@workspace/db/testing` gives each test file its own empty, migrated database (`<your db>_test_<suffix>`). Example: `packages/api/src/test/foundation.integration.test.ts`.
- The machine is short on RAM: run **one** heavy command at a time (install, build, typecheck, lint, dev server) and stop dev servers when done. Do not touch Docker containers you did not start.
  If a command dies with "out of memory", wait and retry — it is the machine, not your change. `NEXT_BUILD_CPUS=2` (root `.env.local`) caps build workers; `next dev` is the hungriest, so prefer `pnpm --filter web build && pnpm --filter web start` to check pages.

### UI rules

- **Every user-facing string is translated in `ar` and `en`.** Review each screen in Arabic first.
- **Logical CSS only** so layouts mirror in RTL: `ms-/me-/ps-/pe-/start-/end-/text-start/text-end`. `pnpm lint:rtl` fails on `ml-/mr-/pl-/pr-/left-/right-/text-left/text-right` in `apps/web`.
- Server components by default; build on `@workspace/ui-web`; mobile-first (the bottom tab bar is the mobile nav).
- **No file over 400 lines.** Split by responsibility.

### The gate

```bash
pnpm gate                 # typecheck + lint (oxlint, RTL, i18n parity) + tests + prod dependency audit
pnpm --filter web build   # must also pass before a PR
```

Both must be green before you open a PR.
