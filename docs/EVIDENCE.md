# EVIDENCE — rule traceability and measured baselines

One evidence doc (merged from the two former evidence meta-docs — traceability and
baselines — at R27 close, ADR-004): what enforces which rule, what was actually measured, and the
environmental operating protocol. Rule text: `docs/CONSTITUTION.md`. Status values:
VERIFIED (evidence recorded) · STANDING (verified in prior rounds, evidence in ledgers) ·
EXCEPTION (justified deviation, constitution §5).

- **A5-H1 residual — no real email transport (R67)**: `src/lib/mailer.ts` is the single
  choke point but its only transport is the dev log; the SMTP/provider account (external
  credentials) is the remaining ops half. Until wired, all verification/reset "emails"
  are observable only via the `VYBE_DEV_RESET_TOKENS=1` dev surfacing (sandbox/test only)
  or the mailer's log line.
## Traceability matrix — five pillars

| # | Pillar (philosophies) | Rules | Implementation (files) | Enforcement | Verification | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Deterministic engineering (Lauren Tan) | C-L1..C-L6 | `tsconfig.json` (strict), `eslint.config.mjs` (no-explicit-any, DS-2 bg-white guard), `docs/CONVENTIONS.md` (API pattern, money, elevation), `scripts/check-conventions.ts` (elevation gate) | Automated: tsc, eslint, convention gate. Process: review | `bun run verify` exit 0 (R17); re-run each round | VERIFIED |
| 2 | Context and agent engineering (Anthropic, OpenAI) | C-X1..C-X5, C-W1..C-W3 | `AGENTS.md` (routing), `docs/PROGRESS.md` (ledger + work-item pipeline), `.gitignore` (CONTEXT.md, agent-ctx), `scripts/check-conventions.ts` (doc-path check, emoji guard), this file (OOM re-run protocol) | Automated: doc-path existence, emoji guard. Process: in-round doc updates, approval records, ledger audit | doc-path check exit 0 (R17); ledger audit at review; re-run records (R13–R16) | VERIFIED |
| 3 | Engineering and code quality (Google, Kent Beck, Fowler) | C-G1..C-G4, C-B1..C-B3, C-F1..C-F3 | `docs/adr/` (ADR-001…004), `docs/PROGRESS.md` (review phase + verdict), `.agents/skills/create-feature/SKILL.md` (rubric), `tests/api.test.ts` (126 tests), `tests/run.ts` (isolated :3100 harness, 3 suites), `tests/chat.test.ts` (8 socket tests), `tests/mission-control.test.ts` (12 tests), `docs/ROADMAP.md` open items (tracked debt) | Automated: test suite on every change. Process: minimal diffs, mandatory independent review (PASS / PASS WITH WARNINGS / REJECT, max 3 cycles), ADRs, additions-only test review | `bun run test` 131/131 in R26 (111+12+8); 138/138 in R33 (118+12+8); suite never shrinks (reviewer grep evidence); reviewer verdicts R12–R26 recorded with agent ids; R16 round-1 CHANGES-REQUIRED proved reviews catch real defects | VERIFIED |
| 4 | Delivery performance (DORA) | C-O1..C-O3 | this file (evidence-based metrics, refreshed per round, reproduction commands embedded) | Process: honest measurement, cause-targeted fixes | every number cites git/test evidence; refresh at each round close | STANDING |
| 5 | Production reliability (Google SRE) | C-S1..C-S4 | `scripts/preflight.ts` (font/DB healing), `scripts/dev-supervisor.sh` (backoff restart), `src/lib/constants.ts` + `bookings/route.ts` (concurrency), `src/instrumentation.ts` (jobs) | Automated: boot wiring, concurrency tests. Process: incident rounds | `[dev-supervisor]` markers in dev.log; oversell/idempotency/replay tests; R8 + R13 incident records; R17 boot-outage root-cause fix (middleware/proxy conflict) | STANDING |

## Cross-cutting controls

