# VYBE Engineering Constitution

Version 1.1 · 2026-11-15 · R27: doc-home re-points only (no rule scope change,
ADR-004) · Status: Accepted (ADR-001; v1.1 reconciliation ADR-002; docs
homes consolidated ADR-004) · Evidence: `docs/EVIDENCE.md`, round ledgers in
`docs/archive/rounds/`

The operating system for any agent or human changing this repository. It converts **five
engineering pillars** — consolidating eight underlying philosophies into practical,
non-bureaucratic controls — into project-specific rules, each with a real enforcement
mechanism and a verification method. Rules verified by tooling are marked **[automated]**;
rules that rely on process and review are marked **[process]** — the difference is always
explicit.

## 0. Precedence and scope

When documents conflict, authority resolves in this order:

1. This constitution (rules, workflow, Definition of Done)
2. `AGENTS.md` — boundaries, routing, environment facts
3. `README.md` — run/setup facts, demo accounts
4. `docs/ARCHITECTURE.md` — system architecture, security model, accepted trade-offs
5. `docs/PROJECT.md` — product vision, users, requirements
6. `docs/CONVENTIONS.md` — observed code practice
7. `docs/PROGRESS.md` — round-specific mandates, status, and evidence; closed rounds
   archive to `docs/archive/rounds/` (one canonical docs home — no per-round plan files)
8. `docs/DECISIONS.md` — decision index (full ADRs in `docs/adr/`)

Code and docs conflict: code wins, then fix the doc. Scoped documents may tighten a rule,
never loosen one. Justified deviations live in §5 (Exceptions) — anything else is a violation.

## 1. Mandatory workflow

**DISCOVER → BASELINE → UNDERSTAND → PLAN → IMPLEMENT → TEST → REVIEW → VERIFY → DOCUMENT →
DELIVER**

No phase is skipped silently. A skipped phase is recorded `NOT EXECUTED` with a reason.

Two status vocabularies — never mixed:

- **Work items** (product/eng tasks in `docs/PROGRESS.md` and the open-items register in
  `docs/ROADMAP.md`):
  `BACKLOG → READY → IN_PROGRESS → IN_REVIEW → VERIFIED → DONE`, plus `BLOCKED`.
  IN_REVIEW = builder finished, independent review pending; VERIFIED = reviewer verdict
  recorded; DONE = committed with docs reconciled. Dependencies, risks, and acceptance
  criteria are recorded with each meaningful item.
- **Round-ledger phases** (per-round workflow evidence): `INSPECTED · PLANNED · IN PROGRESS ·
  TESTED · VERIFIED · NOT EXECUTED`.
- **Review verdicts**: `PASS · PASS WITH WARNINGS · REJECT` (rule C-G3). Historical ledgers
  (R12–R16) used the equivalent ladder APPROVED · APPROVED-WITH-NITS ·
  CHANGES-REQUIRED/REJECTED — recorded names stand.

Legacy mapping (pre-constitution ledgers): AUDIT+PRIORITIZE → UNDERSTAND+PLAN ·
INDEPENDENTLY VERIFY → REVIEW+VERIFY · RECONCILE → DOCUMENT · REPORT → DELIVER.

| Phase | Required output | Artifact |
| --- | --- | --- |
| DISCOVER | repo inspected; `git status` first; user changes preserved; scattered docs inventoried | ledger findings |
| BASELINE | current gate results + inventory recorded **before** changes — the comparison target for VERIFY; pre-existing failures recorded honestly, never attributed to the round | ledger |
| UNDERSTAND | verified facts separated from assumptions; nearest patterns identified | ledger |
| PLAN | scope, file list, acceptance criteria, approvals needed | ledger (`docs/PROGRESS.md`) |
| IMPLEMENT | minimal diff; conventions followed; Ask-First items approved before protected areas | code |
| TEST | `bun run verify` green; `bun run test` green when behavior changed; browser QA when UI changed; results compared against BASELINE | outputs verbatim |
| REVIEW | independent fresh-eyes review for significant changes; builder never reviews own work | verdict recorded |
| VERIFY | review findings fixed; gates re-run; claims match evidence | ledger |
| DOCUMENT | ledger reconciled; CHANGELOG / ROADMAP / PROGRESS updated; ADR for decisions | docs |
| DELIVER | honest report: evidence, limitations, remaining gaps | report |

