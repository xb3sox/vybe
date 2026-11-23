# AUDITS — round audit archive (consolidated)

Consolidated verbatim from docs/archive/audit-round5.md and docs/archive/audit-round23.md (round docs ALL-CAPS pass).

## Round 5 audit

> Method: capability discovery + baseline (env · DB · tsc · lint · live probes) → full inventory →
> 5 parallel independent specialist agents (product/business · backend/API/DB · frontend/UX/design ·
> security/privacy · perf/reliability/testing), read-only with file:line evidence → lead-consolidated
> prioritized remediation (33 findings) → 30 minimal root-cause fixes across 24 files → 3 regression
> tests → full-suite re-run → browser E2E (guest booking journey, messaging, admin console, dark
> theme, 390px mobile, RTL) → independent fresh-eyes quality gate (all 30 fixes re-verified in
> source + static gates + live probes + budget math + regression greps) → gate conditions applied
> and re-verified (tsc 0 · lint 0 · 85/85).
> Status key: **[X] fixed+verified** · **[I] inspected-clean** · **[T] runtime-tested** ·
> **[D] documented/deferred with rationale** · **[B] blocked (environmental)**

### 0. Capability discovery & environmental baseline

- Tooling verified operational: bun, tsc, eslint, prisma, agent-browser (Playwright CLI), subagents, cron.
- **[X] ENV-1 (P1, recurring)** — sandbox reset had regenerated `.env` with only `DATABASE_URL`;
  `AUTH_SECRET` missing → 29/30 authenticated routes 500ing (HTML error pages) and the chat
  mini-service crash-looping (`AUTH_SECRET required`). Root-caused and made self-healing:
  new `scripts/preflight.ts` (fail-closed validation + auto-generation of AUTH_SECRET + placeholder
  rejection) wired into both `dev` and `start` scripts.
- **[X] ENV-2 (P0, recurring)** — live DB wiped to 0 users by the same reset; reseeded (15 users /
  21 experiences / 630 slots / 32 bookings); preflight now also detects an empty/unreachable DB at boot.
- **[X] ENV-3** — chat-service previously could never see the root `.env` when launched from its own
  directory; it now self-loads the root `.env` (inherited env always wins).
- **[B] ENV-4 (documented platform constraint)** — agent-spawned processes do not survive the
  sandbox's per-command session teardown (cgroup-based, survives nohup/setsid/disown; verified
  empirically including via a cron-agent experiment). Consequence: the dev server must be started
  by the container boot driver (as at deploy time) — `bun run dev` remains the documented entrypoint
  and `scripts/preflight.ts` guarantees boot-time correctness.

### 1. Inventory (coverage matrix — nothing silently skipped)

| Domain | Items | Status |
|---|---|---|
| API route files / handlers | 30 files / 60+ handlers | 30/30 inspected by 3 independent agents [I] + suite-tested [T] |
| Pages/views/components | 1 SPA shell + 7 views + 2 dashboards + 6 shared components + 46 shadcn/ui primitives | all inspected [I]; golden paths browser-tested [T] |
| DB models / indexes | 16 models, 24 indexes, 2 new columns (Experience.pausedBySuspension, User.hostRevokedByAdmin) | schema↔client↔live-DB parity verified [I] |
| Roles / permissions | GUEST / HOST / BUSINESS / ADMIN | RBAC re-swept across every [id] route (IDOR) [I] + tests [T] |
| Journeys | guest book→cancel→review · host create→payout · admin moderate · social/messaging | 85-test suite [T] + browser E2E [T] |
| Tests | 82 → **85 tests**, 951 → **1031 assertions** | green [T] |
| Integrations | socket.io chat service, Caddy gateway, next/image CDN | chat verified live [T]; gateway inspected [I] |
| Infra/config | middleware, instrumentation(+node split), preflight, seed, README, .env.example, Caddyfile | inspected + fixed + verified [I][X] |

### 2. Findings → fixes (all verified by the independent gate)