| Control | Rules | Implementation (files) | Enforcement | Verification | Status |
| --- | --- | --- | --- | --- | --- |
| Security — authn/authz | C-SEC1 | `src/lib/auth.ts`, `src/proxy.ts` (edge gate), `requireUser`/`requireRole` as the per-route authority (43 routes; public discovery routes intentionally unauthenticated) | Automated: RBAC tests, proxy gate | tests/api.test.ts RBAC suite (incl. mission-control 401, R25) | STANDING |
| Security — validation/injection | C-SEC2, C-SEC3 | zod schemas per route, `intParam()` (`src/lib/api-helpers.ts`), Prisma parameterized queries | Process: pattern + review | tests + review | STANDING |
| Security — CSP/headers | C-SEC4 | `src/proxy.ts` (per-request nonce, strict-dynamic), `next.config.ts` (headers), frame-ancestors allowlist | Automated: 3 CSP regression tests | tests pass; R8 production evidence; R17 probe: CSP present exactly once | STANDING |
| Security — secrets | C-SEC5 | `.gitignore` (.env), `.env` 0600 (R13), `scripts/check-conventions.ts` secret scan | Automated: secret scan over tracked files | audit:conventions exit 0 (R17) | VERIFIED |
| Security — rate limits | C-SEC6 | `rateLimit()`/`clientIp()` in `src/lib/api-helpers.ts`; TRUST_PROXY gating (sandbox `.env` sets it; Caddyfile owns X-Forwarded-For — R26-W3) | Automated: rate-limit tests with Retry-After | tests pass | STANDING |
| Security — PII | C-SEC7 | `src/lib/serializers.ts` whitelists; `/api/reviews/recent`, `/api/users/[id]` PII-free DTOs | Process + tests | tests pass; R14/R15 review evidence | STANDING |
| Security — supply chain | C-SEC8 | `bun.lock` committed; Ask-First dep policy; license notes in ledgers (R15: embla MIT, leaflet BSD-2, react-leaflet MIT) | Process | package.json diff review | STANDING |
| Security — threat modeling | C-SEC9 | `docs/ARCHITECTURE.md` security model; round review checklist item | Process | ledger security findings per round (R26: password-reset threat review) | STANDING |
| Security — prompt injection | C-SEC10 | — | — | N/A exception | EXCEPTION |
| Repo integrity | C-INT1..C-INT3 | workflow DISCOVER+BASELINE steps; .gitignore; mode normalization (R15, repeated at R27 baseline); archives preserve content verbatim | Process | git status clean of scratch; diff review | VERIFIED |
| Architecture governance | C-ARC1..C-ARC3 | `src/components/vybe/VybeApp.tsx` (single SPA mount), `mini-services/chat-service/` (:3003), envelope convention in `src/lib/api-helpers.ts`, `docs/adr/`, `docs/DECISIONS.md` (index) | Automated: origin check. Process: Ask-First wire changes | audit:conventions; tests pin envelopes | VERIFIED |
| Data integrity | C-DAT1..C-DAT3 | `prisma/schema.prisma` (17 models, Int cents, unique indexes), `scripts/seed.ts` (non-empty guard), `scripts/migrate-money-cents.ts` (checksum-verified) | Automated: seed guard, concurrency tests | seed guard output; money tests vs DB rows | STANDING |
| Performance | C-PRF1..C-PRF3 | Prisma indexes (R12 Report indexes), eager hero images / lazy map+carousel (R15), lazy recharts, store selectorization (R12) | Process: review + structural measures | browser QA; fresh-clone build (R8); lab metrics EXCEPTION | STANDING |
| Release engineering | C-REL1..C-REL4 | `package.json` (verify/test/start contracts), `tests/run.ts` (env separation), `scripts/preflight.ts`, Mission Control release gates (10 mandatory gates + human approval boundary in `project-state/state.json`, enforced by `scripts/mc.ts` transition guards + readiness computation) | Automated: gates. Process: QA matrix, honest build disclosure, MC readiness never bypasses UNVERIFIED/FAIL mandatory gates | gate outputs verbatim in ledgers; MC readiness = NOT READY with unmet gates | VERIFIED |
| Accessibility & compatibility | C-ACC1..C-ACC3 | tokens in `src/app/globals.css`, DS-2 guard, 44px targets (DS-4, W2-10), reduced-motion, frame-ancestors allowlist, logical properties + `rtl:` variant (RTL Tier 1) | Automated: bg-white guard. Process: browser QA matrix | R26 QA: keyboard reach incl. modal focus management, light+dark × 1280/390, 44px measurements | STANDING |
| Human-agent collaboration | C-COL1..C-COL4 | ledger "Honest disclosures", `docs/ARCHITECTURE.md` accepted trade-offs, ROADMAP Blocked register + `docs/PROGRESS.md` work items with BLOCKED status, `docs/DECISIONS.md`, Mission Control blockers with owner/recommended-resolution (ranked, production-flagged) | Process | ledgers R5–R26; MC blocker ranking live (`bun scripts/mc.ts show`) | VERIFIED |
| Agent evaluation | C-EVAL1..C-EVAL4 | create-feature skill rubric; reviewer re-run practice (PASS / PASS WITH WARNINGS / REJECT, max 3 cycles); additions-only test checks; Mission Control verification records (what/result/timestamp/commit/environment/evidenceRef) + `scripts/mc.ts reconcile` regression re-open | Process + automated suite | reviewer verdicts R13–R26 record gate re-runs; R16 round-1 CHANGES-REQUIRED proves the review catches real defects; R18 reconcile red-path probe re-opened affected milestones live | VERIFIED |