## 2. Articles — five pillars

The eight philosophies are consolidated into five pillars; overlapping practices share
controls. Rule IDs (C-*) are stable — ledgers and the convention gate cite them.

### Pillar 1 — Deterministic engineering (Lauren Tan)

#### Article L

- **C-L1 Types and static gates** [automated]. Required: TypeScript `strict`; no `any` in
  new code. Prohibited: disabling checks casually. Enforcement: `tsc --noEmit` +
  `eslint` `no-explicit-any=error`. Verification: `bun run verify` exit 0.
- **C-L2 Validated wire contracts** [process]. Required: every API route zod-parses body and
  params (`intParam()` for query ints). Prohibited: hand-rolled parsing. Enforcement:
  conventions "API route pattern" + review. Verification: independent review; tests.
- **C-L3 Money exactness** [process]. Required: integer cents internally; `centsToDollars`
  only at the wire; inputs validated to 2 decimals. Prohibited: float math. Enforcement:
  conventions + review. Verification: tests assert money math against DB rows (`bun run test`).
- **C-L4 Generated code stays generated** [process]. Required: replicate patterns from
  `docs/CONVENTIONS.md`; check `api-helpers.ts` before new helpers. Prohibited: hand-editing
  `src/components/ui/**` without ledger justification. Enforcement: AGENTS.md Never + review.
  Verification: diff review of `ui/` changes.
- **C-L5 Theme tokens** [automated]. Prohibited: raw `bg-white` on JSX classNames.
  Enforcement: eslint restricted-syntax (DS-2). Verification: `bun run verify` exit 0.
- **C-L6 Elevation policy** [automated]. Required: custom surfaces in `src/components/vybe/**`
  and `src/app/**` use only the sanctioned elevations — `.shadow-rest` (the one static
  featured surface, currently the hero SearchBar) or `shadow-none` resets. There is no hover
  elevation: R49's hover-feedback policy allows color/border/opacity transitions ≤ 200ms only
  (no transform lift/zoom, no hover shadows). Prohibited:
  Tailwind `shadow-*`/`drop-shadow-*` utilities, colored/glow/spread-heavy shadows in that
  scope. Stock `src/components/ui/*` keep library defaults. This supersedes the R14
  border-only mandate (R15 product direction "subtle shadows and borders" won; rationale in
  `docs/CONVENTIONS.md` Visual system). Enforcement: `scripts/check-conventions.ts`.
  Verification: `bun run audit:conventions` (in `verify`).

### Pillar 2 — Context and agent engineering (Anthropic, OpenAI)

#### Article X — Context engineering (Anthropic)

- **C-X1 Just-in-time routing** [automated]. Required: `AGENTS.md` stays the concise entry;
  read only the routed doc needed for the task. Enforcement: routing table in `AGENTS.md`.
  Verification: doc-path existence check in `scripts/check-conventions.ts` — every referenced
  path in routing docs must exist on disk.
- **C-X2 No stale instructions** [process]. Required: docs updated in the same change that
  invalidates them; docs drift is fixed in-round, never deferred silently. Enforcement: round
  reconciliation phase + review. Verification: ledger "docs drift" entries; reviewer checks.
- **C-X3 Scratch context out of git** [automated]. Required: temporary task notes go to
  `CONTEXT.md` (git-ignored). Prohibited: committing scratch notes, dumping transcripts into
  docs. Enforcement: `.gitignore`. Verification: `git status` clean of scratch files.
- **C-X4 Evidence over memory** [process]. Required: commands, outputs, and sources recorded
  in the ledger; claims cite artifacts. Enforcement: review. Verification: ledger quotes
  actual output.
- **C-X5 Emoji-free runtime surfaces** [automated]. Required: `src/**` and
  `mini-services/**` stay glyph-free — lucide icons or icon keys (DS-4 icon system).
  Prohibited: emoji in UI copy, server-rendered strings, or runtime logs. Enforcement:
  `scripts/check-conventions.ts` (non-comment lines). Exception: `scripts/seed.ts` CLI UX
  + community icon data (§5).

#### Article W — Iterative agent workflows (OpenAI)