| Severity | Found | Fixed | Verification |
|---|---|---|---|
| **HIGH** | 2 — [R5-A-1] admin activate silently resurrected REJECTED listings to bookable APPROVED (overloaded `suspendedByAdmin` flag) · [R5-D-1] publicly-committed placeholder `AUTH_SECRET` in `.env.example` passed both boot guards (total auth bypass via forged JWT on a verbatim copy) | 2 — dedicated `pausedBySuspension` restore-marker column + activate keyed on it; preflight rejects known placeholders and regenerates | gate file-verified + new regression test (reject→suspend→activate stays REJECTED; control listing still restores) |
| **MEDIUM** | 10 — [R5-A-2/R5-B-1] host dashboard money stats from truncated slices (take:150/200) · [R5-D-2] preflight auto-TRUST_PROXY failed open on bare deployments · [R5-D-3] admin demote_host reversibility via self-service becomeHost · [R5-D-4] 7 unthrottled write surfaces (bookings PATCH, experiences PATCH, logout, 4 admin PATCHes) · [R5-C-1] every conversation switch remounted MessagesView (socket teardown + refetch thrash) · [R5-C-2] BookingModal rendered an empty body while loading · [R5-E-1] E2E run orphaned a chat-service child · [R5-E-2] chat graceful shutdown hung on live sockets · [R5-E-3] SQLite in DELETE-journal mode with 3 concurrent writers | 10 — exact aggregates from `payoutSums` + booking aggregates; TRUST_PROXY operator-set only; `hostRevokedByAdmin` gate + 403 + admin promote lifts; per-surface rate limits (all 429s carry Retry-After, verified 29/29); messages view keyed on name + stale-response guard; aria-busy skeleton; dedicated test chat port + argv-marker pkill; io.close + force-exit + listen-error exit; WAL enforced in db.ts + test boot | gate file-verified [I]; suite [T]; browser [T] |
| **LOW** | 18 — pagination tiebreakers · silent spot-restore no-op · wrong host deep-links (bookings + moderation) · payout message clamp · payout method free-text · admin overview opaque/mislabeled report previews · missing process rejection hooks · chat listen-error crash-loop · .zscripts orphan-on-stop · test cwd trap · stale README · seed drifts (fee-rate literal, past-slot occupancy, stale comment) · RTL Tier-2 leftovers (~12 sites) · autoscroll yank · sub-44px touch targets on money path · AuthModal blanket aria-invalid · Footer one-shot health check · misleading "0" stats on fetch error · admin mobile silent truncation | all 18 | gate file-verified [I] + suite [T] + browser [T] (RTL clip check: 0 clipped elements under dir=rtl; mobile 390px: 0 overflow elements) |
| **Deferred with rationale [D]** | [R5-A-4] self-pause booking mitigation (product decision — notify guests on host pause) · [R5-A-5] payout-request idempotency (recommendation) · [R5-A-7] host-share base (0.88×fee-inclusive total vs total−fee) — internally consistent today; changing the financial model is a product decision · [R5-A-9] report dedupe + reporter notifications · [R5-B-7] ms-precision message cursor · [R5-C-9] EmptyState heading level prop · [R5-C-10] dead useIsMobile hook · [R5-C-12] host payout table mobile cards · [R5-D-6] wildcard image remotePatterns (documented deliberate; hardening list) · [R5-D-7] admin DELETE for reported posts/reviews (roadmap) · [R5-D-8] chat handshake budget · middleware→proxy Next-16 rename (platform deprecation notice) | documented in this report; none are CRITICAL/HIGH | [I] |

### 3. Measurable quality metrics

| Metric | Round start | Round end |
|---|---|---|
| `tsc --noEmit` | 0 | **0** |
| `eslint .` | 0 | **0** |
| Test suite | 82/82, 951 asserts | **85/85, 1031 asserts** (3 new regression tests) |
| Live API surface | 29/30 routes 500ing (env) | **all 200**, JSON envelopes, wrong-creds → 401 JSON, login flood → 429 + Retry-After |
| Live DB | empty (0 users) | seeded 15/21/630/32 (+ boot-time emptiness detection) |
| Unthrottled authenticated writes | 7 | **0** (29/29 429 sites carry Retry-After — gate-scanned) |
| Money-stats correctness | truncated at 150/200 rows | exact aggregates (dashboard = enforcement paths) |
| Edge-runtime build warnings | 7 per boot | **0** (instrumentation node-split) |
| SQLite journal mode | DELETE | **WAL** (enforced in code, both dev + test DBs) |
| Browser E2E | — | guest booking journey (browse→login→slot→checkout validation gate→pay→VYB-DT6YBH→trips) PASS · messaging (switch w/o remount + socket send/persist) PASS · admin console (tabs/GMV/report previews) PASS · dark theme PASS · 390px mobile 0 overflow PASS · dir=rtl 0 clipped PASS · console clean |

### 4. Independent final quality gate

Fresh-eyes agent (no participation in fixes): **PASS-WITH-CONDITIONS → conditions applied + re-verified.**
- 30/30 fixes verified in source with file:line evidence; 0 new defects found (logic, contract, schema-drift, syntax all checked).
- Static gates re-run: tsc 0 · lint 0. Live probes: health/meta/experiences 200 · 401 JSON on bad creds · 429 + Retry-After on flood.
- Regression greps: no residual requireRole("HOST") reliance; no stale suspendedByAdmin restore paths; no test references removed behavior.
- Test-budget math: admin-op 54/60 worst-case single-minute; per-user cancels ≤2/10; per-host edits ≤9/15. ✓
- Its 2 conditions (WAL not code-enforced; README 82→85) were applied and the full suite re-run green.

### 5. Final verdict

**PASS** — no remaining CRITICAL or HIGH issues; all MEDIUM/LOW findings fixed or explicitly
documented [D]; measurable coverage complete; every fix independently verified at source level,
by the automated suite, and by live browser E2E across roles, themes, viewports and RTL.