## Enforced-vs-documented honesty note

- **Automated today** (fail the build when violated): tsc strict, eslint (no-explicit-any,
  bg-white guard), elevation policy, runtime-origin policy, secret scan, emoji guard (C-X5),
  doc-path existence (routing sources = AGENTS, README, CONSTITUTION, CONVENTIONS,
  PROJECT, ARCHITECTURE, DECISIONS, ROADMAP, PROGRESS, EVIDENCE, create-feature skill), seed non-empty
  guard, CSP regression tests, RBAC/rate-limit/concurrency tests, boot wiring.
- **Known scan scopes** (deliberate, documented): secret scan matches the documented policy
  (AUTH_SECRET is 64-hex) — non-hex literal secrets are not detected; the emoji guard scans
  non-comment lines; the origin check cannot see variable-origin fetches or IP literals —
  CSP `connect-src 'self'` backstops both. All gaps conservative-direction.
- **Process-only** (rely on the workflow + review, no tooling): wire-contract review, PII
  review, diff hygiene, threat-model checklist, DoD audits, builder–reviewer separation,
  work-item pipeline transitions. Tooling candidates are welcome; each must justify its
  false-positive cost first.

## Baselines — measured, not invented

Delivery metrics adapted to round-based, sandbox-constrained delivery. Refreshed at every
round close (constitution C-O1/C-O2). Every number cites its evidence source or embeds its
reproduction command; N/A entries are honest, not gaps hidden.

### Scale facts (2026-11-22, R59 refresh; prior refresh R58 — note: the R56–R58 doc stamps of 2026-11-25 were a prior-session clock-skew artifact; the sandbox clock resynced to 2026-11-22, commit dates are the source of truth)

- 43 API routes — measured: `rg --files src/app/api | rg 'route\.ts$' | wc -l` = 43.
  Drift history: 34 (stale, fixed R27) → 39 (R27) → 41 (R34; + `communities/suggest`
  R31, `communities/[id]/members` R32) → 43 (R43 refresh; + `bookings/[id]/amend` R39,
  `bookings/[id]/complete` R40 — the R16 numeric-drift class, caught by the R43 docs
  reality pass).
- 17 Prisma models — measured: `rg -c "^model " prisma/schema.prisma` = 17 (16 + the R26
  `PasswordResetToken`); R51 adds the first schema field since R26
  (`Experience.rejectionNote`, db-push at R51 — reconciled into the migration history at R56: `1_reconcile_drift`)
- Tests: 146 (126 API + 12 mission-control + 8 chat) — measured per file:
  `rg -c "^\s*(test|it)\(" tests/*.test.ts`; last full green run: R59 close, 2026-11-22
  (run-2 green; run-1 + an accidental run-3 hit the OOM class — dmesg-confirmed,
  zero assertion failures; drift 143 R35 → 145 R41 → 146 R42)