- **C-W1 Canonical workflow** [process]. Required: run §1 for every task, in order, with
  explicit statuses. Enforcement: `docs/PROGRESS.md` ledger per round. Verification: ledger
  audit during review.
- **C-W2 Approval boundaries** [process]. Required: Ask-First before schema changes, new
  dependencies, `package.json` script changes, security config, breaking changes, destructive
  git/db operations (full list: `AGENTS.md`). Prohibited: proceeding unapproved. Enforcement:
  AGENTS.md boundaries + review. Verification: approvals recorded in ledger.
- **C-W3 Failure recovery** [process]. Required: gate failure → fix root cause → re-run;
  OOM ConnectionRefused cascade (known sandbox hazard, `docs/EVIDENCE.md` OOM re-run
  protocol) → one clean re-run,
  documented. Prohibited: reporting a failed run as passing. Verification: ledger records
  re-runs honestly.

### Pillar 3 — Engineering and code quality (Google, Kent Beck, Martin Fowler)

#### Article G — Engineering discipline (Google)

- **C-G1 Small reviewable changes** [process]. Required: minimal diff scoped to the task.
  Prohibited: drive-by refactors, unrelated modifications. Verification: diff review against
  stated scope.
- **C-G2 Documented decisions** [process]. Required: significant decisions get an ADR in
  `docs/adr/` (context → decision → consequences). Enforcement: workflow DOCUMENT phase.
  Verification: ADR exists and is referenced by the ledger.