Explicit statuses: static gates **PASSED** · API suite **PASSED (85/85)** · browser E2E **PASSED** ·
security IDOR/RBAC sweep **PASSED (inspection + suite)** · build (`next build`) **NOT EXECUTED**
(standalone build is not part of the dev-sandbox verification contract; `tsc`/`lint`/suite cover the
compile surface) · external payment/email providers **NOT APPLICABLE** (VYBE Pay is sandbox-mode by
design) · multi-process horizontal scaling **BLOCKED (environmental)** — in-memory rate-limit/dedupe/
presence assume a single process, documented trade-off with the Postgres/Redis roadmap.

Remaining risks (documented, accepted): in-memory coordination single-process assumption · no CSP
yet (nonce rollout documented) · ~~Float money with boundary hygiene~~ **resolved in Round 6 (T2): all
money is integer cents** · register 409 enumeration until email verification · TRUST_PROXY must be
operator-set behind a gateway.

---

## Round 6 — Continuous Improvement: Financial Precision (Float → Integer Cents)

> Mode: autonomous product-engineer increment. Baseline re-verified green (tsc 0 · lint 0 · 85/85
> live-suite · live server healthy) → discovery via two independent money-map surveys (backend
> arithmetic/contract + frontend consumers) → design with semantics-preservation proofs → delegated
> implementation (20 files + 1 new migration script) → independent lead verification (diff review,
> own gates, checksummed data migration, live API probes across all 3 roles, browser E2E booking
> journey, admin/host dashboards, mobile 390px, dark/light themes) → final suite re-run.

### What changed and why

The marketplace's last remaining financial-correctness debt (explicit "int-cents roadmap" item) was
eliminated: **all 9 monetary columns now store integer cents** and every backend computation is
exact integer math. This removes the entire class of Float-precision defects (accumulation drift,
rounding-order fragility, float boundary ties) from the platform's most critical path. The API wire
contract is unchanged (USD dollars out/in), so **zero frontend changes were required**.

Key design points (semantics preserved exactly):
- Fee: `Math.round(subtotalCents × 0.12)` — provably identical to the legacy `round2(S × 0.12)`:
  `12n mod 100` is always even, so the product can never land on a `.5` tie.
- Partial refund: `Math.round((totalCents − feeCents) / 2)` — reproduces the legacy half-up
  `(total − fee) × 0.5` exactly (half of an odd cent count rounds toward +∞).
- Host share: one rounding at the balance boundary (`hostShareCents(Σ)`), matching legacy aggregate
  math; the per-booking notification divergence in `jobs.ts` is intentionally kept (documented).
- Money inputs remain dollars but replace float-division `multipleOf(0.01)` (which false-rejects
  e.g. 4.35) with a float-safe 2dp check; payouts reject sub-cent amounts.
- Payment refund status (`REFUNDED` vs `PARTIALLY_REFUNDED`) is now an exact integer comparison.

### Verification evidence

| Check | Result |
|---|---|
| `tsc --noEmit` / `eslint .` | 0 / 0 |
| Full isolated suite | **88/88 pass, 1066 assertions** (85 existing preserved + 3 new cent-regression tests: exact-cent booking with $19.99 ×3, odd-cent half-up partial refund, sub-cent payout rejection) |
| Dev-DB migration (`scripts/migrate-money-cents.ts`) | 4 tables rebuilt, **87 rows preserved**, per-table checksums exact (Experience 143171 · Booking 1006618 · Payment 421845 · Payout 46486), idempotent |
| `prisma migrate diff` after migration | only the price-index rename; `db push` reconciled → schema fully in sync; `0_init` baseline regenerated to cents DDL (10 cents columns, 0 stale names) |
| Live API probes (3 roles) | booking $95×3 → subtotal 285 / fee 34.2 / total 319.2 · idempotent replay same id · cancel → refund 319.2 + REFUNDED · host balance identity exact (594.32 − 412.50 = 181.82) · GMV/revenue/refunds 2dp-exact and reconcile to the cent with created bookings · payout 10.005 rejected |
| Browser E2E | guest journey: discover → $95 listing → 3 guests → quote **$285.00 + $34.20 = $319.20** → checkout → pay → **VYB-YNEBQY confirmed** → Trips shows it · host dashboard **$181.82** balance + earnings ledger (all cells exact 2dp) · admin console GMV **$4,663.68** = prior + 319.20 exactly, platform revenue **$448.92** = +34.20 fee, refunds **$473.76** = +319.20 · 390px mobile: no overflow · dark/light toggle both render · console clean · dev.log all 200s |

### Statuses

Static gates **PASSED** · suite **PASSED (88/88)** · data migration **PASSED (checksummed)** ·
browser E2E **PASSED** · frontend changes **NOT APPLICABLE** (wire contract preserved) ·
`next build` **NOT EXECUTED** (same contract as Round 5) · CSP rollout & moderation-completeness
items remain the documented next priorities.

---

## Round 7 — Continuous Improvement: Content-Security-Policy Rollout

