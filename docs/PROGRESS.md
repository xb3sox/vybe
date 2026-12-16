# PROGRESS — project status, work items, and the active round ledger

Protocol: canonical workflow `docs/CONSTITUTION.md` §1 — DISCOVER → BASELINE → UNDERSTAND →
PLAN → IMPLEMENT → TEST → REVIEW → VERIFY → DOCUMENT → DELIVER. One round per ledger; closed
ledgers move to `docs/archive/rounds/` (latest: `R58.md`; the R19/R20/R22 ledgers
joined at R27 close, R27–R33 at R34 close, R34–R42 at R43 close, and each later
ledger at its next round's close — see the "Closed rounds" index at the bottom).

Two status vocabularies, never mixed (constitution §1):

- **Work items** (the tables below and the open-items register in `docs/ROADMAP.md`):
  `BACKLOG → READY → IN_PROGRESS → IN_REVIEW → VERIFIED → DONE`, plus `BLOCKED`. IN_REVIEW =
  builder finished, independent review pending; VERIFIED = reviewer verdict recorded;
  DONE = committed with docs reconciled.
- **Round-ledger phases** (the round sections below): `INSPECTED · PLANNED · IN PROGRESS ·
  TESTED · VERIFIED · NOT EXECUTED`.

---

## Project status (updated at each round close)

- Milestone: Round 67 — B1 + A5-H1 BUNDLE SHIPPED (register anti-enumeration
  wire change + email-verification journey + mailer seam + the
  reviewer-found login timing-oracle fix): the 409-on-taken-email +
  session-on-success pair (two enumeration oracles) replaced by a strictly
  shape-identical generic 201 on both branches; register mints no session;
  EmailVerificationToken (single-use atomic claim, 24h TTL, one-live-token
  supersede) + /?verify= deep link + session-gated resend + the
  "Check your inbox" confirmation + a quiet navbar nudge pill for unverified
  signed-in users (SOFT verification — the account stays fully usable);
  welcome step moved to first login (account-scoped welcomeSeenAt, pre-R67
  accounts grandfathered by the migration backfill); mailer seam = the single
  transactional-email choke point (dev log transport; SMTP provider account
  = documented ops residual). Reviewer agent-87bda881 PASS WITH WARNINGS —
  all actionable findings landed in-cycle incl. the pre-existing cost-10
  seed-hash login timing oracle (seed cost 12 + transparent re-hash on
  successful login). Gates: verify EXIT=0 x2 + suite 150/150 x2 (the 4-test
  verification journey added; every register fixture now signs in
  explicitly) + browser E2E golden paths zero errors. Round note: the first
  attempt was lost to the second full sandbox wipe (2026-11-26, uncommitted)
  and re-executed from the remote. Previous: R66 (repo re-foundation). Next:
  the drained register (RTL A5-M7 Ask-First, UTC dates = documented design,
  cross-process rate-limit state = Redis/Later) — see `docs/ROADMAP.md` Next. (user "continue, check
  mission control for remaining work"): the two register heads from the
  Mission Control sweep executed in 2 parallel lanes on disjoint files —
  admin overview server-side pagination/search/status params (the R63
  disposition's "lane-sized round on its own") + conversation
  archive/block (the A4-M3 "next schema round's head item"; migration
  3_r64 + BlockedUser model) — adversarial reviewer SHIP-WITH-FIXES →
  all findings landed in-cycle (2 MAJOR client-contract fixes + in-tx
  block-race hardening + migration bookkeeping restore + nits) → verify
  EXIT=0 ×2 + suite 146/146 ×2 + browser E2E golden paths green
  (incl. cross-session block-wall proof). Previous: R63 (register-drain
  wave 1). Next: the drained register (RTL, email delivery, test-update
  rounds — see `docs/ROADMAP.md` Next).
- Product: VYBE social experiences marketplace — feature-complete demo (vision, users,
  requirements: `docs/PROJECT.md`).
- Mission Control (R18, ADR-003): persistent project state in git
  (`project-state/state.json`, zod fail-closed), single-writer CLI `scripts/mc.ts`,
  read-only `GET /api/mission-control`, floating widget + side panel mounted at the SPA
  root. Evidence freshness is commit-based (+14 days); `mc.ts reconcile` re-runs gates and
  auto-reopens affected milestones on regression. Overall readiness computes honestly
  NOT READY while mandatory gates G-INFRA/G-DEPLOY/G-MON/G-BACKUP/G-PERF are unmet.
- Evidence-integrity erratum (R19, gate-caught): the R17 pre-fix verify log was never
  version-controlled (matched by the `*.log` gitignore rule) and is unrecoverable; living
  docs corrected, historical records preserved verbatim, durable-evidence practice
  adopted (codified in `docs/EVIDENCE.md`).
- Last verified state (2026-11-22, R64): `bun run verify` EXIT=0 ×2 (tsc
  + eslint 0 + conventions — 265 tracked files); full suite 146/146 ×2
  (post-lane + post-review-fixes; the standing OOM discipline — dev
  server paused for the test window, restarted after); browser E2E
  (agent-browser, via the :81 gateway — the chat socket needs the
  XTransformPort forwarding a direct :3000 hit cannot do): admin
  server-tab surfaces (`?tab=users&q=maya` → single-row page, status
  pill → `&status=SUSPENDED` filtered fetch, Load more → composite
  keyset cursor `status|createdAtIso|id`, and post-RV-F1 the short-page
  button correctly hidden + one exact-total disclosure) · guest archive
  round trip (row affordance → "Archived (1)" drawer → unarchive → live
  list restore) · block round trip both directions (Ban + AlertDialog →
  banner + disabled composer + toast → unblock; cross-session: partner
  blocks → sender's bubble turns "Not delivered" + "You can no longer
  message this user" toast + zero delivery to the partner's session) ·
  live socket send delivered cross-session — **zero console/page
  errors**; reviewer agent-26a091a9 SHIP-WITH-FIXES (2 MAJOR + 1 MINOR +
  5 NIT, all landed in-cycle) → re-verify + re-test green.

- Blockers: see work items below + the Blocked register in `docs/ROADMAP.md`; the live
  blocker view is Mission Control itself (`bun scripts/mc.ts show`).

## Work items (pipeline)

| Item | Status | Evidence / blocker |
| --- | --- | --- |
| R17 operating-system reconciliation | DONE | committed `16c35be`; reviewer PASS WITH WARNINGS (0 blockers); ledger archived `docs/archive/rounds/R17.md` |
| R18 Mission Control | DONE | committed `db065cc` + `f530dc0`; reviewer PASS WITH WARNINGS, 0 blockers (agent-c067f4bb); ledger archived `docs/archive/rounds/R18.md` |
| R19 evidence-integrity repair | DONE | re-delivered `258f0d5` + `6d5e286` after the sandbox-rollback incident; reviewer PASS WITH WARNINGS, 0 blockers (agent-385c80e2); ledger + plan `docs/archive/rounds/R19.md` |
| R20 homepage UX review round 2 | DONE | committed `9c1b5d3`; versioned audit replaced the lost chat-only R15 list (8 items implemented, 2 deferred); reviewer PASS, 0 blockers (agent-9327d1ba); ledger + plan `docs/archive/rounds/R20.md` |
| Visual rhythm round: section-heading scale system (#5) + rail wayfinding (#8) | DONE | committed in R22 (ledger `docs/archive/rounds/R22.md`): RailSection.tsx SectionHead-based headers + all-viewport BrowseAllAction; FAQ/reviews/final-CTA wave in the same round; design review PASS WITH WARNINGS, 0 blockers (agent-fb5c4825) |
| Register 409 enumeration | DONE | R67: B1 + A5-H1 bundle — generic shape-identical register 201 (no session mint, no 409) + the email-verification journey + mailer seam; MC B1 RESOLVED (H-120), MC-603 VERIFIED (V-45); suite 150/150 x2 |
| Dev-DB reseed (stale demo data predates communities) | DONE | R28: user-approved destructive refresh; seed counts verbatim in the R28 ledger; browser + API probes clean |
| Published-domain re-registration | BLOCKED | platform-side action, not app work (MC B3) |
| qa-artifacts eslint noise (3 warnings) | DONE | R28: `qa-artifacts/**` added to `eslint.config.mjs` ignores under the user's explicit approval; `bun run lint` fully clean (0 warnings) |
| Production backup/restore definition | DONE | R66: `scripts/backup.ts` + `docs/ARCHITECTURE.md` "Backups and restore"; drilled locally (backup → verify → guard refusal → restore → 15 users back); MC B4 RESOLVED (H-117); G-BACKUP stays UNVERIFIED until a production-host drill |
| Fresh-clone production build validation | DONE | R66: first live CI run on `xb3sox/vybe` (2026-11-23) — install (frozen lockfile) + verify + 146/146 E2E + production build all green on a fresh clone; MC B5 RESOLVED (H-119); workflow hardened (bun pinned, least-privilege permissions, SHA-pinned actions) and re-validated green |
| Content-based evidence staleness (Mission Control) | BACKLOG | `docs/ROADMAP.md` open items — R18 note (per-record file scoping beyond commit+14d freshness) |
| Secret-scan widening (non-hex literals) | BACKLOG | `docs/ROADMAP.md` open items — R16 note (false-positive analysis first) |
| Numeric-drift pattern adoption (reproduction commands in docs) | DONE | `docs/EVIDENCE.md` embeds measuring commands (R16; refreshed at R27 — the 39-route drift was caught and fixed by it) |
| R30 journey-redesign program (audits → register → P1/P3 fixes) | DONE | committed `f1d74b9` + follow-through; reviewer PASS WITH WARNINGS 0 critical (agent-ace9ddcb), F-1..F-8 dispositioned in the ledger; V-28/V-29 gate evidence at the round HEAD; `f1d74b9` later LOST to the third env rollback — the R30 app tree physically lives in the amend artifact `3b70550` (stale R29 message, tree-verified), disclosed in the R30 VERIFY addendum |
| R31 community↔experience bridge (B-1, P5 HIGH) | DONE | re-landed `cf61835` after the third env rollback; reviewer verdict + gates in the archived ledger `docs/archive/rounds/R31.md`; tests 133/133 |
| R32 community member list (B-2, P5 HIGH) | DONE | committed `c204d10`; tests 134/134; ledger archived `docs/archive/rounds/R32.md` (R34) |
| R33 pre-event reminders (B-3, P4) + R32 post-review follow-ups | DONE | committed `25eadce`; tests 138/138; adversarial reviewer agent-4315dd6b PASS WITH WARNINGS; ledger archived `docs/archive/rounds/R33.md` (R34) |
| R34 documentation streamline (docs only; user mandate) | DONE | this round; seven ledgers archived byte-verbatim (byte-diff identical ×7); PROGRESS 79,946 → 17,220 bytes; `bun run verify` EXIT=0 before + after; ROADMAP/TASKS refreshed via subagents; reality-audit drifts (41 routes + 7 stale claims) fixed |
| R35 repository excellence (user mandate) | DONE | this round; audits A-1–A-4 → remediation (poll guard, dead code, placeholder-secret fail-closed, take caps, typed wheres) + 5 tests (138→143) + hygiene (upload/ untracked 5.2MB, shots/ 3.3MB + db-repair deleted, 12 Radix deps removed); reviewer agent-dbdfb261 PASS WITH WARNINGS → cycle-1 fixes applied; verify EXIT=0; lint 0 warnings |
| R36 full-product QA audit (user mandate) | DONE | this round; 9 QA dimensions × 4 audit subagents + browser matrix → 54 findings, ~40 fixed; reviewer agent-514e2c69 PASS WITH WARNINGS; verify EXIT=0 + 143/143 post-cycle-1 |
| R37 cross-page visual consistency (user mandate) | DONE | this round; Messages shift root-caused to 2 mechanisms (lazy-chunk skeleton mirror, scrollbar-gutter) + Home fixes (rail chip ladder, mobile composer clearance); frozen-skeleton probe; gates EXIT=0 + 143/143 |
| R38 visual consistency follow-through (user mandate) | DONE | this round; 3 further Messages mechanisms (container-scoped autoscroll, min-h-16 header, absolute nav badge) + Home loading-state CLS (ReviewsSkeleton, card skeleton rows, hero stats) + Footer dead-links repair; reviewer agent-eddc1f86 PASS WITH WARNINGS 0 blockers; verify EXIT=0 + 143/143 + mc GREEN H-69 |
| R39 booking round (B-8 + B-9 + QA2-3) | DONE | this round; reviewer agent-b14565ff PASS WITH WARNINGS 0 blockers (W1/W2/W5 fixed in-cycle); verify EXIT=0 + 143/143; amendment money ledger proven live increase→decrease→cancel |
| R40 booking round follow-through (B-7) | DONE | this round; reviewer agent-32984639 PASS WITH WARNINGS 0 blockers (W3 fixed in-cycle); verify EXIT=0 + suite 143/143 ×3 (implementation, post-review, post-remediation); check-in→completion→review loop proven live desktop+mobile; REG-GATE H-72 incident remediated via the R28–R39 post-commit pattern (V-38..V-44, H-82, H-83, be23b41) |
| R41 community RETURN loop (B-4) | DONE | committed `fdc5b0b`; reviewer agent-fb4341df PASS WITH WARNINGS 0 blockers (W1/W2 fixed in-cycle); gates EXIT=0 + 145/145 ×2; ledger archived `docs/archive/rounds/R41.md` (R43) |
| R42 P4 polish pair (B-13 + B-19) | DONE | this round; reviewer agent-c604305e PASS WITH WARNINGS 0 blockers (W1/W2/W3 fixed in-cycle); verify EXIT=0 + suite 145→146 green ×4 (incl. two consecutive unloaded-sandbox runs); browser-verified desktop+mobile; exp-create limiter 15→30/min drift repair (17 hostA creations vs 15/min — measured) |
| R43 documentation re-consolidation (docs only; user mandate) | DONE | this round; reviewer agent-550acd0e cycle-1 REJECT (blocker: pre-written gate-evidence cells, the V-18 class) → findings fixed in-cycle → cycle-2 PASS WITH WARNINGS, 0 blockers; verify EXIT=0 ×3 (240 files) + suite 146/146 + mc reconcile GREEN (H-90); browser sanity clean; 9/9 archives byte-verbatim + snapshot sha-verified |
| R44 landing/detail UX simplification (user mandate; Airbnb-pattern, visual only) | DONE | this round; audit agents 936f3ace/1ac0c857; reviewer agent-e8706693 cycle-1 PASS WITH WARNINGS, 0 blockers (W1 CLS + W2 wording + N1/N3/N4/N5 fixed in-cycle; N2 dispositioned per house pattern); verify EXIT=0 (re-run by the reviewer) + suite 146/146 (re-run clean ×2 after one transient cold-boot fail); browser-verified desktop+mobile; fold measured: hero ~580→286px, first card row ~780→493px @1440×800; post-commit reconcile pending |
| R45 application-wide UX simplification (user mandate; Airbnb-pattern, visual only) | DONE | committed `0c3ea51` + close-out `9954f8f`; ledger archived `docs/archive/rounds/R45.md` (R46 close); reviewer agent-83c600d3 PASS WITH WARNINGS, 0 blockers; gates EXIT=0 ×2 + 146/146; post-commit reconcile H-94 |
| R46 booking journey polish + wishlist reachability (approved improvement plan; Airbnb-checkout patterns) | DONE | this round; implementers agent-e2d9246a/agent-d9785244; reviewer agent-042d92ea PASS WITH WARNINGS, 0 blockers (W1 fixed in-cycle, W2 discharged by the post-edit suite run); verify EXIT=0 ×2 + 146/146 post-last-edit; browser E2E golden path VYB-ZMCMFM + wishlist replay; REA MCP verification executed (decision 1b, evidence in ledger); post-commit reconcile pending |

---

## Round 67 — B1 + A5-H1 bundle (register anti-enumeration + email-verification journey + mailer seam) — ledger

- Trigger: user "go" on the R66 disposition's recommended bundle (B1 register
  409 enumeration — "Ask-First wire change" — bundled with A5-H1, the
  email-verification product decision). **Round incident**: the first R67
  attempt was destroyed by the SECOND full sandbox wipe (2026-11-26 — the
  EVIDENCE hazard, hit again) with its work uncommitted; the workspace was
  rebuilt from the remote (device-flow token; clone at 1a1b293), the dev DB +
  uploads + .env recovered byte-exact from the protected platform copy
  (my-project), and the round re-executed in full. Commit discipline
  tightened accordingly (short windows, immediate push).
- Phases: PLANNED · IMPLEMENTED · REVIEWED · FIXED · TESTED · VERIFIED.
- Agents: lead (schema + migration + wire contract + dispatch + test update +
  review fixes + docs + MC) → Lane-A engineer agent-a16a9e7a (API: mailer,
  register rework, verify-email, resend, me/profile) · Lane-B engineer
  agent-f9903c2e (client: store/types, AuthModal mode machine, welcome move,
  VerifyEmailNotice, VybeApp deep link) → adversarial reviewer agent-87bda881
  (PASS WITH WARNINGS — 0 CRITICAL, 1 pre-existing MAJOR + 5 MINOR + 4 NIT;
  all actionable landed in-cycle). Lane discipline held: disjoint file sets.

### What shipped

- **Schema + migration 4_r67_email_verification**: `User.emailVerifiedAt` +
  `User.welcomeSeenAt` (nullable) + the `EmailVerificationToken` model;
  hand-written SQL mirroring db push (R63/R64 house pattern) + the pre-R67
  `welcomeSeenAt` grandfather backfill (existing accounts never meet the
  welcome step as a surprise). Dev-DB bookkeeping: `_prisma_migrations` was
  found ABSENT entirely post-wipe — recreated prisma-identically for all five
  migrations (R63-drift class, disclosed; `migrate status` green).
- **B1 wire change** (`register/route.ts`): the strict generic response —
  shape-identical 201 `{verificationSent:true}` on both branches, DUMMY_HASH
  bcrypt parity, branch-shared expired-token GC (RV-M3 — the taken branch
  performs no other writes), P2002 race → taken-branch semantics, NO
  createSession. The register 409 test pin replaced by a STRONGER generic-
  shape pin (byte-equal body, no cookie, no session, original password
  survives, attacker password rejected).
- **Verification journey**: `POST /api/auth/verify-email` (atomic single-use
  claim mirroring reset-password; friendly 400s; NO session mint) ·
  session-gated `POST /api/auth/verify-email/resend` (5/15min per user,
  already-verified 400, supersede kills the previous link) · `/?verify=`
  deep link (param stripped; one-shot POST effect) · me/profile serializers
  (`emailVerifiedAt`, `welcomeSeenAt`, `welcomeDone`).
- **Mailer seam** (`src/lib/mailer.ts`): the single transactional-email choke
  point — `buildVerificationEmail` + `sendMail` (dev LOG transport, no new
  dependency; SMTP/provider wiring documented as the ops residual).
  `VYBE_DEV_RESET_TOKENS` re-purposed as the ONE dev-token surfacing gate;
  forgot-password now imports the shared helper (RV-M5).
- **Client**: AuthModal "Check your inbox" register confirmation (dev panel
  navigates the REAL /?verify= deep link) · verify mode (pending/ok/error
  panels with aria-live) · welcome step moved to first login — both exits
  stamp `welcomeDone` (the Lane-B skip-stamp flag, fixed by the lead) ·
  `VerifyEmailNotice` navbar pill (AlertDialog confirm + dev panel +
  [R48-c] focus restore) · store "verify" mode + `startEmailVerify`.
- **Reviewer fixes in-cycle**: RV-M1 the pre-existing login timing oracle
  (cost-10 seed hashes ≈ 88ms vs unknown-email ≈ 300ms — the D-F4 parity
  claim never held for seed rows): seed cost 12 + transparent cost-12 re-hash
  on successful login (best-effort). RV-M2 account deletion now kills live
  verification tokens (tombstone cannot be verified). RV-M3 GC parity.
  RV-M5 shared dev gate. RV-N1 refreshUser after a signed-in verify so the
  pill clears without a reload. RV-M4 grandfather backfill (above).
- **Test-update round** (the sanctioned churn): every register fixture signs
  in explicitly (`signIn` helper, asserted); the 3 sites reading
  `reg.json.data.id` re-pinned (DB lookup / login payload); chat
  `newChatUser` signs in + reads the id from login; the payout test's
  booking moved to guestC (guestB's 12/min book: bucket now carries 13 suite
  bookings — R67's extra logins shifted the pacing so the 12th-in-window
  429'd; de-fragility, honestly commented).

### Gates & evidence

- `bun run verify` EXIT=0 ×2 (post-lanes, post-review-fixes; 255 tracked
  files). Each lane agent also ran it green at land time.
- Full suite **150/150 ×2** (api 130 + mc 12 + chat 8) — 146 → 150 with the
  4-test "Email verification journey" (generic shape + dev URL completes
  verification + no session anywhere on the register path; single-use +
  forged + malformed; resend gating/supersede/refusal; welcomeDone stamp).
  OOM discipline held (dev paused for each window, restarted after).
- Browser E2E (agent-browser, 1280×800 + 375×812): register → "Check your
  inbox" + dev "Verify email now" → real /?verify= deep-link → "Email
  verified" → sign-in → welcome step (first login) → skip (no re-show on
  second login); unverified pill → AlertDialog → Send link → dev panel →
  verify → re-login pill GONE; duplicate-email register → IDENTICAL generic
  panel (no 409, no "already exists"); mobile 375 no horizontal overflow;
  zero page errors / zero console errors.
- MC: B1 RESOLVED (H-120), activity H-121, MC-603 VERIFIED (V-45, H-122/123).

### Dispositions (register items NOT executed, with reasons)

- **SMTP/provider account**: external (ops) — the seam + all call sites are
  in place; wiring a real transport is a credentials task, not code.
- **Arabic/RTL (A5-M7)**: still Ask-First (next-intl + product scope).
- **UTC-vs-local notification dates**: documented [A4-11] design — product
  decision, unchanged.
- **Cross-process rate-limit shared state**: the Redis/Later item, unchanged.
- **B3 domain re-publish**: owner action, unchanged.
- RV-N3 (AlertDialog footer 36px buttons): house-wide AlertDialog pattern —
  not new to this round, left unchanged. RV-N2 (deep-link strip drops the
  hash): mirrors the pre-existing /?reset= pattern exactly. RV-N4 (post-create
  tokenHash P2002): 256-bit collision, unreachable.

---

## Round 66 — repo re-foundation (standalone repo + first live CI + B4 backup tooling) — ledger

- Trigger: user "focus on cleaning and organizing the repo" → "ensure to update the repo and
  work on it" → "switch repo to public then flip it back to fix limit issue for the ci".
  Mid-round the sandbox reset `/home/z` and destroyed the standalone repo directory (the
  EVIDENCE.md rollback hazard, hit for real); rebuilt from the source workspace + the remote.

### What shipped

- **Standalone repo** (`xb3sox/vybe`, private): the R65 source tree minus sandbox-only
  scaffolding (`.zscripts/`, `examples/`, `tests/*-runtime-*.sh`) and import-verification
  artifacts (`tsconfig.verify-b.json`, `.next-verify-b`/`.next-buildcheck` tsconfig includes);
  operational layer imported byte-exact (docs, scripts, E2E suite, chat mini-service,
  Mission Control state, CI workflow, lockfile); `.gitignore` deduped + organized; package
  renamed `vybe`; dead `examples/`/`skills/` ignores dropped. Pushed over the 9-commit import
  history (`1137364..8d96fe0`).
- **B4 — backup/restore**: `scripts/backup.ts` + `docs/ARCHITECTURE.md` "Backups and restore".
- **CI live + hardened**: first green run on a fresh clone; bun pinned 1.3.14,
  `permissions: contents: read`, actions SHA-pinned (the R28 nits).
- **Convention gate C-CI1**: tracked workflow files must parse (Bun.YAML) — added after an
  inline nested mapping (`permissions: contents: read` on one line) got a run rejected at
  creation; negative-tested against the broken form.
- **Mission Control**: `mc set-activity` command (narrative refresh through the sanctioned
  mutator); the activity narrative is current for the first time since R33.
- **Preflight boot fix** (user-approved): the `db:push` child now receives the resolved
  `DATABASE_URL` explicitly — an inherited platform-injected value can no longer redirect the
  push to another checkout.
- **AGENTS.md**: communication-style directive (user directive 2026-11-23).

### Gates & evidence

- `bun run verify` EXIT=0 at every land (255 tracked files; tsc + eslint + conventions incl.
  C-CI1).
- Full suite 146/146 (126 api + 12 mc + 8 chat) on the rebuilt tree — `mc reconcile
  --with-tests` (H-116); the first attempt hit the documented OOM class (api 126/126, zero
  assertion failures) and went green twice after the protocol's dev-server recycle.
- CI run #2 (rerun) success: all 7 steps incl. the fresh-clone production build → MC B5
  RESOLVED (H-119); run #4 success on the hardened workflow (`8d96fe0`).
- B4 drill (2026-11-23): backup 616 KB / 15 users → integrity ok + sha256 match → simulated
  loss → running-app guard refused (exit 1) → forced restore → integrity ok, 15 users →
  preflight probe green → MC B4 RESOLVED (H-117).
- Preflight fix reproduction: polluted shell (`DATABASE_URL` pointing at the other checkout),
  no override → the push landed in the local file, the other database untouched.

### Dispositions (register items NOT executed, with reasons)

- **Register 409 enumeration (MC B1)** — stays BLOCKED: the record's own recommended
  resolution is the email-verification product decision; a generic response needs an
  out-of-band channel (no email provider yet — A5-H1). Recommended bundle: B1 + A5-H1.
- **Published-domain re-registration (MC B3)** — owner action; unchanged.
- **Private-repo Actions billing** — owner action (Settings → Billing); until cleared every
  CI validation needs the temporary-public-flip window (EVIDENCE.md hazards).
- **G-BACKUP** — stays UNVERIFIED until a restore drill on the production host.

---

## Round 65 — register-drain wave 3 (the test-update round + public-GET cache + search URL-addressability + JWT sliding renewal) — ledger

- Trigger: user "continue, check mission control for remaining work" —
  the MC sweep (`mc.ts show` + milestone statuses + the ROADMAP Next
  register) classified the post-R64 remainder: FIVE in-session-
  executable items (A4-D8, A4-D12 — the two R63-deferred test-pinned
  items whose "test-update round" is now the sanctioned work; A5-M8 +
  the QA4-2 churn; A5-M5; A5-L9) versus the Ask-First/platform-side
  rest (A5-H1 email, A5-M7 RTL, B1/B3/B4/B5 + the five unmet gates,
  UTC-vs-local dates = documented product decision). The R63/R64
  precedent applied: drain the register heads directly, 4 parallel
  lanes on disjoint files.
- Phases: PLANNED · IMPLEMENTED · REVIEWED · FIXED · TESTED · VERIFIED.
- Agents: lead (MC sweep + plan + dispatch + gates + review fixes +
  docs) → Lane-A engineer agent-a2c06b6a (conversations routes + the
  pinned-assertion updates) · Lane-B agent-bdf6dba8 (api.ts matcher +
  route cache headers + fail() no-store) · Lane-C agent-a03c4b4c
  (store/VybeApp/DiscoverView hash grammar) · Lane-D agent-350803a7
  (auth sliding renewal) → adversarial reviewer agent-567e7bbe (PASS
  WITH WARNINGS: 0 CRITICAL, 0 MAJOR, 3 MINOR + 5 NIT — M1/M2/M3+
  N4/N1/N2 all landed or dispositioned in-cycle by the lead). Lane
  discipline held: 13 files, zero cross-lane hunks.

### What shipped (13 files, +~300 net)

- **A4-D8 bare-conversation recipient notification**: the HostDashboard
  "Message guest" flow posts {partnerId, experienceId} with NO
  firstMessage — a bare create minted nothing, so the recipient never
  learned the thread existed. Now the "New conversation from X"
  MESSAGE badge (mirror of the [A1-6] "New message from ..." grammar,
  body null, thread link) mints INSIDE the create transaction
  (R65-M1 review fix — original land was post-tx, where a failed
  insert + client retry would resolve created:false and silently skip
  the badge forever; in-tx the row and badge land or vanish together).
  The created gate gives the [R62-D] repeat-CTA dedupe for free;
  block-wall/partner-ACTIVE gates precede it unchanged.
- **A4-D12 split rate-limit budgets**: HTTP-fallback message send
  30→10/min (socket keeps 30 in chat-service) — the R63-reverted
  mitigation re-landed now that its pin is updated: [E-F2] 14→9 sends
  (keeps partial-page coverage 5+4) + an exact-wall pin after the
  pagination walk (10th send 201, 11th 429 — a regression to 30/min
  goes red) + the flood probe fixed (R65-N4: it read the nonexistent
  `.data.id` — every "send" since R63 hit `/api/conversations/
  undefined` and tripped the limiter over 404s; now a real send-path
  probe pinning sent===10). chat.test.ts probes re-anchored on title
  grammar ("New message from" vs "New conversation from") so the
  bare-conv badge cannot shadow them, plus a positive conv-badge
  assertion in the live-recipient test.
- **A5-M8 public-GET cache + QA4-2**: Cache-Control public max-age=60
  on the PROVABLY viewer-independent 200 shapes — no-hostId experiences
  browse (where unconditionally APPROVED; select whitelist,
  serializers take no viewer input), reviews/recent (zero session
  reads, PII-whitelisted author select), meta (pre-existing 30s+SWR);
  the ?hostId= personalized shape is private,no-store at the route AND
  carved out of the client matcher; recommendations + communities
  SKIPPED with reasons (interests scoring / joined flags = per-viewer
  bodies). apiRaw switches cache no-store→default for the exact-path
  allowlist so the browser honors the server headers — QA4-2's ~6
  Discover remount GETs replay from the HTTP cache (resource-timing
  proof: transferSize=0 CACHED entries; honest scope R65-N1: the
  dateFrom=now time-windowed rails and personalized GETs still hit
  the network). fail() stamps no-store on every error response (a
  429/422 can never pin), and X-Total-Count replay from cache is
  disclosed in api.ts.
- **A5-M5 search URL-addressability**: `#/discover?search=<enc>` —
  decodeHash/encodeView grammar (the `?` split precedes the `/`
  grammar; every app-written route escapes dynamic parts so the strip
  is byte-compatible; N2 hand-edited edges disclosed in-code),
  View.search transport field, syncFromHash boot seed (before the
  splash lifts — first grid fetch carries q), syncSearchHash
  replace-mode mirroring riding the ONE existing 220ms debounce (no
  search-history spam — deliberate, documented), VybeApp hashchange
  adoption (absent param clears the query — the URL is the
  addressable truth), navigate() discover-target search inheritance
  (logo/tab clicks cannot silently strip a live search).
- **A5-L9 JWT sliding renewal**: maybeSlideSession on the
  /api/auth/me authenticated success branch — jwtVerify re-validates
  signature+exp+sub+ver, re-mints a fresh 7d session via createSession
  when remaining lifetime < 3.5d (half of SESSION_DAYS=7); weekly-
  active users never hit the wall; best-effort swallowed twice
  (helper + call site); revocation-safe (logout's tokenVersion bump
  makes a renewed stale-ver token fail the very next getSessionUser);
  cookie maxAge resets in lockstep; login/register/logout flows
  untouched.

### Review fixes landed in-cycle (agent-567e7bbe)

- M1 atomic badge mint (above). M2 [E-F2] exact-wall pin. M3 cache-
  posture pins in EXISTING tests (the R62 re-fixture precedent — no
  new test files): experiences dateFrom test asserts public,max-age=
  60 on the anonymous 200 + private,no-store on ?hostId=; the R15-B
  reviews feed test asserts its header. The isPublicCacheableGet unit
  block was dispositioned under the standing no-test-code policy —
  the server headers are pinned, the client matcher is pinned by the
  browser resource-timing evidence. N1 honest-scope QA4-2 comment.
  N2 decodeHash edge disclosure. N3 (ver-less tokens can't renew —
  unreachable today) + N5 (pre-existing R62 firstMessage failure
  gate) dispositioned unchanged.

### Gates & evidence

- `bun run verify` EXIT=0 ×2 (pre-review, post-review-fixes; tsc +
  eslint + conventions OK — 268 tracked files; each lane agent also
  ran it green at land time).
- Full suite 146/146 ×2 post-review-fixes (126 api + 12 mc + 8 chat);
  one transient cold-boot fail in the first post-fix run (the
  documented class — the same test family that flaked pre-review;
  clean on both re-runs). OOM discipline held (dev paused for the test
  window, restarted after via the double-fork supervisor).
- Browser E2E via the :81 gateway: / renders 30 cards zero console
  errors; `#/discover?search=desert` deep-link boots with q applied
  ("Results for 'desert'", 1 matching card); navbar search "salsa" →
  URL mirrors `#/discover?search=salsa`; Back-from-detail restores
  the search state; view-switch round-trip preserves it; cache
  replay proven via performance resource-timing (meta/recent/
  experiences CACHED transferSize=0); server headers curl-verified
  (public max-age=60 ×2 routes, private no-store on hostId); the
  A4-D8 badge end-to-end in two browser sessions (bare create via
  the page-context fetch → recipient session bell "New conversation
  from Alex Rivera" → notification deep-link → thread renders with
  composer); JWT renewal not browser-provable (needs an aged token)
  — covered by the suite's auth-path pins + reviewer code analysis.
- dev.log clean across the E2E window (all 2xx/4xx expected, zero
  runtime errors; the EADDRINUSE line is the supervisor's restart
  loop artifact).

### Dispositions (register items NOT executed, with reasons)

- Forgot-password email delivery (A5-H1): Ask-First (SMTP provider +
  secrets). Arabic/RTL (A5-M7): Ask-First (next-intl + product
  scope). B1 register-409 enumeration: the email-verification
  product decision (Ask-First). UTC-vs-local notification dates:
  documented [A4-11] design — a product decision. Cross-process
  rate-limit shared state: the Redis/Later item (the disclosed
  40/min alternating residual is pinned in-code). B3/B4/B5 + the five
  unmet release gates: platform-side, not app work. QA4-2 residual
  rails (time-windowed URLs, personalized GETs): recorded on the Next
  register with the anonymous-variant candidate.

---

## Round 64 — register-drain wave 2 (admin overview server pagination/search · conversation archive/block) — ledger

- Trigger: user "continue, check mission control for remaining work" —
  the Mission Control sweep (`mc.ts show` + milestone remainingWork +
  the ROADMAP Next register) classified the outstanding work: the two
  register heads are in-session executable (admin overview
  server-side pagination/search/status params — "a lane-sized round on
  its own" per the R63 disposition; conversation archive/block — "the
  next schema round's head item"); everything else is Ask-First gated
  (email delivery, RTL, B1 enumeration), test-update rounds (A4-D8 /
  A4-D12), or platform-side (B3/B4/B5 + the five unmet gates — not app
  work). The R63 precedent applied: drain the register heads directly.
- Phases: PLANNED · IMPLEMENTED · REVIEWED · FIXED · TESTED · VERIFIED.
- Agents: lead (MC sweep + plan + gates + review fixes + docs) →
  engineer Lane-B agent-4e7a9be7 (conversation archive/block end-to-end:
  schema + migration + APIs + chat-service + MessagesView) · Lane-A
  agent (admin overview route + AdminDashboard; the dispatch tool call
  hit a context deadline AFTER the work landed — the diff was inspected
  directly, gates + browser E2E verified the implementation) →
  adversarial reviewer agent-26a091a9 (SHIP-WITH-FIXES: 2 MAJOR +
  1 MINOR + 5 NIT, ALL landed in-cycle by the lead). Lane discipline
  held: zero cross-lane hunks (reviewer-verified; the bulk 644→755
  mode churn outside both lanes silenced via `core.fileMode false`).

### What shipped (8 content files + 3 new, migration 3_r64)

- **Lane A — admin overview server-side pagination/search/status**
  (`[R64-A]`): `GET /api/admin/overview` gains OPTIONAL
  `?tab=users|experiences|reports|payouts|bookings` (tab mode returns
  ONLY `{tab, rows, nextCursor, total}` + `X-Total-Count`, skipping
  stats/aggregates/other lists — one lean query set; no-params full
  payload byte-compatible, two-tier orderings preserved), `q`
  server-side contains-search per tab (users name/email; experiences
  title/city/category/host-name; reports reason/details/targetId/
  resolvedByName; payouts host/method/note/destinationLabel; bookings
  code/guest/host/experience-title), `status` validated per-tab against
  the schema enums (400 on invalid), `cursor` keyset (flat
  `createdAtIso|id` for users/bookings; composite
  `status|createdAtIso|id` walking the [R62-C/6] merged tiers for
  reports/payouts/experiences — the reviewer exhaustively verified the
  tier-walk against the live DB: all rows, zero dupes, zero skips,
  byte-exact prefix of the merged ordering), `limit` clamped 20–100
  default 50. Client: `useAdminServerTab` hook ×5 tabs — 300ms debounced
  search, status pills now server params, Load more appends id-deduped,
  fallback rows from the overview payload until first interaction,
  30s auto-refresh guarded to never stomp server-tab rows, post-action
  refresh registry (admin mutations re-fetch page 1), R62 at-cap
  disclosures upgraded to exact "Showing X of Y" with server totals.
- **Lane B — conversation archive + user block** (`[A4-M3/R64]`):
  schema adds `Conversation.archivedAAt/archivedBAt` (per-side, the
  lastReadAAt/BAt grain) + new `BlockedUser` model (blockerId/blockedId
  unique pair + both indexes + cascade relations) + migration
  `3_r64_conv_archive_block` (2 ALTERs + CREATE TABLE + 3 index DDLs,
  byte-matched against what db:push applied; `_prisma_migrations` row
  inserted prisma-identically — the CLI is lock-blocked by the
  always-running dev server). APIs: PATCH `/api/conversations/[id]/archive`
  (participant-gated, per-side set/clear, 20/min), POST/DELETE
  `/api/users/[id]/block` (self-block 400, non-ACTIVE 404 mask,
  idempotent both ways, 20/min), POST `/api/conversations` block wall
  (either direction → single 403 "This conversation is unavailable" —
  no who-blocked leak), GET list `archived=true` drawer source + per-row
  `archived`/`blockedByMe` flags (one set-lookup, no N+1;
  partner-blocked-me NEVER exposed), GET thread envelope gains the same
  flags, HTTP fallback POST + socket `message:send` block walls
  ("You can no longer message this user") + RECIPIENT-side auto-unarchive
  inside both persist transactions. MessagesView: row
  Archive/ArchiveRestore affordance (44px, aria-pressed, optimistic +
  rollback + toast), "Archived (n)" disclosure drawer, thread-header Ban
  + AlertDialog block entry, blocked banner above a disabled composer
  with Unblock, partner-blocked-me deliberately invisible (the 403
  surfaces on send — privacy by design). `loadConvos` parallelized
  (Promise.allSettled — RV-F8).
- **Review fixes (all landed in-cycle)**: RV-F1 the client cursor
  derivation used `??` — a server `nextCursor: null` (honest "last
  page") fell through to the unfiltered payload-seed cursor and left
  Load more clickable forever on short pages → `page !== null ? … : …`
  (+ the duplicate "Showing" disclosure gated to fallback mode); RV-F2
  users/bookings tabs counted the keyset continuation INTO
  total/X-Total-Count (a Load-more page served the remaining-rows count
  — "87 of 37") → countWhere split before the cursor push (the tiered
  tabs already did this); RV-F4 block wall TOCTOU closed — in-tx
  re-run + sentinel (`BlockedMidSendError`/`BlockRacedSendError`) on
  both persist paths so a racing block can never land a message +
  notification; RV-F3 the dev DB's `_prisma_migrations` had lost the
  0_init/1_reconcile_drift/2_r63 rows (the R63 resolve bookkeeping) →
  restored prisma-identically, `migrate status` green; RV-F5/F6/F7/F8
  comment honesty + mode-churn + parallel fetch nits.

### Dispositions (register items NOT executed, with reasons)

- Forgot-password email delivery: Ask-First (needs an email provider +
  secrets — the reset TOKEN is generated but nothing delivers it).
- Arabic/RTL locale (A5-M7): next-intl + dictionary + dir flip — a
  product-scope decision, not a drain item.
- B1 register-409 enumeration / MC-603: needs the email-verification
  PRODUCT decision (Ask-First; MC "Next action" itself defers to it).
- A4-D8 bare-conv notification + A4-D12 rate-limit split: pinned by
  chat.test.ts assertions — each needs its own test-update round (the
  R63 disposition stands).
- UTC-vs-local notification dates: documented design ([A4-11]), a
  product decision not a bug fix.
- Public-GET cache headers (A5-M8) / search URL-addressability (A5-M5) /
  JWT sliding renewal (A5-L9): remain queued on the register.
- Dedicated API tests for the new surfaces: held by the standing
  no-test-code policy — browser-E2E evidence recorded instead (the R40
  W1 precedent); the keyset engine was independently verified by the
  reviewer's exhaustive full-dataset walks against the live DB.

### Gates & evidence

- `bun run verify` EXIT=0 ×2 (post-lane, post-review-fixes; 265 tracked
  files: tsc + eslint 0 + conventions).
- Full suite 146/146 ×2 (post-lane + post-review-fixes; OOM discipline
  held — dev stack paused for the window, restored via the double-fork
  supervisor relaunch).
- Browser E2E via the :81 gateway (the chat socket requires the
  XTransformPort forwarding): admin tab-mode requests + Load more
  composite-cursor fetch + short-page button hidden post-RV-F1; guest
  archive/unarchive drawer round trip; block/unblock both directions
  with the cross-session wall proof (second browser session: partner
  blocks → sender "Not delivered" + toast + zero delivery) and live
  socket send delivered cross-session — zero console/page errors.
- Reviewer agent-26a091a9 SHIP-WITH-FIXES → all findings landed →
  re-verify + re-test + E2E re-checks green.
- Migration honesty: `prisma migrate status` — 4 migrations, "Database
  schema is up to date!" (the RV-F3 restore included).

## Round 63 — register-drain wave 1 (report audit trail · community moderation · payout destinations · polish) — ledger

- Trigger: user "continue, check mission control for remaining work" — the
  post-R62 Next register drained by value, not by order: the four
  actionable in-repo items (A3-M5/A3-M4/A2-M4 + the post-wave-2 polish
  pack) with Ask-First/external/test-code-conflicting items dispositioned
  (see Dispositions below).
- Phases: PLANNED · IMPLEMENTED · REVIEWED · FIXED · TESTED · VERIFIED.
- Agents: lead (schema prep + migration + contract + gates + review
  fixes) → engineers Lane-1a API agent-2dd5c075 · Lane-1b admin-UI
  agent-a894119a · Lane-2a host+communities agent-51e575fc · Lane-2b
  polish agent-b5cd931e (4 parallel; Lane-1a/1b ran against a written wire
  contract — the R62 widget-unification pattern) → adversarial reviewer
  agent-08af7a09 (PASS WITH WARNINGS: 2 MINOR + 4 NIT, ALL landed
  in-cycle by the lead). Lane discipline held: zero cross-lane hunks
  beyond the declared file set (git diff audited).

### What shipped (15 files, +839/−120 net of review fixes)

- **Schema (lead, Task 0)**: `prisma/schema.prisma` + hand-written
  `prisma/migrations/2_r63_report_audit_payout_dest/migration.sql` (6
  additive nullable ALTERs — data-loss-free) + `prisma db push` +
  `migrate resolve --applied` ×3 (0_init/1_reconcile_drift re-marked —
  the dev DB's `_prisma_migrations` had lost all records; the live
  schema was already in sync, so the bookkeeping is truthful and fresh
  environments replay 0_init + drift + this file).
- **A3-M5 report audit trail**: `Report.resolvedById/resolvedByName/
  resolvedAt` (snapshot name + NO FK — cascade-free so admin deletion
  can't vanish the trail) stamped in the SAME conditional `updateMany`
  as the OPEN→terminal PATCH (a 409 race can never half-stamp);
  serialized on every admin overview report row; displayed as a muted
  "Resolved/Dismissed by NAME · time" line on all three non-OPEN render
  sites (moderation table, mobile moderation card, reports-tab card);
  legacy-null rows fall back to the bare status. **RV-M1 (reviewer)**:
  the post/review deleteContent auto-resolves now stamp the SAME trail —
  deletion-closed reports carried a bare RESOLVED with no actor.
- **A3-M4 community moderation**: communities reportable end-to-end —
  POST /api/reports gains the COMMUNITY target lookup (existence-checked,
  dedupe generic); overview serializes "NAME — community (N members)" /
  "Deleted community" previews + communityId (the F21 carrier);
  CommunitiesView gains the Report-community Flag CTA (hero actions row,
  byte-identical icon-button styling, requireAuth gate) + the post report
  dialog generalized to `ReportDialog {target}`; AdminDashboard
  moderation tab renders COMMUNITY cards (TARGET_META label + pill)
  with "Open community" nav in BOTH the moderation AND (RV-M2) the
  reports-tab nav maps + the guarded irreversible
  `DELETE /api/admin/communities/:id` (new route: admin role + shared
  admin-op budget + conditional deleteMany → 404; FK cascades
  memberships+posts; open reports deliberately NOT auto-resolved —
  explicit admin resolution for the audit trail) with the R62
  confirm-guard AlertDialog pattern (destructive copy, busy label,
  mobile card variant re-gated off posts/reviews);
  `focusReportedPost` swapped to selector-first
  (`article[data-post-id]`, rendered by the CommunitiesView lane) with
  the text-needle hunt kept verbatim as fallback + a module-scope token
  that cancels superseded retry chains; moderation default lens
  ALL→OPEN (the one-line register item).
- **A2-M4 payout destinations**: full money-journey close — `Payout.
  destinationLabel` (masked snapshot at request time) + `User.
  payoutMethod/payoutDestination` (masked defaults); `maskDestination`
  shared helper in lib/payouts.ts (emails keep domain, accounts keep
  last 4, RV-N6: 1-char locals collapse to the pure mask; the FULL
  account number is never persisted anywhere — privacy-by-design,
  grep-verified by the reviewer); POST /api/host/payouts accepts optional
  `destination` (zod 6-60 + charset regex) → masks → row snapshot +
  best-effort isolated defaults write (RV-N4: a defaults-write hiccup
  can't 500 an already-committed payout); GET /api/host/payouts +
  /api/host/overview ship `payoutDefaults {method, destinationLabel}`
  + per-row destinationLabel; HostDashboard EarningsTab destination
  input (Label + helper + maxLength 60 + client min-6 parity toast +
  "Last used: •••• NNNN" hint; RV-N5: cleared on success so raw text
  never lingers/re-rides) + history rows show the masked label; admin
  overview payoutRows + AdminDashboard payouts table "Destination"
  column (muted, truncated, "No destination on file" sr-only pattern
  for legacy rows, mobile card display when present).
- **Polish**: Stepper completed-state announcement (sr-only "Complete"
  on finished pills — AT previously heard label+aria-current only; the
  interactive wizard pills' aria-labels already end ", completed" and
  simply override the span); BookingWidget micro-drift convergence —
  ONE hoisted CHIP_CHROME (rounded-md per the chips-md house radius —
  both dialects had drifted to rounded-lg; disabled:opacity-30 unified;
  skeleton placeholders converged with it to kill the loading→loaded
  shape pop), slot list max-h-56/64→64 both dialects, chips-row mt
  1.5/1→1; CONFETTI_COLORS in-code documented deviation (canvas palette
  — not theme-tokens-eligible); data-post-id (above).
- **W6 rate-limit split — implemented then REVERTED**: the A4-D12
  mitigation (HTTP fallback 30→10/min) landed, then the suite's [E-F2]
  pin surfaced (14 rapid HTTP sends must all 201; the flood probe
  tolerates any budget) → the route byte-reverted to HEAD; A4-D12 stays
  deferred with reason (needs a test-update round, the same class as
  A4-D8 — see Dispositions).

### Dispositions (register items NOT executed, with reasons)

- **Dedicated API tests for R62/R63 surfaces** — the no-test-code
  standing policy; browser-E2E evidence recorded instead (the R40 W1
  precedent). The register row stays for a future policy change.
- **A4-D12 split rate-limit budgets** — reverted (test-pinned, above);
  full fix needs cross-process shared state (the Redis/Later item).
- **Admin overview server-side pagination/search (`?q=`/status/per-tab
  cursors)** — deferred to its own round: R62's two-tier ordering
  already fronts actionable rows within cap; the full cursor/pagination
  rework of the 405-line overview route + client tab plumbing is a
  lane-sized risk on its own.
- **Conversation archive/block (A4-M3)** — deferred: schema round
  (archivedAt/block + UX), queued behind this round's already-large
  schema additions.
- **UTC-vs-local notification dates (A5/A1-LOW)** — deferred: the
  in-code [A4-11] documented design (date-only UTC, same instant for
  every user); changing it is a product decision, not a bug fix.
- **Arabic/RTL (A5-M7), forgot-password email delivery (A5-H1)** —
  external/Ask-First (next-intl round; SMTP provider + secrets).
- **Bare-conversation recipient notification (A4-D8)** — pinned by
  chat.test.ts assertions; needs the test-update round.
- **public-GET cache headers (A5-M8), search URL-addressability (A5-M5),
  JWT sliding renewal (A5-L9), community report audit display beyond
  resolved stamps** — remain on the register unchanged.

### Gates & evidence

- `bun run verify` EXIT=0 ×2 (pre-review, post-review-fixes; tsc + eslint
  0 warnings + conventions OK — 263 tracked files).
- Full suite **146/146 ×2** (chat 8 + state-IO 12 + api 126 — the api
  file's [E-F2] failure mid-round was the W6 revert's trigger, root-
  caused to the budget pin, not a flake).
- Browser E2E (agent-browser, 1280×800): the golden paths listed in the
  status block above, zero console/page errors; the pre-existing
  console warning classes (LCP hint, sizes=100vw, DialogContent-
  Description gaps in BookingModal/LegalDialogs) verified untouched by
  this round.
- E2E side effects on the dev DB (accepted, dev-only): "Shutter & Soul"
  community deleted through the guarded admin flow (it was the report
  target); one OPEN report resolved through the audit-trail path; a $20
  masked-destination payout on Maya Chen.
- Reviewer agent-08af7a09 **PASS WITH WARNINGS** — 2 MINOR (delete-
  content auto-resolve audit stamps M1; reports-tab COMMUNITY nav branch
  M2) + 4 NIT (comment reword N3, defaults-write isolation N4, input
  clear-on-success N5, mask 1-char-local edge N6) — ALL six landed
  in-cycle by the lead; re-verify + re-test green after.
- Ops note (recorded for the next session): agent-spawned dev servers
  die at the tool-call boundary (the documented ENV-4 cgroup sweep) —
  the durable restart is the double-fork
  `( setsid nohup bash scripts/dev-supervisor.sh & )` (re-parented to
  PID 1, escapes the per-call descendant sweep; how the :3003 chat
  service has stayed up since R62).

---

## Round 62 — user-journey gap sweep (5-journey audit × 5 fix lanes + adversarial review) — ledger

- Trigger: user "find gaps and issues and continue working … missing part
  from all aspects in the user journeys" — a full-codebase gap hunt, then
  targeted completion of every journey's missing parts.
- Phases: AUDITED · PLANNED · IMPLEMENTED · REVIEWED · FIXED · TESTED ·
  VERIFIED.
- Agents: auditors A1 guest agent-106acb2e · A2 host agent-cbd3d91a ·
  A3 admin agent-6d1ea060 · A4 messaging agent-a2285f00 · A5 global
  agent-c2b0ffd0 (5 parallel, read-only; 1 CRITICAL + 7 HIGH + ~20 MED
  verified findings, zero speculation) → engineers Lane-A guest
  agent-eea84b25 · Lane-B host agent-cbe0df82 · Lane-C admin
  agent-5112afb3 · Lane-D messaging agent-978637b6 · Lane-E profile/auth
  agent-0f80dd9f (5 parallel, DISJOINT file lanes) → adversarial reviewer
  agent-60d7a6a0 (SHIP-WITH-FIXES: M1–M6 all landed in-cycle by the
  orchestrator + 5 NITs). Lane discipline held: zero cross-lane hunks
  (git diff audited per agent).

### What shipped (28 files, +1800/−170 net of review fixes)

- **Guest (A)**: TripsView re-auth load (user-gated — signed-out #/trips
  shows ONE SignInPrompt, no 401 fetch, no stacked AuthModal; post-login
  list actually loads — the audit's #1 guest gap); ended bookings no
  longer offer the always-409 cancel; truthful abort copy; AmendDialog on
  the shared `partyCeiling` (with RV-M3: reductions stay possible — minus
  live, submit gated `overCeiling`, warning not death); DiscoverView
  load-more gated on the API's honest `X-Total-Count`; availability window
  40→120 (guests only — host/admin byte-identical); reviews keyset
  pagination (`?before=` composite `<createdAt>|<id>` cursor + exact
  `total` + `nextBefore` envelope; "Show all N" reads `reviewCount`).
- **Host (B)**: CRITICAL edit-dialog fix — `isValidImageUrl` dual regex
  (https OR `/api/uploads/<uuid>`, mirroring the API schema): uploaded-
  photo listings were PERMANENTLY uneditable; wizard `addCustomUrl` same
  validator; new `DELETE /api/experiences/[id]` (host-owner or admin, 409
  while ANY booking exists, $transaction; RV-M2: OPEN reports resolved +
  DISTINCT reporters notified inside the tx per the admin-posts precedent);
  ListingCard destructive menu + AlertDialog; admin-locked PAUSED rows show
  a "Locked by admin review" badge instead of the always-403 Resume (DTO
  now carries the suspension flags); bookings tab count = exact
  `stats.totalBookings` + "latest 150" footnote.
- **Admin (C)**: demote_host routed through a confirm AlertDialog (it
  auto-cancels bookings with refunds — was one-click); Mark-paid confirm
  dialog with optional note + method (the API's ignored params now sent);
  self-dealing 403 (admin can't approve their own listing); promote_host
  409 on non-ACTIVE; admin callers can read suspended profiles via
  /api/users/[id]; queue priority ordering — OPEN reports / PENDING
  listings+payouts front their caps via two-tier budget-bounded queries
  (KPI counts stay exact); RV: DELETED tombstones filtered from the users
  list + every users KPI.
- **Messaging (D)**: socket "connect" now backfills the active thread
  (merge-dedupe, the poll's exact semantics) + `loadConvos` — the dropout
  window no longer permanently loses room broadcasts; POST gates the
  canned firstMessage to newly-created conversations (repeat CTA clicks
  no longer spam); partner must be ACTIVE + experience not
  PENDING/REJECTED (PAUSED deliberate — host↔booked-guest reachability);
  thread pagination composite `(createdAt,id)` keyset cursor (same-ms
  burst rows no longer skip); PATCH /api/notifications optional `link`
  filter — the open thread only consumes ITS OWN bell items; background-
  conversation list refresh (400ms debounce); IME composition guard on
  Enter-send; rateLimits on both conversation GETs (120/min); live
  "Seen": chat-service participant-gated `"read"` event (forward-only
  marker write + room broadcast; RV-M4: 30/min dedicated bucket +
  prune-eviction — not the typing event's in-memory class).
- **Profile/auth/global (E)**: in-app Password change (bcrypt-verified
  PATCH, tokenVersion++, FRESH session cookie re-issued — verified
  end-to-end in browser incl. "other devices signed out" toast);
  Delete-account (password + type-DELETE AlertDialog → DELETE /api/profile
  anonymizes the row — status DELETED, `deleted+<id>@vybe.invalid`, role
  GUEST, accountType INDIVIDUAL, listings paused admin-locked, own
  notifications/favorites/posts/likes/reset-tokens removed, 409 while
  hosting others' bookings — closes the Privacy-Policy-promised PDPL
  right); login 403s DELETED; register drops the legacy `role` field
  (hosts self-service via becomeHost — tests re-fixture'd ×10 inline +
  registerClient); unknown hashes render a branded not-found view
  ("This page doesn't exist" + Back-to-discover CTA) instead of a silent
  discover redirect; `navigate()` same-view dedupe (logo-click Back-stack
  cycling fixed); per-field payment errors finally render
  (aria-describedby) — R23's promise discharged.
- **Review fixes (RV, all landed)**: M1 DELETED-guards on admin
  activate/promote/demote + approve-guard hardened to host status ACTIVE;
  M2 report-trail preservation on listing delete (above); M3 amend
  reductions; M5 reviews composite cursor; M4 read-event throttle; M6
  DELETED-partner 404 mask in conversations POST; NITs: schema + users-
  route status comments name DELETED, tombstone KPI filtering, accountType
  reset on anonymize.

### Gates & environment notes

- `bun run verify` EXIT=0 ×2 (pre- and post-review-fixes; 263 tracked
  files). Full suite 146/146 ×2 (post-review run exit 0; 126 api + 12 mc
  + 8 chat). The first run's mid-suite ConnectionRefused cascade was
  root-caused via dmesg to the R59-documented OOM class (3.9GB, no swap —
  main dev server 1.6GB + second `next dev` :3100) — resolved by pausing
  the main dev for the test window and restarting after (the standing
  OOM discipline now explicit in this ledger).
- Chat-service :3003 was found STALE (orphaned plain-`bun` process, no
  hot-reload, EADDRINUSE'd supervisor) — killed and restarted as
  `bun --hot` with log capture; engine.io handshake verified, 8/8 socket
  tests green through the new code.
- Browser E2E (agent-browser, 1280×800 + 390×844): / renders 30 cards
  zero errors; detail + widget; not-found hash round-trip; signed-out
  trips → ONE auth surface, post-login loads (2 upcoming / 2 completed);
  password-change round-trip (session re-issue verified); delete dialog
  (password + DELETE confirm, cancelled); messages list + thread render
  (socket "Connecting…" = the direct-localhost gateway-bypass artifact —
  the platform Caddy owns XTransformPort routing; suite + handshake cover
  the real path); admin console + reports tab OPEN-first confirmed;
  mobile: no horizontal scroll, footer sticks exactly (footerBottom=vh on
  short) and pushes naturally on long.
- Reviewer verdict SHIP-WITH-FIXES → all 6 M-fixes + NITs landed →
  re-verify + re-test green. Coverage note (reviewer): the round's newest
  surfaces (password/delete-account/listing-delete) have zero dedicated
  tests — flagged to the Next register.

---

## Round 61 — design-matrix WAVE 2 (items 5–8: widget unification · YARL lightbox · tokenized stepper · journey pack) — ledger

- Trigger: user "continue" — the approved R60 selection matrix's wave-2
  execution (items 5–8; wave 1 = items 1–4 shipped in R60).
- Phases: INSPECTED · PLANNED · IMPLEMENTED · TESTED · VERIFIED.
- Agents: Task 1 (item ⑤) agent-6a63ddcc (widget unification) · Task 2-a
  (item ⑥) agent-073a8f00 (YARL lightbox) · Task 2-b (item ⑧a)
  agent-2e8776e6 (admin journeys) · Task 3 (item ⑧b) agent-20c55d2c (host
  journeys) · Task 4 (item ⑦) agent-9842834d (stepper) · reviewers REV-D
  agent-f11b7899 (design) + REV-E agent-95eff513 (engineering). Lane
  discipline held: ⑤ alone (both surfaces) → ⑥∥⑧a (disjoint files) →
  ⑧b → ⑦ (wizard restructure before stepper integration).

### What shipped

- **R61-E (⑤) booking-widget unification** — `BookingWidget.tsx` new (383
  lines); ExperienceView −52 / BookingModal −63 net; the duplicated
  stepper+picker markup exists ONCE with the capacity math as exported pure
  helpers (`clampPartyToSlot`, `partyCeiling`, `slotUnsatisfiableFor`,
  `noSatisfiableSlotExists`); 25-prop controlled surface (state stays at
  call sites; `onGuestsChange` takes the raw `setGuests` dispatcher so
  functional updaters survive); BOTH aria dialects byte-equivalent
  (listing time-only "6:00 AM: 7 spots left" vs checkout [R46-B2]
  "6:00 AM – 8:30 AM: 7 spots left"); `id="slot-picker"` anchor +
  scrollIntoView preserved; every R60-D guard byte-audited post-extraction
  (REV-E §1: edge-case math identical incl. minGuests 0→floor 1,
  spotsLeft 0/null, empty slots).
- **R61-F (⑥) YARL lightbox** — `yet-another-react-lightbox@3.33.1`
  installed (the single approved dep, C-W2; core + counter + zoom; zero
  runtime deps). Custom `"vybe-image"` slide type (module augmentation —
  keeps zoom's maxZoom math live vs a plain-image render.slide) rendering
  VybeImage 2-stage inside YARL's measured rect; `sizes="calc(100vw - 48px)"`;
  counter + zoom plugins (counter.css IS shipped — the brief's "style-free"
  claim was false for counter; re-tokened via `--yarl__counter_*`);
  opener-focus restore on every close path (Esc/backdrop/X — the carousel
  is finite, no swipe-past-end path; REV-E nit fixed in comment);
  rtl via portal-root dir (v3.33.1 has NO rtl prop — sampled at open, the
  in-app flip surface is document load); preload 1 neighbor/side (rides
  VybeImage lazy, verified loaded before nav); animation = fade 250 /
  swipe 0 / navigation 0 (v3.33.1 offers no opacity slide transition —
  translate disabled honestly); `SlidePositionAnnouncer` sr-only live
  region covers the counter plugin's aria-hidden; `.vybe-lightbox`
  chrome block in globals.css (+116 lines): zero raw hex, YARL
  drop-shadows killed (`--yarl__button_filter: none`), radius
  calc(var(--radius) − 2px), focus-visible ring, hover recolor (the
  sanctioned R49 class), `body.yarl__no_scroll` padding zero (the R48-c
  scrollbar-gutter double-compensation class). DISCLOSED behavior flips:
  light-mode scrim now token cream (was black/80), the fixed 4:3
  letterbox replaced by rect-based contain, zoom's 500ms scale animation
  rides the sanctioned media-surface exception (dist-verified
  reduced-motion guards).
- **R61-G (⑦) tokenized stepper** — `Stepper.tsx` new (hand-written after
  the Coss /origin/stepper ONE variant, no package, no Base-UI copy):
  flame-gradient current (the AA flame family fill — 4.50:1 stop-1; bare
  bg-flame+white is 3.11:1 sub-AA), volt-complete (the old wizard's own
  grammar), muted-upcoming; text-inclusive states (Check replaces the
  number on completed); aria grammar byte-parity with the old indicator
  (`Step N: label, completed|current`); back-guard built in
  (`disabled={disabled || state !== "complete"}` ≡ the old
  submitting/i>=step guard); 44px interactive pills; display mode
  (checkout) renders spans — zero forward-jump holes. Wizard: −41-line
  `<ol>` → one call, draft machinery untouched. Checkout: replaces the
  quiet 11px text line (CHECKOUT_STEPS = Date & guests / Payment;
  processing/success stay non-destinations; `#booking-step-desc` live line
  kept). REV-D W1 fixed in-cycle: focus-visible rings on interactive pills.
- **R61-H (⑧) journey pack** — host: wizard mobile error hint repositioned
  ONE node two layouts (full-width <sm, right-aligned 15rem ≥sm); pricing →
  step 2 (Basics/Pricing/Story/Photos/Schedule/Review; validateAll
  regrouped to 6 per-step arrays, one STEP_LABELS source); WIZARD_DRAFT
  v2→v3 label-anchored migration (`V2_TO_V3_STEP = [0,2,3,4,5]` —
  REV-E-verified semantically correct; TTL on the original ts; field-keyed
  form preserved); `wizardFormShapeOk` extraction (R52-N5 semantics
  byte-equivalent); Edit dialog full parity (+category/city/duration/
  highlights/included/toBring; geo sent only when city actually changed —
  E2E kept the seeded jittered pin) + **LATENT BUG fixed: every Edit save
  had been 500ing** (PATCH loop wrote parsed arrays into JSON-string
  columns — `JSON_LIST_KEYS` + stringify mirroring create; curl-reproduced
  pre-fix, 200 post-fix; REV-E hunted the whole api tree: no other
  offender); contentKeys +9 keys (parity edits re-queue PENDING);
  PRESET_IMAGES stock-photo picker deleted from the prod wizard (zero
  importers; upload/custom-URL paths + R55 hint machinery survived — E2E
  re-verified). admin: users-tab role/status FilterPills (aria-pressed
  grammar, slice-relative counts, cap disclosure stays RAW-keyed so
  filters can't hide the 200-cap honesty, "Showing X of Y loaded" line);
  profile deep-link `navigate({name:"profile", id})` on rows+dropdown;
  shared EmptyState reuse (4 surfaces; bits.tsx untouched — it already
  existed); **Moderation tab** (reports re-lens: type pill + preview /
  reason / reporter / filed / status / actions; Resolve+Dismiss →
  PATCH /api/admin/reports/[id]; Delete → DELETE /api/admin/posts|reviews/
  [id] — zero new endpoints); report→post focus (needle = preview minus
  "Post by <name>: " minus ellipsis; author+body disambiguates the seeded
  duplicate-body pair; bounded 28×250ms; reduced-motion scroll switch;
  static ring-2 ring-flame bg-flame/5 highlight) + REV-D W5 fixed
  in-cycle: focus-move (tabindex −1 + preventScroll focus) so the
  highlight is keyboard/SR-discoverable, and FilterPill focus rings.

### Gates + evidence

- `bun run verify` EXIT=0 ×3 (baseline, post-agents, post-review-fixes)
  — 262 tracked files.
- Suite **146/146 ×2** (api 126 · mc 12 · chat 8, pre- and post-review-fixes).
  The documented OOM transport-cascade class hit EVERY mid-session run
  (dmesg: the :3100 harness next-server at ~1.5GB killed mid-suite; the
  fresh dev server held 1.44GB after recompiling the grown app —
  together over the 4GB box). Deterministic remedy: run the suite in a
  dev-server-stopped memory window (3505MB available → green in one run,
  twice). Registered: suite runs need the window while the app graph
  keeps growing on a 4GB box.
- Browser E2E (fresh session, zero console/page errors): discover →
  Sunrise Surf detail → lightbox open via "View photo 2 of 4" → counter
  "2 / 4" → ArrowRight "3 / 4" → zoom (scaled state live) → Escape
  CLOSED with focus restored to the opener tile; listing time-dialect
  chips → slot+guests → Reserve "SAR 378" → sign-in → checkout Dialog:
  range-dialect chips + selected slot persists + Stepper "1 Date &
  guests" → Continue → payment step (card fields, policy, Stepper "2
  Payment"); **375×812 viewport: bottom Sheet (not Dialog), sr-only
  title, stepper compact, 94dvh scroll — R60-D's "not
  viewport-verified" honest limit DISCHARGED**; wizard: 6-step Stepper
  (Basics completed clickable-backward → Pricing current), empty-Basics
  Next → mobile error hint VISIBLE ("Title needs at least 8
  characters", h=16 at 375px), fill → Step 2 of 6 · Pricing (price/
  max/min/duration + aria-pressed quick chips) → Story → Photos step
  shows ONLY upload + custom-URL (no stock pool); admin: Users tab
  FilterPills (All15/Guest7/Host6/Business1/Admin1 + Active15/
  Suspended0; Host → 6 rows + "Showing 6 of 15 loaded"), row →
  `#/profile/<id>` deep-link; Moderation tab queue + status pills; temp
  POST report (API-inserted, then DB-deleted) → "View post" →
  `#/communities/<id>` with `ring-2 ring-flame bg-flame/5` article
  scrolled in view; footer natural-push on long page; no console
  errors throughout.
- Reviewers: REV-D (design, agent-f11b7899) **PASS WITH WARNINGS — 0
  blockers, 6 warnings, 10 nits**; REV-E (engineering, agent-95eff513)
  **PASS WITH WARNINGS — 0 blockers** (own verify EXIT=0). In-cycle fixes
  (5): Stepper interactive focus-visible rings (W1) · FilterPill
  focus-visible rings · report→post focus-move + SR discoverability
  (W5) · geo-quad guard made symmetric (any-of-four-requires-all-four —
  REV-E W1) · comment codifications (motion-rule interpretation
  codified in Stepper header; the overstated "swipe past the end"
  close-path comment corrected). Post-fix gates re-run: verify EXIT=0 +
  146/146.
- Registered follow-ups (→ ROADMAP Next): data-post-id hook (swap the
  DOM-text hunt; scopes the article scan + cancellable chain),
  BookingWidget micro-drift convergence (needs a visual sign-off
  round), checkout sticky-header height watch, display-mode completed
  announcement, moderation Open-first default, CONFETTI_COLORS
  pre-existing hex, wizard 7th-step crowding guard, bun.lock mode-bit
  note (644 — the normal mode restored by bun add).

---

## Round 60 — design-system audit + selection matrix (PROPOSED — awaiting user approval; no code) — ledger

- Trigger: user directive — act as expert product designer/frontend architect;
  audit product+codebase+brand+journeys; research free premium shadcn-compatible
  libraries (Efferd, blocks.so, 21st.dev, Magic UI, Aceternity, Origin UI,
  Kokonut + alternatives); deliver a selection matrix with rationale and
  priorities; independent design+engineering reviewers; **do not implement
  until approved**.
- Phases: INSPECTED · PLANNED · IMPLEMENTED · TESTED · VERIFIED (user
  approval 2026-11-25 → wave 1 = items 1–4 executed same round; wave 2 =
  items 5–8 queued as R61).
- Agents: audits D1 agent-5b89df60 (booking flow) · D2 agent-6e9042e4
  (gallery/grid/messages) · D3 agent-832a0b10 (admin/host journeys) ·
  research R1 agent-bc8a9d3f (libraries) · R2 agent-8e7ee96d (components) ·
  reviewers design agent-b977eb09 (frontend-styling-expert) + engineering
  agent-d9af5bec (repo-verified).

### Audit headlines

- Booking: widget duplicated (listing vs checkout, divergent chip dialects,
  clamp math can strand party>capacity with a silent dead-end Continue,
  Esc swallowed silently during processing, half-delivered message-host CTA,
  availability API caps at 40 future slots); mobile = centered dialog, no
  sheet. A11y of the chips themselves audited GOOD (keep the pattern).
- Images: 21/120 seed URLs dead 404 (11 live rows across 9/21 listings —
  targeted UPDATE, never full re-seed: seed file is test-coupled + `db:seed`
  wipes tables); right-tile `sizes` 25vw on ~50vw tiles (DPR-1 blur);
  stage-2 fallback collapses + shimmers forever; fixed 340px 2×2 crops
  portraits into 3.7:1 slivers. Lightbox: 4:3 object-contain letterbox, no
  zoom/preload, unannounced counter — but solid keyboard/swipe/focus-restore.
- Messages: pagination shipped server-side, never wired (msgs >100
  unreachable); no optimistic/pending bubble; no maxLength (socket silently
  slices at 2000, HTTP 422s — reconcile with maxLength=2000); "Seen" never
  live. Chat contract tests lock the socket surface (client-only fixes safe).
- Admin/host: no classic slop (R29/R49 purges hold); residual: raw-hex
  category colors (1-line token fix), 17 hardcoded stock photos as a prod
  wizard "Gallery" picker, undisclosed caps vs exact KPIs, users tab
  search-only (no filters/pagination/profile deep-link), no proactive
  community-moderation surface, wizard footer hint hidden on mobile, pricing
  buried at step 4, Edit dialog silently can't edit 6 wizard fields.
  Skeleton-dialect unification = phantom (ui/skeleton already renders
  vybe-skeleton); RTL sweep undercounted (34 spots, half in vendored ui/ —
  defer, dormant).
- Library landscape: Efferd = freemium $149 (excluded); 21st.dev = 2
  copies/day + mixed licenses (excluded); React Bits = Commons Clause
  (excluded); Aceternity = custom license + canvas register (excluded);
  Origin UI → Coss UI (MIT; new comps on Base UI — avoided, repo is Radix);
  blocks.so/Kokonut/Tremor/tweakcn clean-MIT viable; `motion` NOT installed —
  copy-paste must rewrite `motion/react` → `framer-motion@12` (never npm i
  motion: duplicate runtime).

### Selection matrix (approved-pending — priority order)

1. **Messages behavioral pack** (zero dep, low risk): wire pagination
   (`before`/`hasMore`/`oldestCursor`), optimistic pending bubble + failed
   retry state, `maxLength=2000`, live "Seen" via existing `partnerLastReadAt`
   refresh. Patterns: own state machine; bubble chrome UNTOUCHED (brand).
2. **Image-integrity pack** (zero dep, low): targeted UPDATE of 11 dead rows
   + fix 21 URLs in `seed-images.json` (never full re-seed); stage-2 fallback
   absolute-fill + static muted tile (no infinite shimmer); right-tile
   `sizes` → 50vw.
3. **Admin quick wins** (zero dep, low): `categoryColorVar` swap (kills
   CATEGORY_COLORS hex + gains dark-mode tokens); disclose caps where KPIs
   are exact; payouts reject-note column surfaced.
4. **Booking-widget fixes** (zero dep, low-med): capacity-floor math fix +
   explicit unsatisfiable-party message + disabled Continue; Esc-during-
   processing toast (no silent swallow); message-host CTA actually triggers
   messageHost; **mobile Sheet checkout** (`ui/sheet.tsx` exists unused —
   revenue path gets a bottom sheet `<sm`, dialog on desktop).
5. **Booking-widget unification** (zero dep, med-high): ONE shared component
   for listing aside + checkout details, both aria dialects preserved (chips
   time-only vs start–end), modal-only states (slotSwapped/partyAdjusted/
   revalidating/processing) kept — sequence AFTER the fixes above.
6. **YARL lightbox** (the single proposed dep — Ask-First C-W2): yet-another-
   react-lightbox core + counter (+zoom if approved), custom `render.slide` =
   VybeImage 2-stage, opener-focus restore re-implemented, `rtl` prop,
   tokenized chrome, neighbor preload. MIT, zero deps, R19-native.
7. **Tokenized stepper copy** (zero dep, low): Coss /origin/stepper ONE
   variant re-tokenized (flame current step, radius-md pills, text-inclusive
   states) used in BOTH host wizard + checkout — the unification win.
8. **Journey pack** (zero dep, med): wizard mobile error hint; pricing →
   step 2; Edit dialog full-field parity; stock-photo "Gallery" picker out
   of prod wizard; users-tab role/status filters + profile deep-link +
   shared EmptyState (existing shadcn Table, no TanStack); moderation queue
   reusing existing table patterns; report→post scroll/highlight.

### Reviewer KILLs (binding rationale)

- react-photo-album Rows: requires per-photo width/height — `images:
  string[]` has none; schema+backfill = Ask-First; client sniffing = CLS.
  Fix the existing grid instead (sizes/template/object-position).
- @tanstack/react-table: 200-row capped arrays, no server pagination —
  machinery without a problem. shadcn Table + filters suffice.
- shadcn chat Message/Bubble primitives: markup-only reskin; gaps are state
  bugs; bubble tails are the brand signature (globals.css tokens).
- react-day-picker Calendar: availability API has no month/range params and
  caps at take:40 — a month grid renders false empties ("pretty lie");
  DatePickerField stays zero-dep by documented decision. Revisit only with a
  month-windowed endpoint.
- Number Ticker / Glow / Magnetic / Blur-Fade / In-View: off-grammar motion
  (R29/R49 rulings stand); motion = opacity/y only, 0.2–0.25s easeOut, mount
  entrances; the one sanctioned addition = optimistic bubble mount.

### Unifying rules (design reviewer, adopted)

Controls from shadcn/Radix only; YARL is a media surface inside brand
chrome; radius scale chips-md / tiles-2xl / dialogs-3xl; one motion engine
(framer-motion@12, MotionConfig reducedMotion="user") with opacity+y only;
aria-pressed pill chip = THE selectable-unit grammar (calendar cells
included, if ever); elevation = flat borders + bg-card, shadow-rest on
editorial only; every copied component re-tokenized before merge (no raw
hex/foreign radius/foreign easing).

### What shipped (wave 1 — matrix items 1–4)

- **R60-A** (agent f224c612, `MessagesView.tsx` 757→1123): history pagination
  WIRED (`?before=` + `hasMore`/`oldestCursor` — top "Load older messages"
  button, prepend deduped, useIsoLayoutEffect scroll-anchor restore with a
  one-shot autoscroll suppress, stale-fetch drops on race/thread-switch);
  optimistic pending bubble (`pending:<clientId>`, opacity-60 + sr-only
  "Sending…", confirmed-swap by clientId/synthetic-id incl. the `message:new`
  echo dedupe extension, retry re-POSTs the SAME clientId, dismiss option);
  `maxLength={2000}` (reconciles the socket-slice/HTTP-422 asymmetry); live-
  "Seen" approximation (partner-reply createdAt lower bound + debounced
  1.5s `partnerLastReadAt` refresh, guarded — honest limit documented in
  code). Socket surface + MessageDTO + bubble chrome byte-identical; R59-C9
  memo boundaries kept.
- **R60-B** (agent 81054376): VybeImage stage-2 fallback now `absolute
  inset-0 bg-muted` with the unavailability folded into the accessible name
  (RV-N1) — no more collapsed tile / infinite shimmer; ExperienceView right-
  tile `sizes` 25vw→50vw (the DPR-1 blur); a one-off dead-image repair script (since removed):
  probed all 120 seed URLs, 21 dead → live substitutes (row-local dedupe),
  rewrote `scripts/seed-images.json` byte-format-identical, targeted UPDATE on
  db/custom.db (9 rows / 11 entries), idempotent second run verified. Seed now
  120/120 alive; 0 dead URLs in the DB (reviewer re-probed 99/99 HTTP 200).
- **R60-C** (agent 6ed34c15): payouts `note` rides `/api/admin/overview`
  (additive, `?? null`); Note column (last position, gated on anyPayoutNote,
  truncate+title, hidden when null) + mobile card line; cap-disclosure
  footnotes at exact cap (Users 200 / Reports 100 / Payouts 100, hidden under
  cap, both viewports); ApprovalCard raw-hex → `categoryColorVar` (dark-mode
  tokens now apply); `CATEGORY_COLORS` deleted (zero importers).
- **R60-D** (agent 68bfe8f7, `BookingModal.tsx` 1006→1179 + new
  `use-is-mobile.ts`): capacity math fixed (clamp ceiling `min(maxGuests,
  spotsLeft)` — guests can never ride above real capacity; unsatisfiable
  slots get role=alert reasons, stepper disabled w/ visible reason, Continue
  disabled+described when nothing seats the minimum, goToPayment auto-adopts
  the first satisfiable slot w/ the slotSwapped banner — the silent dead-end
  is gone); Esc-during-processing now toasts instead of silent swallow
  (both shells); "message the host" CTA actually starts the conversation
  (requireAuth → POST /api/conversations → close + navigate); mobile Sheet
  checkout <sm (side=bottom, rounded-t-3xl, vybe-scroll 94dvh, sr-only title,
  opener-restore + processing guard mirrored, X z-lift) — Dialog ≥640px
  byte-equivalent.

### Gates + evidence (wave 1)

- `bun run verify` EXIT=0 ×3 (pre-implementation, post-reviewer-fixes, final)
  — 259 tracked files.
- Suite 146/146 GREEN on run-3 (api 126 · mc 12 · chat 8): run-1+2 hit the
  documented OOM transport-cascade class (dmesg next-server oom-kill; all
  fails instant transport-level, zero assertion failures; memory freed →
  isolated re-run green — the R59 pattern).
- Browser E2E (fresh session, zero console/page errors throughout): discover
  renders; detail of a previously dead-image listing (Sunrise Surf) — 0
  fallback tiles, 0 broken imgs, "View photo 4 of 4" present; lightbox open
  + Escape; guest login → checkout dialog details step (slot chips w/ start–
  end ranges + Continue) → payment step full render (card fields, autofill,
  policy checkbox, Pay CTA) → Escape; Messages: thread open, send
  "R60 wave-1 E2E ping" → bubble renders + row preview updates ("just now"),
  "Load older" correctly hidden on a <100-message thread; admin login →
  Payouts tab renders with the new Note column. Honest limits: the mobile
  Sheet branch was code-reviewed (reviewer verified the Sheet/Dialog split,
  breakpoint, focus mirroring) but NOT viewport-verified in-browser (no
  viewport control in the CLI) — desktop byte-equivalence E2E-verified.
- Reviewer agent-348a520c: **PASS WITH WARNINGS — 0 blockers, 2 warnings, 5
  nits**; W1 (raw useLayoutEffect → useIsoLayoutEffect alias) + N1 (aria-label
  fold) + N2 (hook cross-reference) + N5 (comment honesty) fixed in-cycle;
  W2 (browser QA) discharged by this E2E; N3 (anchor-delta vs socket-append
  batch window — ultra-narrow) + N4 (2 extra MessageList renders per send,
  deliberate for retry disabled-state) registered.

**VERIFY close-out addendum (post-commit):** round HEAD `e4709db`; `mc
reconcile` re-ran the verify gate at HEAD — exit 0 (261 tracked files),
freshness recomputed at `e4709db` (0/44 records FRESH), history H-109
(RECONCILE), gates GREEN. The post-commit promise discharged.

---

## Round 59 — R45 perf trio (D-8 payout mobile fallback + C-9 messages memo splits + D-10 admin tick containment) — ledger

- Trigger: user directive — "continue working on the next group of important
  tasks with expert agents and be ultra short and concise and use emojis and
  be simple. start with triage." Standing loop: the ROADMAP "Next" head after
  R58 — triage reached the R45 audit registers (the deepest un-gated stratum).
- Phases: INSPECTED · PLANNED · IMPLEMENTED · TESTED · VERIFIED.

### What shipped

- **D-8** (agent R59-a, `HostDashboard.tsx`): the Earnings-tab "Payout
  history" 4-column Table gains its mobile fallback — desktop container
  `hidden md:block` (content byte-identical), a `md:hidden` stacked-card
  list maps the same `payouts` array (date + StatusBadge header row; amount +
  method body row; `formatDateShort`/`formatUsd`/`payoutMethodLabel` all
  pre-existing imports); the empty-state branch stays shared by both
  viewports. In-cycle (reviewer W2): the mobile list is scroll-capped at
  the same `max-h-96 overflow-y-auto vybe-scroll` as the desktop sibling
  (divergence from the admin F1-7 15-item slice documented in-code — payout
  history grows by manual withdrawals, not feed churn).
- **R58-N2** (same agent, same file): the `adjacentRadioIndex` import moved
  to the head of the lowercase helper run (the R58 reviewer's placement nit;
  pure import-statement move, zero logic).
- **C-9** (agent R59-b, `MessagesView.tsx`): pure memo-split refactor —
  `ConversationRow` (memo; props convo/activeId/onSelect; `selectConvo`
  became useCallback, deps `[navigate]` — the zustand action is stable) and
  `MessageList` (memo; props grouped/userId/lastOwnId/partnerLastReadAt/
  peerTyping/threadLoading/hasMessages/bottomRef — the `#chat-scroll-end`
  sentinel + the parent autoscroll effect unchanged, same-commit ref
  attach). Zero className/string-literal drift (agent-verified multiset
  diff + reviewer-verified); skeleton/error/empty paths + the sr-only h2
  stayed in the parent; socket events now re-render only the affected
  region.
- **D-10** (lead, `AdminDashboard.tsx`): the `now` state + 30s interval
  effect REMOVED from the dashboard body — a new `LiveDateStamp` atom owns
  its own state+interval and renders the identical weekday-long prose date +
  " · " where the inline block was (the ~2700-line tree previously
  re-rendered every 30s to update one string); `KpiCard` wrapped in `memo()`
  (kpis is useMemo-stable upstream — the card bails on loading-skeleton
  flips); charts deliberately NOT memoized (the 30s poll swaps the data
  arrays by design — a chart memo could never bail; documented in-code).
- **Triage strikes (stale entries, verified in code before dispatch)**:
  R48-W3 (the opener-capture/onCloseAutoFocus pattern) — HelpDialog,
  LegalDialogs, AND BookingModal all already carry the pattern (grep
  evidence); the "propagate to the three dialogs" entry was stale.

### Baseline / gates / evidence

- `bun run verify` EXIT=0 (tsc + eslint + conventions, 258 tracked files)
  pre- and post-reviewer-fix.
- Full suite **146/146** (api 126 · mc 12 · chat 8): gate run-1 hit the
  documented OOM class (:3100 OOM-killed mid-run — dmesg `Out of memory:
  Killed process 31224 (next-server)`; transport cascade, zero assertion
  failures); run-2 FULL GREEN; a third accidental back-to-back run hit the
  same class (self-inflicted — a verification grep re-ran the suite).
- Browser E2E (maya, fresh browser session — the `errors` list was
  discovered to never clear, so a fresh context was required for honest
  error accounting): Earnings desktop table (4 columns, Oct 22 2026 row)
  AND mobile 375px (table `display:none`; stacked card "Oct 22, 2026 |
  PAID | $412.50 | Bank transfer", 286x78.5px, in-viewport; post-W2 the
  list container scroll-caps at 384px max-height); Messages (C-9): the
  Alex Rivera row renders with unread badge + 3h-ago caption, click opens
  the thread (`role=log` + day separators + `#chat-scroll-end` sentinel),
  a live send renders under a new day separator and re-disables the send
  button; Admin (D-10): header date "Sunday, November 22 · Nova Reyes"
  renders via LiveDateStamp and survives a 35s (past-tick) wait with the
  page healthy; **zero console/page errors across the whole session** (the
  4 `null.removeChild` TypeErrors seen earlier in the session were
  isolated to mid-session `git stash` HMR teardown artifacts — a fresh
  context plus a stash-all test at HEAD confirmed the app proper is clean;
  a devIndicators/strict-mode bisection was run and REVERTED — both
  experiments were dead ends, next.config.ts restored byte-identical).
- Reviewer agent-6940970b PASS WITH WARNINGS — 0 blockers, 2 warnings,
  2 nits: W1 relative-time captions in memoized background rows can go
  stale between loadConvos refreshes (minute-granularity, self-healing on
  the active-thread path — registered below); W2 the "mirrors admin F1-7"
  comment overstated the mirror (fixed in-cycle — the scroll-cap + the
  divergence comment); N1 the lowercase helper import run stays
  non-alphabetical after the move (pre-existing style — registered);
  N2 mt-3 vs the admin's mt-4 (the host section's own rhythm — accepted,
  disclosed by the implementing agent).

### Follow-ups registered (ROADMAP)

- **R59-W1**: `ConversationRow`'s relative-time captions ("x min ago")
  can go stale between loadConvos refreshes — inherent to row
  memoization (any re-render used to recompute them as a side effect);
  minute-granularity cosmetic, self-healing on the active-thread path.
- **R59-N1**: the HostDashboard bits-helper import run remains
  non-alphabetical after the R58-N2 head-move (the block was never
  sorted — full sort deferred).

### Outcome

- Three disjoint files, three lanes (2 expert agents + lead), zero
  out-of-spec hunks (reviewer-verified hunk inventory). All shipped items
  ride pre-existing symbols; no new state machines, no behavior deltas
  beyond the registered W1 class.

### VERIFY — close-out addendum (post-commit)

- Round commit: `e699258`. `bun scripts/mc.ts reconcile` re-ran the
  gates at the round HEAD: verify exit 0 (the CLI re-run — 259 tracked
  files with the R58 ledger now archived); freshness recomputed at
  `e699258` (0/44 records FRESH); history **H-108** (RECONCILE)
  appended; gates GREEN. The "commit hash appended post-commit" promise
  is discharged by this addendum.

## Closed rounds (condensed index)

- **R58 — R51-N6 host payout-radio C-F13 roving tabindex + R50 P2#10
  date-format standardization** (DONE; archived ledger
  `docs/archive/rounds/R58.md`; commits `c0a2d9b` + close-out `b5eed83`):
  the host payout radiogroup roves (tabIndex 0/-1, arrows select AND
  focus — the fourth and last radiogroup); `formatDateShort` shared in
  bits, the host/admin date dupes retired onto the shared helpers,
  deliberate variants documented. Reviewer agent-58b69483 PASS — 0/0/3
  (N1 fixed in-cycle). Gates: verify EXIT=0 + 146/146 (OOM class
  documented) + browser E2E (maya) roving verified end-to-end.

- **R57 — R56-N1 blank-draft write suppression + R56-N3 stats sub-label
  clamp + R50-N2 host-tab 36px hit targets (+ stale R47-W2/R48-N1
  strikes)** (DONE; archived ledger `docs/archive/rounds/R57.md`; commits
  `d61afa6` + close-out `1d459ab`): a fully-blank wizard form never
  persists (debounce + unmount flush share the rule; a blank open creates
  no key; a manual blank-out keeps the last contentful draft); the
  "Views to bookings" sub-label clamps at 0; the host tabs at 36px (38px
  rendered). Reviewer agent-8ee2d32f PASS — 0/0/4 (nits fixed in-cycle).
  Gates: verify EXIT=0 + 146/146 (the OOM environmental class documented;
  isolated re-runs green) + browser E2E (the no-key blank open proof).
  mc reconcile GREEN H-106.
- **R56 — R55-N1 wizard-draft skip-write-on-match + R55-N2 server-side
  conversion clamp + R51-N5 migrations reconciliation** (DONE; archived
  ledger `docs/archive/rounds/R56.md`; commits `796d39a` + close-out
  `84cb14d`): the hydrated-snapshot baseline (an untouched reopened draft
  is never rewritten — no ts refresh, no TTL re-arm; the shared predicate
  governs the debounce AND the unmount flush); bookingConversion clamped
  [0,100] server-side; `1_reconcile_drift` + `migration_lock.toml` +
  resolve --applied (history ↔ live schema agree; fresh envs replay
  0_init + reconcile). Reviewer agent-5b423e22 PASS WITH WARNINGS 0
  blockers (W1 documented in-cycle). Gates: verify EXIT=0 + 146/146 (one
  environmental boot-flake) + browser E2E (the skip round-trip: ts
  unchanged on untouched reopen, advances on edit). mc reconcile GREEN
  H-105.
- **R55 — R54-W2 bell ref-lag race (structural) + R54-W3 shared
  NOTIFICATIONS_PAGE_SIZE + R54-N4 stale-append guard + R52-N1 wizard
  draft flush-on-unmount + R52-N5 shape-guard hardening (read AND write
  sides) + R51-N4 metric clamps + R52-N4 restored-images hint** (DONE;
  archived ledger `docs/archive/rounds/R55.md`; commits `82a03c4` +
  close-out `fabe8a6`): the bell's keep-vs-reset decided inside the
  functional setList updater from the freshest prev.items.length (the sub-ms
  ref-lag class structurally removed); the notifications page size has one
  source of truth; stale keyset pages cannot gap the open list; wizard
  drafts survive a full unmount inside the 300ms debounce window on every
  path including the wizardKey remount (a useIsoLayoutEffect flush, per the
  reviewer's W1); degenerate numeric states hold the last valid draft
  instead of stranding one the restore rejects; reply-minute boundaries and
  conversion render coherently. Reviewer agent-c7eb9ffc PASS WITH WARNINGS
  0 blockers (W1+W2 fixed in-cycle). Gates: verify EXIT=0 + 146/146 (one
  documented environmental boot-flake) + browser E2E (maya + demo; the
  flush round-trip, Start-fresh no-resurrect, corrupt-draft rejection, the
  W2 invalid-pause hold, the restored-images hint, the bell's 40-row
  deep-list preservation through a real 25s poll tick). mc reconcile GREEN
  H-104.
- **R54 — W3-rest-2 AlertDialog focus-restore family (AdminDashboard ×5 + CommunitiesView ×2) + R51-N1 rejection-note prefill + R51-W3 bell poll-reset guard + in-cycle page-1 take fix** (DONE; archived ledger `docs/archive/rounds/R54.md`; commits `a99a230` + close-out `9cf5cd9`): the AlertDialog family completes the R48-c→R53 controlled-dialog rollout (every Dialog AND AlertDialog restores the opener; the trigger-less default read from the Radix source — reviewer W1 reworded in-cycle); rejectionNote prefills on re-reject so a re-queued listing's reason survives re-review (overview API ships it behind the admin gate; slice(0,300) mirrors the server cap); the bell guard keeps loaded-older rows through the 25s poll + visibility catch-up while open, plus the in-cycle E2E-found page-1 take fix (30→31 peek-row — the R51 Load-older footer could never render past 30). Reviewer agent-f37f764b PASS WITH WARNINGS 0 blockers (W2/W3/N4 registered → the R55 queue). Gates: verify EXIT=0 + 146/146 (three documented environmental flakes, zero assertion failures) + browser E2E (admin + demo). mc reconcile GREEN H-103.

- **R53 — B-14 recently-viewed rail on discover + W3-rest dialog focus-restore batch + R52-N3 wizard draft TTL + "Start fresh"** (DONE; archived ledger `docs/archive/rounds/R53.md`; commits `83bd058` + close-out `8c778ed`): B-14 — localStorage `vybe:recently-viewed` (cap 12, dedupe-by-id-with-front-move, 30-day per-entry TTL, shape guards, SSR-safe) recorded on detail-visit payloads (404s never record), rendered as the mount-gated discover rail (SectionHead + native scroller in the rail rhythm, slim RecentlyViewedCard carrying card-DTO fields only, visually capped 8, hides when empty — the reviewer's B1 touch-pan-y blocker fixed in-cycle + W1 dead API dropped + W2 a11y parity added); W3-rest on ExperienceView lightbox + report, AdminDashboard reject-experience + reject-payout, CommunitiesView report-post + start-community; R52-N3 draft hygiene — WIZARD_DRAFT_VERSION 2 with finite ts, 30-day TTL on read, "Start fresh" quiet affordance. Reviewer agent-3ab4825d cycle-1 FAIL (B1) → fixed in-cycle → PASS. Gates: verify EXIT=0 + 146/146 (two documented environmental flakes) + browser E2E. mc reconcile GREEN H-102.

- **R52 — B-11 wizard draft persistence + W3-rest HostDashboard focus-restore batch + peg-constant propagation + motion guards + swatch hover** (DONE; archived ledger `docs/archive/rounds/R52.md`; commits `7e8f569` + close-out `514a7b1`): B-11 — the last unshipped P6 item — versioned {v:1,step,form} localStorage drafts keyed per host (300ms debounced writes behind a draftReady hydrate barrier; useIsoLayoutEffect hydrate before paint; shape + try/catch guards; cleared on publish; quiet 6s "Draft restored" notice; reviewer W1 numeric-only-tweak gate fixed in-cycle); W3-rest on all six HostDashboard dialogs (activeElement capture + onCloseAutoFocus byte-faithful); N3 the remaining "3.75" peg copies ride SAR_PER_USD (×4 surfaces, copy character-identical); W4 motion-reduce guards; N2 avatar-swatch opacity→border hover. Reviewer agent-98aeb5c0 PASS WITH WARNINGS 0 blockers (W1 fixed in-cycle; N1–N5 registered). Gates: verify EXIT=0 + 146/146 ×3 + browser E2E. mc reconcile GREEN H-101.

- **R51 — P6 host batch + P7 pagination pair + TripsView dialog focus-restore + receipt peg constant** (DONE; archived ledger `docs/archive/rounds/R51.md`; commits `e2f64a1` + close-out `95de017`): B-5 payout destination chosen by the host at request time (BANK_TRANSFER|PAYPAL radio chips + humanizer; admin paid-notification names the destination honestly); B-6 rejectionNote persisted (sanitized 300-cap; approve/pause/feature clear it; quiet "Reason from Vybe" block + honest "No reason given" fallback); B-12 exact groupBy/_sum aggregates; B-17 editable minGuests (effective-merge min≤max 422; bounded Selects); B-18 real responsiveness (median reply + answered % from the 100-thread window; host-initiated threads excluded); B-20 views→bookings conversion; B-15 Trips + B-16 bell keyset "load older" pagination; W3 TripsView dialog focus-restore trio; N1 receipt peg via SAR_PER_USD. Reviewer agent-aef98b78 PASS WITH WARNINGS 0 blockers (W1/W2/W5/W6 fixed in-cycle; W3 + N1–N6 registered). Gates: verify EXIT=0 + 146/146 ×2 + browser E2E + live curl matrix. mc reconcile GREEN H-100.

- **R50 — hover-outline removal + user-journey fixes + consistency sweep + REA progress check** (DONE; archived ledger `docs/archive/rounds/R50.md`; commits `b3c5c09` + close-out `1748be5`): card articles' focus-within outlines removed (mouse clicks no longer paint; keyboard rings preserved on stretched buttons); R47-W2 guest receipt restored as the cancelled-row kebab "View receipt" dialog (code/guests/total paid/card••last4/refund/USD charge line/transaction — zero API changes); R48-W3 focus-restore propagated to BookingModal/HelpDialog/LegalDialogs; kebab 44/36px; audit sweep — outline-ring AA token ×9 files, Trips tabs 36px, Messages py-8 + dvh compensation + shared EmptyState, host rows title-first, payout method humanized, grammar/locale/radius fixes. Reviewer agent-74086e0d PASS WITH WARNINGS 0 blockers (W1/W2/W4 fixed in-cycle; W3 registered). Gates: verify EXIT=0 + 146/146 + browser E2E. mc reconcile GREEN H-99.

- **R49 — card hover de-slop + CategoryChip rows in cards + TripsView layout parity + repo-wide AI-slop animation sweep** (DONE; archived ledger `docs/archive/rounds/R49.md`; commits `7843571` + close-out `74c9b8d`): the card family's ONLY hover is a 200ms image opacity dim (transform lift + scale zoom + hover shadows retired; `.card-lift` deleted from globals.css — elevation policy texts amended to match); the plain-text category line became the shared `CategoryChip` row (icon + tint + quiet duration — the detail-page component; aria-labels byte-identical; skeleton chip line aligned); TripsView max-w-5xl → max-w-7xl (browse parity, measured 1265px); transform-hover slop swept repo-wide (active:scale-95 ×12, hover:scale ×5, gallery zooms ×3 → color/opacity hovers; functional motion preserved). Reviewer agent-0c79c155 PASS WITH WARNINGS 0 blockers (W1/W2/W3/W5 + N1 fixed in-cycle); verify EXIT=0 + 146/146 + browser E2E (chip+icon cards, zero .card-lift DOM, Trips parity); mc reconcile GREEN H-98 at the round HEAD.

- **R48 — search inputs (What→Who) + card visual polish + auth-modal page-jump fix** (DONE; archived ledger `docs/archive/rounds/R48.md`; commits `ca6f563` + close-out `ae96188`): Airbnb-pattern research round (live airbnb.com homepage + /experiences — Where/When/Who, no What; GetYourGuide blocked, single benchmark disclosed) → hero SearchBar reordered Where/When/Who with an inline guests stepper wired end-to-end (API guests param clamp 0–16 → maxGuests gte, store SearchFilters.guests, FilterBar "N+ guests" chip, empty-state reset, MobileSearchJump → Where trigger; q preserved via the desktop palette — mobile free-text removed, disclosed W1); cards polished under a content freeze (badge photo-overlay pill AA 15.25:1/14.88:1, image zoom + card-lift hover, uniform rhythm, outline-ring focus); auth-modal background jump root-caused (react-remove-scroll margin-right vs scrollbar-gutter:stable double-compensation, measured −15px squeeze) and killed via the @supports override + AuthModal opener-capture/onCloseAutoFocus focus restore. Reviewer agent-b4b01333 PASS WITH WARNINGS 0 blockers (N2 fixed in-cycle; W1–W3 + N1/N3/N4/N5 registered); verify EXIT=0 (244 files) + 146/146 + lead browser E2E (guests=2 commit + modal scrollY/width stable); mc reconcile GREEN H-97 at the round HEAD.

- **R47 — P1 completion: booking success/row diet + search-surface consolidation + card anatomy refinement** (DONE; archived ledger `docs/archive/rounds/R47.md`; commits `85d7b98` + close-out `41e1c10`): BookingModal success dieted to the strict close-the-loop anatomy (hero + code · facts line · Total paid · ONE CTA · two links; narrowing disclosed; the orphaned R30-5 host-notification firstMessage restored into TripsView messageHost after the reviewer caught its loss); TripsView rows 10→4 fields + kebab preserving every critical action; the R46-deferred search-surface consolidation landed (seven surfaces → one canonical SearchBar + one FilterBar-with-sort + one CategoryPill + one scroll contract); cards refined to badge · title · category·duration · price · rating with honest signal gating (zero-review cards render no rating; popularity badge rejected — LIST select nulls it). Reviewer agent-236fd6a3 PASS WITH WARNINGS 0 blockers (W1 fixed in-cycle; W2/W3 registered); verify EXIT=0 + 146/146 + lead browser golden path VYB-J4GKX5 + reviewer independent pass; mc reconcile GREEN H-96 at the round HEAD.

- **R46 — booking journey polish + wishlist reachability** (DONE; archived ledger `docs/archive/rounds/R46.md`; commits `ae46867` + close-out `e50e197`): numbered checkout step indicator + sr-only aria-live progress, slot start–end time ranges, five-block success diet with the long tail behind a collapsed "Details" disclosure, desktop Wishlist nav pill (auth-gate + replay), LegalDialogs sr-only descriptions; REA MCP verification (decision 1b) — `rea mcp doctor` healthy + `analyze-web-bundle` exit 0 on Vybe's own bundle only (Airbnb excluded on ToS). Reviewer agent-042d92ea PASS WITH WARNINGS 0 blockers (W1 fixed in-cycle, W2 discharged post-edit); verify EXIT=0 ×2 + 146/146; mc reconcile GREEN H-95 at the round HEAD.
- **R45 — application-wide UX simplification** (DONE; archived ledger `docs/archive/rounds/R45.md`; commits `0c3ea51` + close-out `9954f8f`): four audit agents (e1c2aee5/9af55561/4c446e9c/680d52bb, 48 findings) → ~35 visual-only fixes across 12 files — checkout money-moment calm (order recap, one currency line, slot scarcity suffixes, receipt reorder), trip-card clarity (title-first, code on footer hairline, mobile rail wrap), social flattening (feed un-trapped, hairline posts, inline chat timestamps), one KPI/pill grammar (admin 6 tiles, host number-first StatCards, ink pills), mobile nav de-duplication. Reviewer agent-83c600d3 PASS WITH WARNINGS 0 blockers (W1/W2 fixed in-cycle); verify EXIT=0 ×2 + 146/146; mc reconcile H-94.
- **R44 — landing/detail UX simplification** (DONE; archived ledger `docs/archive/rounds/R44.md`; commit `e468b60`): two audit agents (design agent-936f3ace + inventory agent-1ac0c857) → visual-only implementation across 10 surfaces — hero ~580→286px (first card row ~780→493px @1440×800), one price grammar on every card surface, photo overlays capped, MatchBadge/Trending → ink chip, filter pills quieted, SectionHead de-chipped, detail fold tightened + low-stakes sections unboxed, radius unified 2xl, header-search flame → neutral. Reviewer agent-e8706693 PASS WITH WARNINGS 0 blockers (W1/W2 + N1/N3/N4/N5 fixed in-cycle); gates EXIT=0 + 146/146; partial outcome (Reserve-in-fold) honestly recorded; post-commit reconcile H-93.
- **R43 — documentation re-consolidation** (DONE; archived ledger `docs/archive/rounds/R43.md`; commit `336b9bd`): TASKS.md merged into ROADMAP, R34–R42 ledgers archived byte-verbatim, CHANGELOG compressed + byte-verbatim snapshot, drift repaired; reviewer agent-550acd0e cycle-1 REJECT (pre-written gate-evidence cells — the V-18 class) → fixed in-cycle → cycle-2 PASS WITH WARNINGS 0 blockers; verify EXIT=0 ×3 + 146/146 + mc GREEN H-90.

- **R42 — P4 polish pair** (DONE; archived ledger `docs/archive/rounds/R42.md`; ROADMAP R42 head item):
  B-13 — the help dialog (HelpDialog.tsx module-store singleton at the app
  root): support@vybe.io + C-F6-guarded copy buttons + three-tier booking-code
  prefill (row code → latest-booking lookup over the guestId-scoped GET
  /api/bookings → honest fallbacks incl. a codeError branch); entries: Footer
  Contact support (pre-auth by design), status-agnostic Trips Get help, and
  the legal-footer address now opens the dialog. B-19 — the booking-holder
  carve-out in the detail GET + reviews mirror (SELF-paused only: PAUSED &&
  !suspendedByAdmin && !pausedBySuspension && booking count on the caller's
  guestId > 0; moderation-paused/PENDING/REJECTED keep the identical 404) +
  the read-only paused render (attribution-neutral banner, no booking
  widgets/sticky bar, Message-the-host live, hard-reload survival, host's own
  listing unchanged with real dates [W1]); new test describe pins the matrix;
  145→146 tests. Reviewer agent-c604305e PASS WITH WARNINGS 0 blockers
  (W1/W2/W3 fixed in-cycle + one disclosed copy-neutralization); [REG]
  exp-create limiter 15→30/min drift repair (17 hostA creations vs 15/min,
  measured). Gates: verify EXIT=0 + 146/146 green ×4 + mc GREEN H-87.

- **R41 — community RETURN loop** (DONE; archived ledger `docs/archive/rounds/R41.md`; ROADMAP R41 head
  item): B-4 — post create + member fanout in one transaction (unmuted ACTIVE
  members minus author, take 200 joinedAt-asc); unread-row-as-throttle dedupe
  (the R33 isomorph + read:false — reading the bell re-arms); mute on
  CommunityMembership.mutedAt (PATCH /api/communities/:id {muted},
  cmember-throttled, non-member 404) + members-only hero-band toggle;
  COMMUNITY joins the notifications whitelist same-moment with its first
  producer; bell icon + /communities/ deep-link branch + visibilitychange
  catch-up; CommunitiesView silent visibility refetch; pure module
  src/lib/community-notifications.ts; reviewer PASS WITH WARNINGS 0 blockers
  (W1/W2 fixed in-cycle); 143→145 tests; gates EXIT=0 + mc GREEN H-84.

- **R40 — booking round follow-through** (DONE; archived ledger `docs/archive/rounds/R40.md`): B-7 host
  check-in / no-show mark-completed window — POST /api/bookings/:id/complete with
  the job's exact transition semantics (window = slot start, the cancel guard's
  complement; conditional-updateMany race vs the job; no seats/refund/counter
  writes; the job's COMPLETION notification pair) + the HostDashboard mirror
  Check action; reviewer PASS WITH WARNINGS 0 blockers (W3 fixed in-cycle; W1
  accepted under the no-test-code policy with live browser evidence; W2
  registered); verify EXIT=0 + first suite 143/143; REG-GATE H-72 incident
  disclosed + remediated via the R28–R39 post-commit pattern.

- **R39 — booking round** (DONE; archived ledger `docs/archive/rounds/R39.md`): B-8 checkout re-validation
  (client re-check at the details→payment transition; server race-guard untouched),
  B-9 guest-count amendment (new amend route, natural idempotency, integer-cents
  delta, accumulating refunds, cancel-route increment change), QA2-3 reminder
  deep-link pin; reviewer PASS WITH WARNINGS 0 blockers (W1/W2/W5 fixed in-cycle);
  gates EXIT=0 + 143/143.

- **R38 — visual consistency follow-through** (DONE; archived ledger `docs/archive/rounds/R38.md`; user mandate):
  three further Messages layout-shift mechanisms eliminated (container-scoped
  autoscroll — page provably stays at scrollY 0 on live sends; min-h-16 chat header;
  absolute desktop nav badge) + Home loading-state CLS (ReviewsSkeleton twin 516px,
  card skeleton meta+host rows, hero stats row) + Footer dead-links repair (boolean
  gate, all 20 requireAuth call sites audited); reviewer PASS WITH WARNINGS, 0
  blockers; gates EXIT=0 + 143/143 + mc GREEN H-69.

- **R37 — cross-page visual consistency** (DONE; archived ledger `docs/archive/rounds/R37.md`; user mandate):
  Messages desktop navigation layout shift root-caused to two mechanisms and fixed
  (lazy-chunk skeleton byte-mirror; global scrollbar-gutter reservation) + Home audit
  fixes (rail chip-priority ladder, mobile composer clearance); frozen-skeleton probe
  docH constant; reviewer cycle; gates EXIT=0 + 143/143.

- **R36 — full-product QA audit** (DONE; archived ledger `docs/archive/rounds/R36.md`; user mandate): four
  audit subagents + live browser matrix → 54 findings (0 Critical · 4 High) → ~40
  fixed (implementation subagent + review cycle-1), 14 registered with reasons;
  golden path E2E browser-verified; reviewer PASS WITH WARNINGS, 0 blockers; gates
  EXIT=0 + 143/143 post-cycle-1.

- **R35 — repository excellence** (DONE; archived ledger `docs/archive/rounds/R35.md`; user mandate): audits
  A-1–A-4 (four parallel read-only subagents) → minimal-diff remediation + 5 tests
  (138→143) + hygiene (upload/ untracked, shots/ + db-repair removed, 12 Radix deps
  removed); adversarial reviewer PASS WITH WARNINGS (cycle-1 fixes applied); gates
  EXIT=0; browser QA three widths clean.

- **R34 — documentation streamline** (DONE; archived ledger `docs/archive/rounds/R34.md`; docs only): names verified
  ALL-CAPS (18 living + 24 archive), living-docs reference scan clean, PROGRESS slimmed
  79,946 → 17,220 bytes with zero content loss (archive byte-diffs), ROADMAP/TASKS
  refreshed via subagents, 41-route drift + 7 stale claims fixed, gates EXIT=0 before +
  after.
- **R33 — B-3 pre-event reminders + R32 post-review follow-ups** (DONE; ledger
  `docs/archive/rounds/R33.md`; commit `25eadce`): jobs-tick reminders (24h/2h windows,
  per-(booking,window) dedupe, REMINDER type + Trips link, `src/lib/reminders.ts`) +
  suspended-member gating, stale-response guard, skeleton honesty, register hygiene.
  Tests 138/138.
- **R32 — B-2 community member list** (DONE; ledger `docs/archive/rounds/R32.md`; commit
  `c204d10`): public paginated members endpoint + avatar grid + refetch on membership
  change. Tests 134/134.
- **R31 — B-1 community↔experience bridge** (DONE; ledger `docs/archive/rounds/R31.md`;
  re-land `cf61835` after the third sandbox rollback): posts carry experience cards
  (APPROVED-only validation), composer attach-search, booking-success suggestions.
  Tests 133/133.
- **R30 — journey-redesign P0 audits + 14 P1/P3 friction fixes** (DONE; ledger
  `docs/archive/rounds/R30.md`; hash disclosure: `f1d74b9`/`d6546ce` rollback-lost, tree
  in `3b70550`): audits produced the `TASKS.md` register; both user-reported bugs,
  duplicate-booking guard, host pause/cancel UIs, .ics/directions, review eligibility,
  save-intent replay, occupancy window.
- **R29 — UX/UI audit + redesign** (DONE; ledger `docs/archive/rounds/R29.md`): landing
  15 bands → 8 sections; hero rebuilt; card overlays standardized; auth
  credentials-only + personalization; nav text-only. Tests 131/131; browser QA
  light+dark × desktop+mobile.
- **R28 — review follow-through** (DONE; ledger `docs/archive/rounds/R28.md`): B6
  lint-ignore (0 warnings), B2 dev-DB reseed (user-approved), VYBE-5 CI workflow
  in-repo (dormant until a remote exists).
- **R27 — knowledge-base consolidation** (DONE; ledger `docs/archive/rounds/R27.md`;
  ADR-004): 13 → 8 living docs; backlog absorbed into ROADMAP; traceability+baselines
  merged into `docs/EVIDENCE.md`; round artifacts + closed ledgers archived verbatim.

- **R26 — Wave 1 completion** (DONE; ledger + W3 follow-through addendum:
  `docs/archive/rounds/R26.md`; commits `df86366`, `2f34f68`, `dae0ed9`,
  `7b0987c`): forgot-password journey (single-use SHA-256 tokens, anti-enumeration,
  session revocation, dev opt-in shortcut, `/?reset=` deep links) + W2-10 a11y leftovers +
  the first docs-consolidation pass (R26-W3) + Wave-3 dispositions (TRUST_PROXY operator
  fix, report-index drift disproven, CI honestly deferred). Tests 131/131; independent
  adversarial review PASS WITH WARNINGS (agent-a33ea580), corrections in cycle 1.
- **R23–R25 — condensed records** (2026-11-17 docs backfill by R26): these rounds landed
  with commit-message records and (R24) a plan ledger (`docs/archive/rounds/R24.md`)
  but without PROGRESS sections — an honesty gap closed by that backfill. Detail level is
  intentionally condensed; the commit messages and the R26 CHANGELOG entries carry the
  evidence.
  - **R23 — search unification + SAR display + browser-realtime fix** (DONE): three expert
    audits drove five implementation waves — the search-commit contract unified across all
    three search surfaces, page-by-page view fixes, the SAR display model, and a
    browser-socket realtime repair — each browser-verified plus independent review.
  - **R24 — filter UX simplification** (DONE): one always-visible chip row replaced the
    hidden toggle panel + duplicated category tiles (Airbnb/GetYourGuide pattern), shared
    CityChoices/DateChoices so hero and results provably render one behavior, popover md+ /
    bottom sheet mobile with instant apply; VLM independent visual review PASS after one
    correction cycle.
  - **R25 — product-audit Wave 1+2** (DONE): histogram denominator, mission-control ADMIN
    gate (+401 test), checkout capacity consistency, the approved filter simplification
    (More-filters chip, Any-price, summary chips + Clear-all, dead minPrice removed),
    first-party host image upload (`/api/uploads`), cancellation tiers on the sidebar,
    checkout no-dates escape, SAR preview on host price entry, light-mode AA fixes, mobile
    search focus ring, communities inline retry. Gates: tsc/eslint 0, tests 128/128,
    agent-browser E2E across the set.
- **R22 — weakest-areas design wave** (DONE; ledger `docs/archive/rounds/R22.md`;
  commit `ff0af3c`): reviews/FAQ/final-CTA/StatStrip/rails upgrade closing the R20
  deferrals #5+#8; design review PASS WITH WARNINGS, 0 blockers (agent-fb5c4825).
- **R21 — public-facing experience transformation** (DONE; CHANGELOG entry;
  `cb70d44`): marketing-module rebuild of the discover landing; the research/design/plan
  artifacts it produced now live at `docs/archive/rounds/R20.md`
  (archived at R27).
- **R20 — homepage UX self-review round 2** (DONE; ledger + plan
  `docs/archive/rounds/R20.md`; commit `9c1b5d3`).
- **R19 — evidence-integrity repair** (DONE; ledger + plan
  `docs/archive/rounds/R19.md`).
- **R13–R18** — ledgers already archived (`docs/archive/rounds/R13.md` …
  `R18.md`); R5–R12 history: `CHANGELOG.md` + `docs/archive/AUDITS.md`.