- Docs system (R27 consolidation ADR-004; R34 streamline; R43 re-consolidation): 4
  root docs (README, AGENTS, CLAUDE, CHANGELOG) + 8 living docs under `docs/`
  (PROJECT, ARCHITECTURE, CONSTITUTION, CONVENTIONS, ROADMAP, PROGRESS, DECISIONS,
  EVIDENCE) + 5 ADRs + 49 archived files at the R58 close (`docs/archive/`: round
  ledgers R13–R58, `legacy-root/` ×4, AUDITS, BACKLOG-THROUGH-R26,
  CHANGELOG-THROUGH-R42) — tracked-tree measure at this refresh: `git ls-files
  | wc -l` = 258 pre-commit, 259 with the R58 ledger archived at the
  R59 close
  (`upload/` untracked)

### DORA-adapted metrics (R59 refresh; prior R58)

| Metric | Definition here | Current value | Evidence |
| --- | --- | --- | --- |
| Deployment frequency | No user-triggered deploys in-sandbox; adapted proxy = round cadence | 55 rounds over 12 days (R5 2026-11-10 → R59 2026-11-22) ≈ 4.6/day — the R56–R58 "11-25" doc stamps were a clock-skew artifact; cadence here uses the honest commit-date span | CHANGELOG dates; `git log` |
| Change lead time | plan→deliver is intra-session for all rounds; finer instrumentation does not exist | N/A (honest) | round ledgers |
| Change failure rate | fix/hotfix/review-follow-up commits ÷ all commits | 15/147 ≈ 10% at the R59 refresh (pre-round-commit HEAD, unchanged numerator — the R59 reviewer W2 fix rode the round commit, the R50–R58 pattern) — reproduce: `git log --oneline > /tmp/gl && rg -c "Fix \[|fix \[|hotfix|Review fixes|Review follow-up|Review nits" /tmp/gl` = 15; `git rev-list --count HEAD` = 147 (was 15/145 ≈ 10% at R58, 15/141 ≈ 11% at R56, 12% at R49–R51, 13% at R48/R45/R44, 21% at R27, 29% at R17) | `git log` |
| Failed-deployment recovery | dev-server crash → supervisor restart (3s→60s backoff + preflight heal, automated) | minutes, automated | `scripts/dev-supervisor.sh`; R17 ledger BASELINE |
| Rework rate | review-finding fix cycles per round | R12–R26: ≤1 correction cycle each (R26: 1 cycle, both mediums + lows resolved) | `git log`; round ledgers |

### Quality gates