> Mode: autonomous product-engineer increment (the Round-6 "documented next priorities" list, security
> first). Baseline re-verified → discovery picked the CSP TODO (pre-committed nonce + `strict-dynamic`
> strategy) → audited every CSP-relevant resource surface (fonts via `next/font` self-hosting, the one
> `dangerouslySetInnerHTML` `<style>` in chart.tsx, CSS `data:` background URIs, no raw `<script>` tags,
> same-origin socket.io through the gateway, next/image same-origin optimizer for hosts' https imagery)
> → implemented in the edge middleware with per-request nonces → 3 regression tests → static gates →
> live header probes → full browser booking E2E **under the enforced policy** (zero violations).

### What changed and why

The marketplace's public pages previously shipped without a Content-Security-Policy (the last
README hardening TODO). XSS mitigation now doesn't rely solely on React escaping: browsers enforce
a strict script allowlist.

- **`src/middleware.ts`** — [Round-7 CSP] `buildCsp()` emits a per-request policy on document
  (non-API) responses: `default-src 'self'`; `script-src 'self' 'nonce-<per-request>'
  'strict-dynamic'` (Next applies the nonce to its rendered scripts via the documented
  request-header mechanism — verified in the HTML output); `style-src 'self' 'unsafe-inline'`
  (chart `<style>` injection + framer-motion style attributes; CSS cannot execute script —
  accepted, documented); `img-src 'self' data: blob: https:`; `font-src 'self'`;
  `connect-src 'self'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`;
  `frame-ancestors 'none'`. Dev additionally allows `unsafe-eval` for react-refresh/HMR; a
  production build does not. The [B4] body-size guard is now explicitly scoped to `/api` (its
  original intent) and the middleware matcher expanded to document routes (Next internals and
  static public files excluded). JSON API responses deliberately carry **no** CSP (documents
  only — pinned by test).
- **`tests/api.test.ts`** — +3 regression tests: policy shape & per-request nonce freshness on
  `GET /`; the nonce actually lands on Next's rendered `<script>` tags (the mechanism the whole
  rollout depends on); API responses carry no CSP. 88 → 91 tests.
- **`scripts/verify-money-live.ts`** — FIXED a latent pre-existing static-gate break: the script
  uses top-level `await` without being a module → TS1375 under the full-project `tsc --noEmit`
  (previously masked by incremental `.tsbuildinfo` caching, so `bun run verify` could report a
  stale pass). Added `export {}` (zero runtime change — bun executes it as a module either way).
  The full-project tsc gate is trustworthy again.
- **`next.config.ts` / `README.md`** — comments and the "CSP TODO" section replaced with the
  shipped-policy documentation (directives, rationale, trade-offs, dev/prod delta).
- **Environment** — the dev DB was found wiped to 0 rows again (recurring ENV-2 pattern);
  reseeded with the deterministic dataset (15 users / 21 experiences / 657 slots / 32 bookings /
  20 reviews / 8 communities / 20 posts / 3 reports).

### Verification evidence

| Check | Result |
|---|---|
| `tsc --noEmit` / `eslint .` | **0 / 0** (after the verify-money-live.ts gate fix) |
| Full isolated suite | **91/91 pass, 1096 assertions** (88 preserved + 3 new CSP tests) |
| Live header probes (:3000) | `/` carries the full policy with a fresh nonce per request; `/api/meta` carries none; HTML contains `nonce="…"` on Next's script tags |
| Browser E2E under CSP | guest journey: browse → detail → slot select (quote **$72.80** exact: 65 + 7.80 fee) → auth modal → demo login → checkout dialog carries the exact selection in (`aria-pressed=true`) → payment step → empty-form rejection + invalid-card rejection both fire → policy gate fires → pay → **POST /api/bookings 201 → VYB-XWDP9E confirmed** → Trips shows "Upcoming (3)" with the code |
| Responsive / theme | dark toggle renders `#131009` background; 390px mobile: **0 overflowing elements** |
| Console | **0 CSP violations, 0 page errors** across the entire interactive session |

### Statuses

Static gates **PASSED** · suite **PASSED (91/91)** · browser E2E **PASSED** · CSP enforcement
**PASSED** (policy live, zero violations on all exercised surfaces) · report-only rollout phase
**NOT APPLICABLE** (no report collector exists; enforced directly with E2E proof) ·
`next build` **NOT EXECUTED** (same contract as Rounds 5–6) ·
`Content-Security-Policy` removed from remaining risks (this round).

### Next priorities (for the next increment)

1. **Moderation completeness** — [R5-A-9] report dedupe + reporter notifications, [R5-D-7]
   admin DELETE for reported posts/reviews.
2. Register 409 account-enumeration (needs the email-verification product decision).
3. `middleware.ts` → `proxy.ts` rename (cosmetic; no deprecation notice observed on Next 16.1).

---

## Round 7a — Availability hotfix: self-healing boot (fonts + database)

> Trigger: user report "preview not working + published https://vybe.space-z.ai not working".
> Diagnosis: the sandbox restarted at 12:28 and two independent failure classes hit at once —
> (1) the Turbopack font cache went cold and the boot-time `next/font/google` fetch failed,
> leaving a cached broken import map → **every route 500ed** (root cause of the outage);
> (2) the DB file was recreated with 0 rows (third occurrence of the ENV-2 wipe class) →
> even after recovery, empty marketplace + broken demo logins. The platform edge also held
> stale routing after the restart (its own "Failed" 500 page) until the preview re-registers.