- **C-G3 Mandatory independent review** [process]. Required: significant changes are
  reviewed by an INDEPENDENT REVIEWER agent with two separate responsibilities — the
  BUILDER discovers, plans, implements, tests, documents, and provides actual evidence;
  the INDEPENDENT REVIEWER inspects requirements, diffs, source, tests, security
  implications, and acceptance criteria itself (re-runs the gates; never relies solely on
  the builder's summary). The builder never reviews or approves its own work;
  implementation ≠ verification. Verdicts: **PASS** (all critical acceptance criteria
  verified) · **PASS WITH WARNINGS** (no critical issues; minor findings documented) ·
  **REJECT** (important requirements missing/incorrect/unverified — returns to the builder;
  max **3 correction cycles**, then escalate to a human). Never fabricate approval.
  Enforcement: round protocol. Verification: `docs/PROGRESS.md` records reviewer id,
  verdict, and what the reviewer independently re-ran.
- **C-G4 Replicate before inventing** [process]. Required: nearest analog first (route →
  `bookings/route.ts`, view → `views/*.tsx`, logic → `src/lib/`). Enforcement:
  create-feature skill. Verification: review.

#### Article B — Test-driven development (Kent Beck)

- **C-B1 Tests ride with changes** [process]. Required: every new/changed endpoint gets tests
  in `tests/api.test.ts`; suite green before done is reported; suite never shrinks.
  Enforcement: create-feature skill + review. Verification: test counts in ledger vs previous
  baseline; additions-only diff check during review.
- **C-B2 Fast, isolated feedback** [automated]. Required: E2E suite runs on :3100 with a fresh
  seeded `db/test.db` — dev data and :3000 untouched. Enforcement: `tests/run.ts` harness.
  Verification: `bun run test` output.
- **C-B3 Red where appropriate** [process]. Required: bug fixes reproduce before the fix when
  feasible (example: seed P2002 caught by the gate run, R15). Adaptation: visual UI work is
  verified by browser QA, not unit tests — documented, not dogmatic.

#### Article F — Refactoring (Martin Fowler)

- **C-F1 Behavior-preserving and separable** [process]. Required: refactors in their own
  commits or explicit rounds. Prohibited: mixing refactor + feature in one drive-by diff.
  Verification: diff review.
- **C-F2 Debt is tracked, not hidden** [process]. Required: accepted duplications/deferrals
  recorded in `docs/ROADMAP.md` open items with rationale (examples: time-format 4×, retry-block
  variance). Verification: ROADMAP open-items entries exist.
- **C-F3 Dead code out on sight** [process]. Required: unused deps/components removed when
  found (precedents: R12 removed 22 ui components + 9 deps; R17 removed 28 untracked
  scaffold remnants that broke the boot and the gates). Verification: `package.json` diff
  review; importer grep evidence in the ledger.

### Pillar 4 — Delivery performance (DORA)

#### Article O — Systems thinking & delivery metrics (DORA)

- **C-O1 Honest measurement** [process]. Required: metrics computed from real git/test
  evidence in `docs/EVIDENCE.md`, refreshed each round. Prohibited: fabricated numbers,
  vanity metrics without a use, metrics without measurable data. Verification: every number
  cites its evidence source.
- **C-O2 Adapted DORA set** [process]. Deployment frequency, change lead time, change failure
  rate, recovery time — adapted to round-based sandbox delivery (definitions in
  `docs/EVIDENCE.md`). Measured only where data exists; honest N/A otherwise. No monitoring
  infra without justification (sandbox constraint documented there).
- **C-O3 Improve the system, not the score** [process]. Required: reliability changes target
  causes (supervisor, preflight, gates), never metric gaming. Verification: round reports.

### Pillar 5 — Production reliability (Google SRE)

#### Article S — Reliability engineering (Google SRE)

- **C-S1 Boot availability** [automated]. Required: `scripts/preflight.ts` runs before every
  boot (font healing, empty-DB auto-seed that refuses non-empty DBs); `scripts/dev-supervisor.sh`
  restarts crashes (backoff 3s→60s, reset ≥10 min stable). Enforcement: wired into
  `bun run dev` / `bun run start`. Verification: `[dev-supervisor]` markers in `dev.log`.
- **C-S2 Concurrency correctness** [automated]. Required: conditional SQL decrements,
  idempotency keys, `BEGIN IMMEDIATE` for ledger writes (rationale: `docs/ARCHITECTURE.md`
  "Booking concurrency design"). Prohibited: read-then-write slot math. Enforcement: tests
  cover oversell races and idempotent replays. Verification: `bun run test`.
- **C-S3 Observability proportionate** [process]. Required: domain errors via
  `BookingError`/`PayoutError`/`handleError`; supervisor events to `dev.log`. Deferred
  (documented): external telemetry (Sentry) until justified.
- **C-S4 Blameless incident learning** [process]. Required: outages produce root-cause fixes
  and documentation, not blame (precedents: R8 outage → supervisor + frame-ancestors; R13 OOM
  hazard documented with re-run protocol). Verification: CHANGELOG/ledger entries.

## 3. Cross-cutting controls

### SEC — Security

- **C-SEC1 AuthN/AuthZ** [automated]. Required: JWT httpOnly cookie, `requireUser` /
  `requireRole(...)` as the authority per route; edge proxy gate on `/api/admin/*` and
  `/api/host/*`. Enforcement: `src/lib/auth.ts`, `src/proxy.ts`. Verification: RBAC tests.
- **C-SEC2 Input validation** [automated]. Required: zod at every entry; `intParam()` clamps.
  Verification: tests + review.
- **C-SEC3 Injection safety** [automated]. Required: Prisma parameterized queries; no
  string-built SQL. Verification: review; tests.
- **C-SEC4 CSP and headers** [automated]. Required: per-request nonce + strict-dynamic;
  documented header set. Prohibited: weakening CSP without ADR. Enforcement: `src/proxy.ts`,
  `next.config.ts`. Verification: 3 CSP regression tests.
- **C-SEC5 Secrets hygiene** [automated]. Required: secrets only in `.env` (git-ignored,
  0600); `AUTH_SECRET` 64-hex. Prohibited: committing or printing secrets, hardcoded keys.
  Enforcement: `scripts/check-conventions.ts` secret scan over all tracked files.
  Verification: `bun run audit:conventions`.
- **C-SEC6 Rate limiting** [automated]. Required: sensitive endpoints (auth, bookings,
  payments) rate-limited; `clientIp()` trust gated by `TRUST_PROXY`. Verification: rate-limit
  tests incl. `Retry-After`.
- **C-SEC7 PII discipline** [process]. Required: serializers whitelist fields; public surfaces
  PII-free (precedents: `/api/reviews/recent`, `/api/users/[id]`). Verification: tests + review.
- **C-SEC8 Supply chain** [process]. Required: new deps = Ask-First + license verification;
  `bun.lock` committed. Prohibited: unapproved deps, license-restricted components.
  Verification: `package.json` diff review; ledger license notes.
- **C-SEC9 Threat modeling** [process]. Required: per-round security review item against the
  `docs/ARCHITECTURE.md` security model (authn, authz, injection, config, integrity,
  logging); findings to ledger. Full model: `docs/ARCHITECTURE.md` "Security model".
- **C-SEC10 Prompt-injection defense** — N/A (justified exception): the product has no LLM or
  agent-input surface today. Revisit if AI features ship.

### INT — Repository integrity

- **C-INT1 Preserve user changes** [process]. Required: `git status` inspected first; work
  preserved; scope = the task. Prohibited: overwriting unrelated work. Verification: DISCOVER
  findings + diff review.
- **C-INT2 Destructive operations need approval** [process]. Required: Ask-First for
  `db:reset`, deleting `db/custom.db`, history surgery, force pushes. Precedents: stale dev DB
  kept (reseed approval-gated); R15 history defect documented, not rewritten. Verification:
  ledger records approvals.
- **C-INT3 Diff hygiene** [process]. Required: mode-only churn normalized, artifacts
  untracked, `.gitignore` respected. Verification: clean `git status`; reviewer diff scan.

### ARC — Architecture governance

- **C-ARC1 Boundaries and origins** [automated]. Required: all runtime `fetch`/`io`/
  WebSocket URLs relative; chat mini-service reached only via `/?XTransformPort=3003`;
  SPA mounts once at `/`. Prohibited: absolute/port URLs in runtime code. Enforcement:
  `scripts/check-conventions.ts` origin check; browser CSP `connect-src 'self'` as backstop.
  Verification: `bun run audit:conventions`; browser QA.
- **C-ARC2 Wire compatibility** [process]. Required: envelope shape `{ ok, data | error }`
  stable; breaking wire changes are Ask-First. Verification: tests pin envelopes; review.
- **C-ARC3 Safe migration and rollback** [process]. Required: `db:push` (destructive-capable)
  is Ask-First; `0_init` baseline recorded; risky changes carry a rollback path (git revert;
  demo-DB restore = reseed; production DB restore = documented limitation, §5).

### DAT — Data integrity

- **C-DAT1 Schema discipline** [process]. Required: money `Int` cents; unique indexes kept
  (e.g. Availability `[experienceId,startAt]`); relations via Prisma. Verification:
  `prisma validate`/push + tests.
- **C-DAT2 Seed safety** [automated]. Required: seed refuses a non-empty DB (`SEED_FORCE`
  override for intentional reseed). Enforcement: `scripts/seed.ts` guard. Verification:
  guard message in seed output.
- **C-DAT3 Transaction integrity** [automated]. Required: ledger writes take the write lock
  up front; money math verified against DB rows. Verification: `bun run test`.

### PRF — Performance

- **C-PRF1 Query efficiency** [process]. Required: indexes for hot paths; known limitation
  documented (SQLite LIKE scans → Postgres path deferred). Verification: review + ROADMAP
  open items.
- **C-PRF2 Frontend budget** [process]. Required: eager above-fold hero images, fixed aspect
  ratios (CLS), lazy map/carousel mounts, store selectorization. Lab LCP/INP/CLS not
  measurable in-sandbox — justified exception (§5); structural measures are the proxy.
- **C-PRF3 Bundle discipline** [process]. Required: heavy charts lazy; dead deps removed.
  Verification: build validated on fresh clone (R8; sandbox forbids `bun run build`).

### REL — Release engineering

- **C-REL1 Gates before done** [process]. Required: `verify` + full `test` green, then
  browser QA for UI work, in that order, outputs recorded verbatim. Prohibited: reporting
  done with red gates.
- **C-REL2 Environment separation** [automated]. Required: dev :3000 (`db/custom.db`), test
  :3100 (`db/test.db`, own secrets, `.next-test`), production via `next start` (never the
  standalone server). Enforcement: `tests/run.ts`, `package.json` start contract.
- **C-REL3 Production validation** [process]. Required: production build validated on a fresh
  clone when the sandbox permits; evidence recorded (R8). Honest disclosure stands in for the
  sandbox-forbidden in-session build.
- **C-REL4 Post-release verification** [process]. Required: browser matrix light+dark ×
  desktop+mobile minimum 1280/390; published-URL probe when the platform re-publishes
  (currently platform-blocked, §5).

### ACC — Accessibility & compatibility

- **C-ACC1 WCAG 2.2 AA targets** [process]. Required: 16px+ base text, 4.5:1 contrast, 44px
  touch targets, keyboard reach, visible focus, reduced-motion respected. Verification:
  browser QA (R15 verified keyboard reach, 44px picker targets).
- **C-ACC2 Dark mode first-class** [automated]. Required: theme tokens everywhere.
  Enforcement: DS-2 eslint guard + review. Verification: browser QA light+dark.
- **C-ACC3 Platform compatibility** [process]. Required: preview-panel `frame-ancestors`
  allowlist respected; mobile 390 + desktop 1280 minimum matrix; sticky-footer and
  mobile-stacking contracts (`docs/CONVENTIONS.md` DS-5 note) not silently changed.

### COL — Human-agent collaboration

- **C-COL1 Assumptions and uncertainty explicit** [process]. Required: assumptions labeled,
  honest disclosures recorded (ledger "Honest disclosures" pattern).
- **C-COL2 Trade-offs explained** [process]. Required: accepted trade-offs documented with
  rationale (`docs/ARCHITECTURE.md` + ROADMAP open items).
- **C-COL3 Escalate unresolved decisions** [process]. Required: blocked items recorded with
  owner and reason (ROADMAP "Blocked" register), not silently parked.
- **C-COL4 Reviewable changes** [process]. Required: scoped diffs; commit messages state
  what, why, and evidence.

### EVAL — Agent evaluation

- **C-EVAL1 Claimed vs executed** [process]. Required: reports quote actual command output
  verbatim. Prohibited: claiming unperformed checks; reporting UNVERIFIED as PASSED.
- **C-EVAL2 Compliance testing** [process]. Required: independent reviewer re-runs gates and
  spot-checks claims by direct file reading (standing reviewer practice, R13–R15).
- **C-EVAL3 Regression behavior** [automated]. Required: test suite never shrinks; the
  reviewer verifies test diffs are additions-only. Enforcement: suite + review evidence.
- **C-EVAL4 Representative-task rubric** [process]. Required: the create-feature skill's
  acceptance criteria is the recurring evaluation rubric for feature tasks.

## 4. Definition of Done

| Task class | Definition of Done (all items) |
| --- | --- |
| Hotfix | Root cause fixed; `verify` green; targeted tests added/updated; ledger note. |
| Feature / endpoint | create-feature skill DoD: approved scope implemented; `verify` + full `test` green; wire contract as planned; honest report. |
| UI / UX change | Feature DoD + browser QA matrix (light+dark × ≥390/1280) + no dead controls + real data only. |
| Round | Full workflow §1 + independent review verdict recorded + docs reconciled (ledger `docs/PROGRESS.md`, CHANGELOG, ROADMAP open items) + evidence refreshed + honest limitations listed. |

## 5. Exceptions register (justified, reviewed each round)

| Exception | Justification | Rule |
| --- | --- | --- |
| `bun run build` forbidden in sandbox | Platform constraint; R8 fresh-clone validation is the standing production evidence | C-REL3, C-PRF3 |
| No CVE scanner available | Sandbox lacks tooling; dependency changes reviewed manually | C-SEC8 |
| Prompt-injection controls N/A | No LLM/agent-input surface in the product | C-SEC10 |
| Lab perf metrics (LCP/INP/CLS) unmeasured | No lab tooling in sandbox; structural measures shipped + disclosed | C-PRF2 |
| Telemetry (Sentry) deferred | Single-process demo; documented in `docs/ARCHITECTURE.md` | C-S3 |
| `scripts/seed.ts` emoji strings | CLI UX + community icon data (resolved by CommunityGlyph); runtime UI is emoji-free and guarded | C-X5 |
| Postgres/Redis/RTL/payments deferred | Accepted trade-offs with scale triggers, documented in `docs/ARCHITECTURE.md`/ROADMAP open items | C-F2, C-PRF1 |
| Production DB backup/restore undefined | No production DB exists; must be defined before real deployment | C-ARC3 |

## 6. Changing this constitution

Constitution changes are significant decisions: ADR required, recorded in the round ledger,
and the change must state which rules get stricter or looser and why. Tooling changes that
affect gates (`scripts/check-conventions.ts`, `verify` chain, eslint rules) are Ask-First
per `AGENTS.md`.