| Gate | Scope | Last result | Evidence location |
| --- | --- | --- | --- |
| `bun run verify` | tsc strict + eslint + convention gate (tracked-file scope) | EXIT=0: R59 — on the lanes as shipped (258 files) + re-run green after the reviewer W2 scroll-cap fix; R58 — on the lanes as shipped (257 files) + re-run green after the reviewer N1 comment fix; R57 — on the single lane as shipped (256 files) + re-run green after the reviewer nit fixes; R56 — on the lanes as shipped (253 files) + re-run green after the reviewer W1 comment fix; R53 — post-B1/W1/W2-fixes ×2 (249 files) + the post-commit reconcile re-run at `83bd058` (H-102, recorded in the R53 VERIFY addendum); R54 — post-agent-lanes, post-in-cycle-take-fix, and post-W1/N3-fixes (251 files each re-run); the post-commit reconcile re-run at the round HEAD is pending (recorded in the R54 VERIFY addendum when it lands); R55 — on the lanes as shipped (252 files) + re-run green after the reviewer W1/W2 fixes | R53–R56 ledgers (`docs/PROGRESS.md`) |
| `bun run test` | 146-test isolated E2E on :3100, own DB/seeds | EXIT=0: 146/146 at the R59 close (2026-11-22 — run-2 full green; run-1 + an accidental back-to-back run-3 hit the OOM class, dmesg-confirmed `Killed process 31224 (next-server)`, zero assertion failures), the R50–R53 closes, the R54 close (2026-11-23 — three documented environmental flakes, zero assertion failures), and the R55 close (2026-11-24 — green on the lanes as shipped + ×2 clean re-runs after the reviewer fixes; one documented environmental chat boot-cascade flake passed on isolated re-runs), and the R56 close (2026-11-25 — green on the lane as shipped + ×2 clean re-runs + a post-reviewer-fix run; one environmental boot-flake), and the R57 close (2026-11-25 — the OOM class documented; green on isolated re-runs ×2 + a post-nit-fix run), and the R58 close (2026-11-25 — the agent re-run green + the lead run-3 full green; run-1 OOM class, run-2 one booking rate-limit flake — a 429 mid-slowed-run tripping the per-IP limiter, client-only changes cannot affect it) | R50–R58 ledgers (`docs/PROGRESS.md`) |
| Browser QA | light+dark × desktop/mobile (≥1280/390) | R26 full E2E matrix (forgot-password journey + golden path); R45–R46 E2E on the simplified surfaces + booking journey; R47 E2E on the completed P1 journeys (lead + reviewer independently); R48 E2E (lead + reviewer independently): Where/When/Who hero with the guests stepper committing `guests=2` to the API + "2+ guests" chip; card anatomy intact with badge/heart photo overlays (aria byte-identical; AA badge 15.25:1 light / 14.88:1 dark); auth-modal jump measured dead (open/close scrollY 196/196, main width 1265/1265 — the pre-fix 15px squeeze documented; focus restores to the opener); reviewer curl matrix on guests clamp + a decisive synthetic scroll-lock test on the CSS override; R49 E2E (lead): homepage cards render CategoryChip ("Adventure" + SVG icon) with the opacity-only hover (8/8 images, zero `.card-lift` in the DOM) + TripsView container measured 1265px max-w-7xl (browse parity) with 5 upcoming rows; reviewer independent grep/browser pass; R50 E2E (lead): receipt golden path — marco login → Cancelled tab → kebab (36×36) → "View receipt" → dialog (VYB-6BJB5G · Visa ••4242 · Refunded SAR 579.60 · Charged in USD $154.56) → Escape → focus returns to the row kebab (data-kebab-for matched); Messages empty state on the shared EmptyState; host rows title-first + payout method "Bank transfer"; Trips tabs 36px; R51 E2E (lead): maya host dashboard — Earnings tab PayPal radio → $10 request → PENDING row atop history; REJECTED listing card renders "Reason from Vybe — Needs a sharper safety briefing…"; metric cards "30m · answers 100% of inquiries" + "0.1% · 5,320 views · 6 bookings"; minGuests combobox options 1..6; demo trips — cancel dialog (focus on "Keep booking") → row to Cancelled → receipt 3.75-peg + transaction id → Escape returns focus to the row kebab; cancel-dialog Escape likewise; live curl matrix: PayPal 201/WIRE 400/default preserved/cursor-garbage 422/approve clears the note/paid-notification "PayPal account"; R52 E2E (lead): maya host — wizard draft round-trip ×2 (title+tagline typed → `vybe:wizard-draft:{id}` key written → close → reopen → "Draft restored" notice + fields hydrated), wizard Escape + EditListingDialog Escape → focus returns to the opener buttons (activeElement verified); admin — Approvals tab listing-preview image carries the motion-reduce guard class in live DOM; demo guest — peg copy renders "3.75" via the constant on all four surfaces (footer, expanded SocialProof FAQ, experience fold with a slot selected, BookingModal payment step); ProfileView avatar swatch `hover:border-foreground/40` live (opacity dim gone); zero page/console errors across the three sessions; R53 E2E (lead): B-14 loop — detail visit → `vybe:recently-viewed` written → discover rail renders → rail card click → detail + re-rank to front; lightbox Escape → focus on the exact "View photo 1 of 4" tile; report-experience Escape → "Report"; Start fresh → blank form + v2/ts rewrite + "Started fresh"; injected stale v1 draft → silently discarded; admin reject dialog Escape → "Reject" (no submit — data untouched); communities start-community + report-post Escape → openers; B1 post-fix: rail computed touch-action auto in-browser; R54 E2E (lead): admin — reject-with-note → rania host content-edit re-queues PENDING → reopen → textarea prefilled "E2E reject reason R54" (R51-N1 live through the real re-queue path; seed state restored after); Pause Escape → focus on the live-row Pause button; pause action → archived section → Activate Escape → focus on Activate → action restored (net-zero); Resolve Cancel → focus on the report-card Resolve; Delete-content Escape → focus on the Delete content opener (through a real submitted POST report, cleaned up after); Suspend desktop Escape → body (menu-item-unmount W2 class, documented); demo communities — Leave Escape → focus on the hero Leave button; delete-post Escape → focus on "Delete post" + a test post deleted through the real action path; report-post Escape → opener (R53 re-check); bell guard with 36 seeded notifications — "Load older notifications" footer rendered only after the in-cycle page-1 take fix, deep list (36 rows) preserved through BOTH the visibility catch-up and a real 25s poll tick while open, closed-state poll reset verified, reopen = fresh page-1; zero page/console errors across the sessions; R55 E2E (lead): maya wizard — type→close-immediately → draft key present (the unmount flush), reopen → restored + Start fresh; Start fresh→close-fast → blank key with the discarded title never resurrected; corrupt NaN-slots draft rejected; blank-guests draft restores; invalid "1.5" duration pause holds the last valid draft + reopen restores duration 90 (the W2 write gate live); restored-photos hint present in DOM; demo bell with 40 seeded rows — page-1 30 + footer, load older → 40 footer gone, 27s poll tick while open preserves the deep list, closed-state poll resets + reopen fresh page-1; seeded rows + draft keys cleaned up after; zero console/page errors; R56 E2E (lead): maya wizard skip-write round-trip — type→ts captured, Escape→reopen untouched→+700ms→ts UNCHANGED (skip live) + title restored, one typed char→ts advances (writes resume), Start fresh→reopen→blank key never restores content (documented pre-existing class, reviewer-confirmed at HEAD), host stats "Views to bookings" 0.1% (clamp no-op), zero console/page errors; R57 E2E (lead): maya — blank wizard open +700ms → NO vybe:wizard-draft key (the N1 proof), type → key written with ts+content, manual blank-out → storage keeps the last contentful draft (ts unchanged), Start fresh → key gone and stays gone, host tabs measured 38px rendered (getBoundingClientRect ×3), stats sub-label "5,320 views · 6 bookings" unchanged, zero console/page errors | `docs/archive/rounds/R26.md`; R45–R57 ledgers; R58 E2E (lead): maya — Earnings payout radios tabIndex 0/-1, focus Bank transfer → ArrowRight → PayPal selected AND focused (tabIndex 0, aria-checked true — the roving pattern live end-to-end), payout history "Oct 22, 2026" (shared short), Bookings slot chip "Mon, Nov 23, 4:00 PM" (shared long), zero console/page errors; R59 E2E (lead, fresh browser session — the `errors` list never clears, so a fresh context was required for honest error accounting): payout desktop table (4 columns) + mobile 375px stacked card ("Oct 22, 2026 | PAID | $412.50 | Bank transfer", 286×78.5px in-viewport; post-reviewer-W2 the mobile list scroll-caps at 384px max-height); messages row click → thread renders (role=log + day separators + #chat-scroll-end sentinel) + a live send renders under a new day separator + re-disables send; admin header date "Sunday, November 22 · Nova Reyes" renders via LiveDateStamp and survives a 35s past-tick wait; zero console/page errors across the whole session (the four `null.removeChild` TypeErrors seen mid-session were isolated to `git stash` HMR teardown artifacts — fresh context + a stash-all HEAD test confirmed the app proper clean; devIndicators/strict-mode bisection run and reverted) (`docs/PROGRESS.md`) |
| Production build | fresh clone only (in-session build forbidden) | validated R8 | `docs/ARCHITECTURE.md` "Deployment notes" |

## Known environmental hazards — the OOM re-run protocol

- **Gate-run OOM hazard (environmental)**: the sandbox has killed next-server processes
  under memory pressure while the :3000 dev stack is resident; affected `bun run test` runs
  show pure ConnectionRefused cascades with ZERO assertion failures. Re-run the suite in
  that case (independent reviewer reproduced + cleared this twice in R13; a clean re-run
  was fully green). R20 addendum: the hazard can now produce two consecutive red runs when
  the dev server has ballooned (measured 38% RSS); remediation that worked — recycle the
  dev server (supervisor self-heal, R7a precedent), then re-run green. Process correction:
  never write a gate-evidence record before its referenced run has actually finished (V-18
  was written early and needed corrective record V-19; disclosed in the R20 ledger).
- **Sandbox filesystem rollbacks** can silently destroy uncommitted work and even recent
  commits (R19's original commits were lost this way; disclosed in its ledger). Mitigation:
  keep uncommitted windows short; commit as soon as gates pass.
- **Rollbacks wipe everything outside the platform workspace (recurred 2026-11-23 R66;
  recurred AGAIN 2026-11-26, R67)**: a `/home/z` reset destroyed the standalone repo
  directory entirely — the second time it took the round's UNCOMMITTED work with it (the
  first R67 attempt; re-executed from the remote the same day). Standing mitigation,
  hardened: the remote (`xb3sox/vybe`) is the durable copy — every green state is pushed
  immediately; local trees are disposable and rebuildable from the remote (clone +
  device-flow token); the dev DB / uploads / .env survive in the protected platform
  workspace and are copied forward on rebuild. Discipline: commit per lane, push per
  commit — never hold a whole round uncommitted.
- **Platform-injected `DATABASE_URL` overrides `.env` in child processes**: the sandbox driver
  exports a `DATABASE_URL` into every shell, pointing at the platform-managed workspace. The
  Prisma CLI and `next dev` resolve `process.env` ahead of `.env`, so in a second checkout the
  preflight's `bun run db:push` child targets the WRONG database while preflight then fails
  closed on the missing local file (observed 2026-11-23; the stray push was a schema no-op).
  Rule: in this sandbox, launch any non-platform checkout with an explicit `DATABASE_URL`
  (the E2E orchestrator already sets it for every child; `scripts/backup.ts` reads `.env`
  first for the same reason). Fixed R66 (2026-11-23, user-approved boot-contract change): the
  preflight's `db:push` spawn now receives `DATABASE_URL: dbUrl` explicitly, mirroring its seed
  spawn; reproduced green against the polluted shell — the push landed in the local file, the
  other checkout's database untouched.
- **Private-repo Actions are billing-gated on the owner account**: workflow runs fail before any
  step starts ("The job was not started because recent account payments have failed or your
  spending limit needs to be increased"). User-directed workaround used 2026-11-23 (R66):
  flip the repo public (standard runners are free for public repos), re-run, flip back private
  the moment the run completes — a ~3.5-minute window; that run was the standalone repo's first
  green CI (install + verify + 146/146 E2E + fresh-clone production build). Permanent fix:
  clear the block under GitHub Settings → Billing so private runs need no window.

## Durable-evidence practice (adopted R19)

Evidence captured under gitignore-matched paths (`*.log`, `qa-artifacts/`) silently loses
persistence — the R17 "archived" pre-fix log was never versioned and died with its sandbox
session (gate-caught in R19). Practice going forward: evidence references cite versioned
paths only, or embed the measured numbers + reproduction command (the baselines table above
is the pattern); gitignored artifacts are acceptable only when the ledger itself says so
explicitly (R18 precedent). A durable-evidence home for future gate logs (e.g. a versioned
`docs/archive/rounds/*.log.txt` or force-added artifacts) is a candidate, not assumed —
scoped decision on first real need.

## Targets (improve the system, not the score)

- Change failure rate ↓ — the convention gate exists to retire the doc-drift / elevation /
  origin violation classes from future failure counts; verify the ratio moves across rounds
  (29% at R17 → 21% at R27 → 14% at R43; keep watching).
- Test suite stays additions-only; OOM re-run protocol stays documented and rare.
- Verify chain stays fast (sub-2-minutes); duration recorded per round in the ledger.
- Living docs stay essential-core only (R27: 13 → 8; R43: root back to the four
  ADR-004 entry docs — `TASKS.md` folded into ROADMAP); a new doc needs a reason none
  of the eight homes can carry (ADR-004).