### Root-cause fixes (not restart-and-hope)

- **Fonts self-hosted** — `next/font/local` with variable woff2 files in `src/fonts/`
  (Space Grotesk 300–700, Inter 100–900, latin subset incl. U+0000-00FF), same CSS variables
  in `layout.tsx` → zero visual change, zero CSP change (`font-src 'self'` now fully
  first-party). The external build-time font dependency that caused the 500-outage class
  no longer exists. Verified: fonts serve from `/_next/static/media/` with preload hints,
  `document.fonts` reports loaded, byte sizes match the source files.
- **Preflight auto-seed** — the empty-DB boot probe now runs the deterministic seed
  automatically (seed's own guard refuses non-empty DBs, so it can never wipe data).
  All paths runtime-verified against throwaway DBs: empty → auto-seeds ("users: 0 →
  auto-seed complete"); non-empty → untouched (no seed attempt); missing file → fail-closed
  FATAL with fix command; real `.env` restored intact after the isolation test.

### Verification evidence

| Check | Result |
|---|---|
| `tsc --noEmit` / `eslint .` | 0 / 0 |
| Full isolated suite | **91/91 pass, 1096 assertions** (unchanged — layout/preflight changes are outside API behavior; CSP tests still green) |
| Live probes | `/` 200, `/api` 200, gateway `:81` 200 **including with `Host: vybe.space-z.ai`**; font assets 200 with exact source byte sizes |
| Browser E2E via gateway (:81 = the published path) | demo login 200 → listing detail → slot select (quote $72.80 exact) → checkout → payment → **POST /api/bookings 201 → VYB-ZCR3JV confirmed**; 0 CSP violations |
| Published domain | `https://vybe.space-z.ai` still returns the **platform edge's** "Failed" 500 from inside the sandbox while the upstream container is healthy on every layer I control — platform-side routing re-registration after the 12:28 restart (reloads of the preview panel re-establish it). Blocked [B]: not reachable from inside the sandbox. |

### Statuses

Static gates **PASSED** · suite **PASSED (91/91)** · gateway-path browser E2E **PASSED** ·
font/DB self-healing **PASSED (all paths runtime-verified)** · published-domain reachability
**BLOCKED (environmental — platform edge routing, not the app)** ·
`next build` **NOT EXECUTED** (same contract as prior rounds).

---

## Round 8 — Preview & published-domain outage: diagnosis, fixes, first production-build validation

> Trigger: user reports "preview-chat-….space-z.ai **refused to connect**" and "ensure the
> published version is working: https://vybe.space-z.ai".

### Diagnosis — five independent layers were involved

1. **Dev server dead, nothing restarts it (primary).** The container boot driver starts
   `bun run dev` exactly once (`/tmp/boot-timeline.log`, step "custom dev script", 12:28:06Z,
   never logs an end marker). That server died mid-session and nothing ever revived it.
   Agent-spawned processes cannot persist in this sandbox (ENV-4, re-confirmed twice this round:
   `nohup`/`setsid`/`disown`/backgrounded persistent-shell jobs are all killed by the cgroup
   per-command teardown). Result: `:3000` connection-refused → both the preview and the
   published origin "refuse to connect".
2. **Iframe embed blocked by our own Round-7 hardening.** The preview panel embeds the app in an
   iframe. We served `X-Frame-Options: DENY` (`next.config.ts`) plus CSP
   `frame-ancestors 'none'` (Round-7 middleware) → the browser refuses to render the frame even
   when the origin is healthy. Evidence the edge serves our app: preview-origin traffic with our
   per-request nonce appears in `dev.log`, and a bare `curl` of the preview URL returns the
   edge's 403 gate **wrapping our own nonce-stamped dev-mode HTML**.
3. **Static prerender vs per-request nonce CSP (production-only hydration killer).** The first
   isolated `next build` (rounds 5–7 never executed one) revealed `/` was prerendered
   **static** (`○`); nonce-based CSP requires dynamic rendering (Next docs). Production would
   have served nonce-less HTML under a nonce-enforcing CSP → every script blocked → dead page.
4. **Next 16 Turbopack standalone server cannot serve static.** The minimal `server.js` has no
   `/_next/static` handler — chunks 404 in every layout tested (classic
   `standalone/.next/static`, distDir-symlinked at `standalone/<distDir>`, two cwd variants) →
   hydration dead. The legacy `cp -r .next/static .next/standalone/...` build steps
   (webpack-era) actively corrupt Turbopack layouts.
5. **Published vybe.space-z.ai "Failed" 500.** The platform edge's own error page (not the
   app's) — edge re-registration after sandbox restarts (the Round-7a pattern) — compounded by a
   publish pipeline whose build step had never been validated.

### Fixes

- **`scripts/dev-supervisor.sh` (new)** — `bun run dev` now runs a crash-restarting supervisor:
  exponential backoff 3s→60s (reset after ≥10 min stable), preflight before every attempt
  (env/db self-heal on every restart), `[dev-supervisor]` markers appended to `dev.log`,
  TERM/INT stop cleanly. Future boot-spawned servers self-heal instead of dying permanently.
  Lifecycle runtime-tested (start → serve → TERM → clean stop, no orphans).
- **Framing allowlist** — `src/middleware.ts`: `frame-ancestors 'self' https://z.ai
  https://*.z.ai https://space-z.ai https://*.space-z.ai http://localhost:* http://127.0.0.1:*`
  (first-party platform embeds allowed, everyone else blocked — the modern replacement for
  X-Frame-Options, which cannot express multi-origin allowlists and is ignored whenever
  frame-ancestors is present). `next.config.ts`: `X-Frame-Options: DENY` removed;
  `allowedDevOrigins: ["*.space-z.ai"]` added (Next 16 cross-origin dev-asset allowlist).
- **Dynamic rendering for the nonce CSP** — `src/app/layout.tsx`:
  `export const dynamic = "force-dynamic"`. Verified in the isolated build: `/` flipped
  `○ static` → `ƒ dynamic`.
- **Production serving contract** — `package.json`: `build` = plain `next build` (broken legacy
  `cp` removed); `start` = preflight + full `next start` (serves `.next/static` natively;
  runtime-validated below). `tee -a` everywhere so boots append to logs instead of truncating
  diagnostics.
- **Keeper safety net** — cron job (id 526588) probes `:3000` every 5 min; only on
  connection-refused does it hold a fresh supervised server for ~9.5 min. Platform caps cron
  agents at 3 executions/day, so coverage is partial; the boot driver remains the real owner of
  the long-lived process.

### Verification evidence

| Check | Result |
|---|---|
| `tsc --noEmit` / `eslint .` | 0 / 0 |
| Full isolated suite | **91/91 pass, 1096 assertions** (security-headers test now pins the new policy: no `X-Frame-Options`, frame-ancestors allowlist asserted in the CSP tests) |
| Live headers through the gateway with the preview `Host` | 200 + new CSP (allowlist) + **no** X-Frame-Options |
| Iframe-embed E2E (the preview-panel mechanism, parent on an allowlisted origin) | app loads **inside** the frame and issues its API calls — PASS |
| Browser golden path (dev server) | home renders with real data (trending grid, cities), 0 console errors, 0 CSP violations |
| `next build` (isolated `NEXT_DIST_DIR`, first execution since Round 4) | compile ✓, TypeScript ✓, 21/21 pages, `/` now `ƒ` dynamic, exit 0 |
| Production runtime (full `next start` on a scratch port) | chunks 200 · public assets 200 · **same-request CSP nonce matches rendered scripts** · data-driven home renders (hydration PASS) · experience detail opens on click · `/api` JSON health up · 0 CSP violations |
| DB / env | intact (15 users / 21 experiences / 33 bookings / 654 slots; `.env` with AUTH_SECRET present) |
| Published domain | still the platform edge's "Failed" 500 from inside the sandbox **[B]** (environmental — edge re-registration after restarts; app-side layers all verified; preview-panel reloads re-establish routing per Round-7a) |

### Statuses

Static gates **PASSED** · suite **PASSED (91/91)** · browser E2E (dev + iframe embed +
production build) **PASSED** · `next build` **EXECUTED (first time since Round 4 — PASSED)** ·
production runtime **PASSED** · published-domain reachability **BLOCKED (environmental,
platform edge)** · keeper **ACTIVE (3 fires/day platform cap documented)**.

### Next priorities

1. Moderation completeness (R5-A-9 report dedupe + reporter notifications; R5-D-7 admin DELETE
   for reported posts/reviews) — unchanged.
2. Register 409 account-enumeration (needs the email-verification product decision) — unchanged.
3. `middleware.ts` → `proxy.ts` rename — deprecation notice now observed at every boot; raised
   from cosmetic to due.
4. Platform request: the publish pipeline should run `bun run build` + `bun run start` (now
   valid end-to-end) and re-register the `vybe.space-z.ai` edge after sandbox restarts.

---

### Round 8 — post-commit addendum: `middleware.ts` → `proxy.ts` rename + in-session production re-verification

**Context.** Every boot printed `⚠ The "middleware" file convention is deprecated. Please use
"proxy" instead.` (raised from cosmetic to due in the Round-8 priorities). The rename was
executed and the **full production verification was re-executed in-session** so every claim
below is backed by a run in the same session as the commit.

**Change.** `git mv src/middleware.ts src/proxy.ts`, exported function renamed `middleware` →
`proxy` (Next 16 convention, identical API); log tag `[middleware]` → `[proxy]`; stale file-path
references updated across `next.config.ts`, `src/app/layout.tsx`, `src/instrumentation*.ts`,
`README.md`, `tests/api.test.ts`. No behavioral edits — the gate/CSP logic is untouched.

**Verification evidence (all executed this session, after the rename):**

| Check | Result |
|---|---|
| `eslint .` / `tsc --noEmit` | 0 / 0 |
| Full orchestrated suite (`bun run test`, isolated :3100 + own db) | **91/91 pass, 1096 assertions** — incl. the three CSP regression tests |
| Live dev server wires `proxy.ts` | `/` 200 with fresh per-request nonce CSP + frame-ancestors allowlist, no `X-Frame-Options`; anonymous `/api/admin/overview` → **401** (JWT gate active) |
| Isolated production build on the final tree (`NEXT_DIST_DIR=.next-buildcheck`) | exit 0; **all routes `ƒ` dynamic** (`/` incl. — `force-dynamic` intact); build output labels `ƒ Proxy (Middleware)` = proxy.ts recognized as edge entry |
| Production runtime (`next start`, scratch :3300) | `/api` health JSON ok (`db: up`); CSP header nonce appears **26×** in the served HTML (23 nonced scripts + preloads) — same-request nonce match |
| Browser hydration proof (production build) | theme toggle click flips `htmlClass` `light → dark` (React handlers live) |
| Golden path (production build) | trending grid renders real DB cards (20 `<article>`s); clicking a card's stretched-link overlay button renders the full experience detail view (`h1` = "Souk Stories: Old Town Evening Walk"); app's in-place view router by design |
| Console / page errors across the journey | **0 console messages, 0 page errors, 0 CSP violations** |
| Preview path (`:3000` + preview `Host`) | 200 + allowlist CSP (iframe-capable for platform origins) + no XFO; chat service LISTEN on :3003 |

**Statuses.** proxy rename **VERIFIED** · production runtime re-verification **PASSED
(re-executed in-session)** · deprecation warning removal confirmed at next boot (warning is
boot-time only; live server predates the rename — proxy behavior verified by header evidence).

**Unchanged environmental item.** The published domain `vybe.space-z.ai` still returns the
platform edge's "Failed" 500 from inside the sandbox — a platform deployment/registration
issue, not an app defect (see Round-8 main section [B]). The app-side production contract
(`bun run build` → `bun run start`) is now validated end-to-end repeatedly; the remaining step
is the platform re-publish.

---

## Round 9 — Moderation completeness [R5-A-9][R5-D-7]

**Shipped.** Service-level report dedupe (open report per reporter+target → `200 {id, duplicate:true}`),
reporter notifications on resolve/dismiss/delete (DISTINCT reporters, ADMIN type), admin-only
DELETE for reported posts and reviews (hard delete = existing convention; review delete recomputes
rating aggregates in-tx; reports → RESOLVED atomically), dashboard "Delete content" action with
confirm dialog. No schema change; no existing contract broken; 2 new admin routes
(`/api/admin/posts/[id]`, `/api/admin/reviews/[id]`).

**Verification.**

| Check | Result |
|---|---|
| `bun run verify` (re-run independently) | tsc + eslint → 0 |
| `bun run test` (independent) | **96 pass / 0 fail** (91 + 5 new; assertion count varies ±1 with dynamic helpers) |
| Live dedupe (curl, dev server) | 2nd identical report → `{id: same, duplicate:true}` |
| Browser E2E (admin session) | Admin console → Reports → "Delete content" → confirm dialog → post gone from feed, openReports 3→2, reporter received "Reported content removed" notification (unread:1), 0 console errors |
| dev.log | clean, no errors |

**Known limitations (accepted, bounded).** No DB unique constraint behind dedupe (Ask-First; the
5/min report limiter bounds the theoretical race); sequential multi-report resolution can re-notify
a reporter with a still-open report on the same target.

## Round 23 audit

**Date:** 2026-11-16 · **Method:** 4 parallel audit agents (composition, design system, data integrity,
journeys) + live browser verification (desktop 1280 / mobile 390) + DB/CDN inspection. Evidence-based;
every issue below cites file:line or a reproduced observation. Benchmarks used: Airbnb Experiences,
GetYourGuide, Viator, Klook (structure, trust patterns, availability honesty, card anatomy).

### What is already strong (preserve)

- Honest, constants-derived marketing numbers (`/api/meta`, fee diagram, StatStrip zero-filtering).
- Integrity-guarded write path: reviews require a COMPLETED booking 1:1; rating aggregates reconcile.
- Tier-1 RTL groundwork (`rtl:` variants, logical properties), reduced-motion coverage, 44px-aware rows.
- Booking math exact in cents domain; idempotent booking POST; cancel flow with live refund preview.
- Strong design tokens (warm cream/ink + flame/volt), self-hosted variable fonts, documented AA contrast.

### P0 — Broken or dishonest (fix first)

| # | Issue | Evidence | Fix |
|---|---|---|---|
| A1 | **"This weekend" rail sends inverted date range Mon–Thu → 422 spam** | `DiscoverView.tsx:219` clamps `dateFrom` up to `now` while `dateTo` is yesterday; `api/experiences/route.ts:62` correctly 422s. 7× in dev.log; section silently hidden | Skip fetch when `now > sunday` |
| A2 | **Transient image-optimizer failures permanently break cards** | Cold-cache `_next/image` timeouts fired `onError` → sticky `ImageOff` state (`bits.tsx:227`). Screenshot shows rows of dead grey cards; raw CDN URLs all return 200 | Two-stage fallback: retry `unoptimized` raw URL before declaring failure |
| A3 | **55% of seeded reviews are verbatim duplicates** (one text used 5×; "welcome drink/goodbye gift" on a beach-yoga listing) | `scripts/seed.ts:609–707` random `pick()` without dedupe | Unique, context-true review texts in seed + live DB patch |
| A4 | **Fabricated availability**: 113 future slots (17.5%) show phantom partial occupancy; some FULL with zero bookings (Street Food Safari 7/7 taken with one 2-guest booking) | `seed.ts:579` invents `spotsLeft`; "Only N left" UI derives from it | Occupancy must reconcile with bookings (seed + DB patch) |
| A5 | **`responseRate` is pure fiction shown as fact** ("Responds 98%", schema default 96, never computed) | `prisma/schema.prisma:32`, `ExperienceView.tsx:549` | Remove the fabricated claim from UI |
| A6 | **Listing copy artifacts**: "while Kai coaches" in Rania's Tokyo listing; "Your host Tariq-style guide" (Tariq is a guest account) | `scripts/seed.ts:378,404` | Correct the copy (seed + DB) |
| A7 | **Result count is loaded-page size, not total** — header reads "12 experiences" while 20+ match; also h2 says "Popular experiences" even under sort=Newest | `DiscoverView.tsx:381–383` | Return honest `X-Total-Count`; dynamic title per sort |
| A8 | **Internal ops tool on the public landing** — Mission Control pill (delivery %, blocker sheet) for every visitor; its API currently 500s on a corrupted state file | `page.tsx:10`, dev.log | Gate behind `?ops=1` |

### P1 — Conversion & UX (landing + journeys)

1. **H1 duplicated verbatim in FinalCta** (`Your city. Your kind of fun.` opens and closes the page) — the closing slot wastes its strongest conversion copy.
2. **Hero eyebrow morphs** between slogan and live stats; **collage is clickable but `tabIndex={-1}`+`aria-hidden`** (mouse-only); `Solo-friendly by design` appears twice on one screen.
3. **"Browse all" is a near-dead CTA** on rails (scrolls to grid without applying the rail's intent).
4. **Map copy overclaims** "Every pin is a real experience near you" while the radius centers on the mean of results, never the user; map filters are disconnected from grid filters.
5. **`Find your crew` dead-ends into login** although `/api/communities` GET is public — benchmark apps let guests browse communities; join/post stay gated.
6. **Mobile search unreachable once scrolled** (no search in tab bar, top search hidden on discover); **`Sign in` hidden <640px** in the header.
7. **Fee literal bypass**: checkout UI computes `0.12` while constants + server use `SERVICE_FEE_RATE` (`ExperienceView.tsx:227`, `BookingModal.tsx:148`) — a future rate change makes UI lie.
8. **False "No dates available" flash** on ExperienceView sidebar + BookingModal while availability is in flight (no loading state).
9. **Silent slot swap**: vanished preset slot quietly becomes the first slot in checkout.
10. **FeesBand ≈ HostSection duplication**; "Keep 88%" stated 3× in one viewport; 24h-cancel claim 4×.
11. Copy honesty: "A real team reviews each experience" (unverifiable), "picks shaped by your profile" (anonymous users get none), "groups stay capped small" (no number), "Seats booked" label counts bookings.
12. **Card anatomy gaps**: grid cards hide review counts (social proof inconsistent); image fallback is `/favicon.svg`; two scrim systems; radius split-brain (2xl vs 3xl); image zoom ignores reduced-motion.
13. **Footer**: "Popular cities" is array order (conflicts with hero's real `topCities`); infra status dot ("All systems vibing") is ops framing; no help/contact escape hatch.
14. **FinalCta scrolls backwards** (Explore → §4, Host → §14); no forward `Join VYBE` at funnel end.
15. **Reserve with no slot** toasts instead of scrolling to the date picker; success screen never restates the cancellation window.

### P2 — Market & trust

1. **No localization whatsoever**: `<html lang="en" dir="ltr">` hardcoded; Gulf-first city list (Dubai/Riyadh/Jeddah) with USD-only pricing reads as misleading pricing for SAR markets. Full i18n is out of scope for one round; a **documented, honest currency display** (explicit USD/SAR with the official 3.75 peg, user-selectable) is the right first step. Arabic RTL remains a remaining issue (plumbing is ready; copy is not).
2. **Trust thinness**: no response-time signal, no host verification badges, footer trust column is Terms/Privacy only.
3. **`% match` is a manufactured metric** presented as data (heuristic score, pseudo-precise).
4. No password recovery; sandbox PAN handling (production blocker, documented); filters not URL-encoded.

### Prioritized execution order

1. **Wave 1 (correctness/honesty):** A1, A2, A3–A6 (seed + DB patch), A7, A8, fee constant, availability loading, remove fabricated displays.
2. **Wave 2 (landing conversion):** hero/final-CTA/copy de-dup, browse-all intent, guest community browsing, nav/footer/mobile fixes, card anatomy.
3. **Wave 3 (market):** currency display (USD/SAR), booking-confidence touches.
4. **QA:** lint + tests + browser matrix (390/768/1280, light/dark) + dev.log must be free of 422/500s.
