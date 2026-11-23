> Register CLOSED and archived at R27 close (ADR-004): the actionable content was absorbed into `docs/ROADMAP.md` (open items, Blocked, Later) and `docs/EVIDENCE.md` / `docs/CONVENTIONS.md` (operational notes); this file is preserved verbatim as the historical record through R26.

# BACKLOG — open-items register

Dispositions here map to the work-item pipeline (`docs/CONSTITUTION.md` §1): Implemented →
DONE (evidence in the round ledger) · Identified → BACKLOG/READY · Blocked → BLOCKED ·
Deferred → parked with rationale (`docs/ROADMAP.md` Later). IDs reference
`docs/archive/AUDITS.md` (the Round 5 audit; later rounds use R13-/R14-/R15-/R16-/
R17-/R18- prefixes and live in `docs/archive/rounds/` ledgers; the active ledger is
`docs/PROGRESS.md`).

## Implemented (verified by gates)

- [R19] Round 19 — baseline re-verification and evidence-integrity repair (see CHANGELOG
  2026-11-15 (R19) / `docs/PROGRESS.md` R19 ledger): the C-X1 gate went red at HEAD
  `f530dc0` — this file cited a pre-fix R17 verify log under `docs/archive/rounds/`
  (exact path spelled in the R17 ledger and the R17 CHANGELOG entry) that the `*.log`
  gitignore rule had kept out of version control (`git log --all` empty; unrecoverable). Living docs corrected to state the truth;
  historical records (R17 ledger, R17 CHANGELOG entry) preserved verbatim with the
  erratum recorded forward (R19 ledger + CHANGELOG). Systemic practice adopted: evidence
  claims cite only versioned paths or embed the measured numbers + reproduction command
  (`docs/baselines.md` pattern). Zero application-code changes. Verified: verify EXIT=0,
  tests 127/127 (1515) single clean run; independent review PASS WITH WARNINGS, 0 blockers
  (agent-385c80e2) — `docs/PROGRESS.md` R19 ledger; Mission Control evidence refreshed at
  the round HEAD via `scripts/mc.ts` (post-commit evidence-refresh commit).
- [R18] Round 18 — Mission Control (ADR-003; see CHANGELOG 2026-11-15 (R18) / `docs/PROGRESS.md`
  R18 ledger): git-persisted project state (`project-state/state.json`, zod fail-closed,
  atomic writes, evidence-backed seed), single-writer CLI `scripts/mc.ts` (transition
  guards, `--file` override, history on every mutation), read-only `GET /api/mission-control`,
  floating widget + side panel (four dimensions, 11-area roadmap, ranked blockers, release
  gates, next action, activity; C-L5/C-L6/C-X5 clean, 44px targets, light+dark),
  commit+14-day evidence freshness with reconcile auto-reopen (explicit `gate` tags on
  records; REG-* CRITICAL production-blocking), third test suite registered in
  `tests/run.ts` (11 tests/52 assertions). Verified: verify EXIT=0, tests 127/127 (1515),
  CLI probes incl. VERIFIED refusal + REG fail-path + reconcile red-path (7 verify-gated
  milestones reopened incl. MC-201, test-gated untouched), GET 200, browser QA light+dark ×
  desktop+mobile. Independent review: PASS WITH WARNINGS, 0 blockers (agent-c067f4bb);
  W1 (reopen count 6→7) + W2 (stale test count) fixed in correction cycle 1 of max 3;
  N1–N5 addressed, N6 cosmetic-accepted.
- [R17] Round 17 — operating-system reconciliation (ADR-002; see CHANGELOG 2026-11-15 (R17)
  / `docs/PROGRESS.md` R17 ledger): constitution v1.1 (five pillars, rule IDs stable;
  BASELINE phase; work-item pipeline; PASS / PASS WITH WARNINGS / REJECT ladder + 3-cycle
  cap), knowledge base (PROJECT/ARCHITECTURE/PROGRESS/DECISIONS + ROADMAP rename; README
  slimmed; R16 ledger archived; stale root duplicates preserved under
  `docs/archive/legacy-root/`), traceability regrouped by pillar, gate scope = full
  knowledge base. Evidence-backed repo repair: 28 untracked remnants removed (middleware/
  proxy fatal crash-loop, robots.txt conflict 500, R12-orphaned deps breaking tsc — the
  pre-fix failure log was captured locally only; the `*.log` gitignore rule kept it out
  of version control and it is now unrecoverable (R19 erratum; 40 tsc errors / EXIT=2
  remain evidenced by this ledger and the R17 commit message). Verified: verify EXIT=0
  (235 files, 14.06s), tests 116/116 (1463) builder + reviewer, live probes 200/200/CSP×1.
  Independent review: PASS WITH WARNINGS, 0 blockers (agent-c0157889); findings fixed,
  1 correction cycle.
- [R16] Round 16 — engineering constitution (AI operating system, ADR-001; see CHANGELOG
  2026-11-15 (R16) for the full ledger): docs/CONSTITUTION.md (precedence, 9-phase
  mandatory workflow, eight philosophies → numbered C-* rules with per-rule
  Required/Prohibited/Enforcement/Verification, cross-cutting controls, DoD per task
  class, justified-exceptions register incl. the R14→R15 elevation reconciliation as
  C-L6), docs/traceability.md (rules → files → enforcement → verification → status +
  enforced-vs-documented honesty note), docs/baselines.md (measured DORA-adapted metrics,
  every number with its reproduction command), NEW scripts/check-conventions.ts (zero-dep
  gate: elevation C-L6, origins C-ARC1, secrets C-SEC5, emoji C-X5, doc paths C-X1;
  fail-closed; wired into `bun run verify` + standalone `audit:conventions`), AGENTS.md
  constitution-first routing + CLAUDE.md pointer, R15 ledger archived
  (docs/archive/rounds/R15.md), route-count drift fixed (32→34 across 6 docs),
  HostDashboard category ring boxShadow→outline (gate-caught pre-existing violation).
  Verified: verify EXIT=0 ×3 (12–21s), tests EXIT=0 116/116 (1463 assertions) single
  clean run, browser QA (homepage render, host sign-in, create-dialog active ring),
  violation path probe-proven exit-1-fast; independent review round 1 CHANGES-REQUIRED
  (1 blocker: gate hang on non-global regex violation path — fixed, re-proven by reviewer)
  → round 2 APPROVED-WITH-NITS, 0 blockers (agent-c4df2767).
- [R15] Round 15 — homepage transformation + docs restructure (see CHANGELOG 2026-11-15
  (R15) for the full ledger): premium editorial Discover view (IA A–J), hero search
  cluster, embla rails, unified card system, real Leaflet + OpenStreetMap city map,
  /api/reviews/recent social proof, seed homepage-slot guarantees + P2002 collision
  fix, zero-value hero stats hidden. Verified: verify 0, tests 116/116 (1463),
  browser light+dark × desktop+mobile 0 page errors, independent APPROVED-WITH-NITS
  (0 blockers).
- [R5] Full audit fixes — security, RBAC, money, tests (see AUDITS.md §2).
- [R6] Float → integer cents migration (checksum-verified, wire format unchanged).
- [R7] CSP rollout — per-request nonce + strict-dynamic; 3 regression tests.
- [R7a] Self-healing boot — self-hosted fonts, empty-DB auto-seed preflight.
- [R8] Preview/published outage — frame-ancestors allowlist, dev supervisor, force-dynamic.
- [R8b] `middleware.ts` → `proxy.ts` (Next 16 convention); production re-verified in-session.
- [Docs] AGENTS.md, create-feature skill (spec-validated), CONVENTIONS.md, ADR template,
  ROADMAP/BACKLOG/CHANGELOG; gitignore hygiene; artifact untracking.
- [R5-A-9] Report dedupe (`duplicate:true`) + reporter notifications on resolve/dismiss/delete.
- [R5-D-7] Admin DELETE for reported posts/reviews (+ rating recompute, dashboard action).
- [DS-1] Design-system polish — theme-consistent overlay surfaces (price pill, category
  chip, heart, urgency chip, gallery +N, lightbox close), ONE search (navbar desktop +
  global mobile bar), nav dedupe (dropdown no longer repeats Trips), declutter (marquee,
  float, ping halos, glow orbs, noise, logo glow/rotate, ✦/⚡/Sparkles removed), hero
  copy rewrite. Browser-verified light+dark, desktop+mobile; independent review APPROVED.
- [DS-3] Round 10 — registry & layout pass: rail alignment (RowSection header/cards/Browse-all
  share container edges at every viewport), hero collage de-overlapped (title-safe grid),
  header upgraded with registry components — mobile Sheet menu (closes gap: Wishlist/Profile/
  Host dashboard/Create/Admin were unreachable on mobile) + desktop Command instant search
  (server suggestions: experiences/cities/categories, Enter = full search), footer rebuilt on
  Separator/flex-gap (+ Trips link), DS-2 eslint `bg-white` guard shipped + probed.
- [DS-4] Round 11 — brand & mobile polish (user-reported, 3 screenshots): logo mark redrawn
  (single-apex V, white left arm + volt right arm); branded boot splash (logo + shimmer bar,
  reduced-motion safe) replaces the plain pulsing box; mobile header decluttered (theme toggle
  desktop-only, new Sheet Settings row); notification type map emoji → lucide icons; "Your
  host" card rebuilt for mobile (stacked layout, nowrap stats, full-width Message button,
  💬 → MessageCircle); zero-emoji sweep — interest chips (Auth/Profile/Communities),
  community tiles (legacy DB emoji rows resolve via CommunityGlyph; new rows store icon keys),
  booking success, report dialogs, dashboards, Trips refund/review chips, rating filter, and
  server notification titles; flame-glow shadows removed from dashboards; hero staggered
  entrance (reduced-motion aware), rails snap-scroll, grid cards bottom-aligned (host row
  mt-auto), empty-trending-rail guard; footer gains a real "Popular cities" column (wired to
  search). Review follow-ups: community-create `icon` schema relaxed to icon keys (max 24,
  default compass) + create regression test; icon picker 44px targets; splash logo
  non-interactive when onClick absent. Tests 96/96 (1197).
- [R12] Round 12 — audit-driven wave (see CHANGELOG 2026-11-14 (R12) for the full ledger):
  marketing sections (hero CTAs, how-it-works, image category/city tiles, FAQ, honest stats),
  SEO infrastructure (sitemap, JSON-LD, metadata hardening, icon set + manifest), security and
  reliability fixes (headers, process shutdown, chat hardening, Report indexes, moderation
  retry), UX completeness (booking cancel affordance, loading skeletons, posts report/delete,
  community deep-links, post-register welcome + consent, mobile fix batch), copy governance
  (em/en dash purge, terminology, honest payout copy), perf (store selectorization, memo),
  and dead-code removal (22 ui components, 9 deps). Verified: verify 0/0, tests 96/96 (1196),
  browser matrix light+dark x desktop+mobile, 0 console errors.
- [R13] Round 13 — autonomous repair wave (see CHANGELOG 2026-11-14 (R13)): proxy 411
  body guard, .env 0600, host role-gate alignment, chat emit-on-connect race fix + 8-test
  socket suite, ProfileView stats/listings error states, MessagesView thread-open jump,
  admin report target navigation (REVIEW/POST/EXPERIENCE), robots.ts, hero eager images,
  jobs/seed emoji sweep, true-PNG icon, 2 dead deps + scroll-area removed, avatar palette
  single-sourced, docs 30→32, [DS-2b] template-literal guard. Verified: verify 0/0,
  tests 108/108 (100 API + 8 chat, 1315), browser matrix 0 console errors, robots/icon
  live 200, notification icons populated-state verified.
- [R14] Round 14 — shadow purge + public profiles (see CHANGELOG 2026-11-14 (R14)):
  decorative shadows removed from every custom surface (elevation border-only; stock ui/
  primitives keep library defaults); NEW `GET /api/users/[id]` (PII-free whitelist DTO,
  ACTIVE-only, host listings via shared serializer, 4 tests); ProfileView other-user mode
  (public, signed-out viewable, retry states, host stats/listings, message CTA); entry
  points wired (admin USER reports, post authors, host name, review authors); admin
  freshness label + consolidated Refresh (R13-F7 closed); "Profile" vs "Your profile"
  titles. Verified: verify 0/0, tests 112/112 (1364), browser matrix 0 console errors.

## Identified (open, actionable)

- [R26 note] Wave 3–4 backlog (from the user-approved audit roadmap). Closed at R26
      with evidence: TRUST_PROXY collapse (fixed via operator config — Caddyfile owns
      the XFF headers, per-client buckets now live), Report-index drift (verified
      non-existent — DB carries all three schema indexes), docs consolidation (one
      canonical docs home; closed ledgers archived), baseline re-tests (per-round gates).
      Still open: CI pipeline (DEFERRED — no git remote/forge exists; a workflow file
      would be dead config; revisit when a remote lands), Arabic/RTL tier-1
      (logical-property groundwork landed across R24–R26), real PSP for checkout,
      SMTP + email verification (the opt-in `VYBE_DEV_RESET_TOKENS` shortcut is the
      honest stopgap), analytics basics, Redis-backed multi-process rate-limit/
      notifications state. Ask-First items still awaiting a human decision: B2 dev-DB
      reseed, B6 qa-artifacts eslint-ignore.
- [R20 note] Demo-seed list/detail consistency: `/api/experiences?limit=1` can return an
  id whose detail endpoint 404s, and list ordering is not stable between calls (R20
  review N1; the experience view's honest not-found state handled it). Candidate: stable
  ordering + a detail-existence guarantee in the seed or the list serializer — scoped
  decision, needs a repro case first.
- [R20 note] The "R15 UX self-review follow-ups (9 accepted items)" row referenced a list
  that was recorded only in the R15 delivery chat summary — never versioned, unrecoverable
  after that session ended (the conversation-memory dependence Mission Control exists to
  eliminate; same integrity class as the R19 erratum). Resolved in R20: a fresh versioned
  audit lives in `docs/archive/rounds/R20.md` and replaces the lost list.
- [R20 note] Sandbox filesystem rollbacks can silently destroy uncommitted work and even
  recent commits (R19's original commits were lost this way; disclosed in the R19 ledger).
  Mitigation: keep uncommitted windows short; commit as soon as gates pass. An in-repo
  auto-commit hook is a candidate, not assumed — scoped decision on first recurrence.
- [R19 note] Evidence captured under gitignore-matched paths (`*.log`, `qa-artifacts/`)
  silently loses persistence — the R17 "archived" pre-fix log was never versioned and
  died with its sandbox session (gate-caught in R19). Practice going forward: evidence
  references cite versioned paths only, or embed the measured numbers + reproduction
  command (docs/baselines.md pattern); gitignored artifacts are acceptable only when the
  ledger itself says so explicitly (R18 precedent). A durable-evidence home for future
  gate logs (e.g. a versioned `docs/archive/rounds/*.log.txt` or force-added artifacts)
  is a candidate, not assumed — scoped decision on first real need.
- [R18 note] Mission Control CLI has no task-level subcommand (milestone tasks were
  corrected through the validated state lib); an `mc task --id MC-x-Ty --status` subcommand
  is the follow-up if task rows are edited more than rarely. The same gap covers the
  current-activity text — R19 refreshed it through the validated state lib (same
  disclosed-deviation precedent).
- [R18 note] Evidence staleness in Mission Control is commit+14-day based (state.ts
  freshness); content-based per-record file scoping (which exact files a record covered)
  is a recorded candidate, not assumed. `docs/archive/rounds/R18.md` Honest
  limitations; ADR-003 consequences.
- [R18 note] Git-ignored `qa-artifacts/` scratch JS yields 3 eslint no-unused-vars warnings
  (0 errors) — fix is an eslint-ignore addition, a gate-affecting tooling change (Ask-First
  per constitution §6); tracked as MC blocker B6 rather than silently applied.
- [R16 note] Numeric doc drift ("32 API routes" survived R14/R15 additions across 6 docs)
  passed the doc-path existence check — that check validates paths, not numbers. Pattern
  going forward: measured counts cited in docs embed their reproduction command
  (docs/baselines.md); re-derive counts at round close and let review re-run them.
- [R16 note] Secret scan matches the documented policy (AUTH_SECRET is 64-hex); non-hex
  literal secrets are out of scope, and the E2E harness's dev-only non-hex literal
  (tests/run.ts) must stay clean by design. Scan scopes documented in the traceability
  honesty note; widen only with a false-positive analysis.
- [R13-F17 note] TripsView intentionally bypasses `lib/api()`: `api()` returns only
  `payload.data`, but the bookings envelope carries `hasMore` at the root (drives the
  truncation notice). Documented in-file; an envelope-returning `api()` variant is the
  follow-up if ever needed.
- [R13-F5 note] Next dev-only LCP `warnOnce` false positive: the collage and the rails can
  reference the same CDN image URL and the observer's src-keyed map keeps the lazy
  below-fold duplicate. Above-fold instance verified eager; dev-only, no action.
- [R13-F7] CLOSED in [R14] — admin dashboard shows an "Updated <locale time>" freshness label
  (stamped on every successful poll) with the single consolidated Refresh control.
- [R13-F16] Date/time formatting is implemented 4× (lib/time-format, bits, both dashboards);
  consolidation deferred — regression risk in the 2857/2586-line dashboards outweighs the
  dedupe value today.
- [R13-F19] Per-view "Couldn't load / Retry" blocks repeat EmptyState config; acceptable
  per-view variance, revisit if a 5th+ copy appears.
- [R14 note] Cold deep-link load: on some dev-mode loads Next re-commits the SSR document
  title after hydration, racing the SPA's imperative title effect (pre-existing at
  baseline). Mitigated in R14 by re-firing the effect on boot completion; aria-label is
  correct on all paths. Re-check against a production build before treating as app defect.
- [R15 note] Seed fallback bump edge: a 23:59 window-end slot colliding with another
  same-experience instant bumps +7min past midnight (00:06) — stays unique (no P2002)
  but escapes its day window; cosmetic only (an honest-empty section, never a wrong
  listing).
- [R15 note] Dev DB is stale relative to the seed (predates community seeding: 0
  communities, hence the hidden hero stat). `bun run db:seed` refuses non-empty DBs by
  design; refreshing the demo DB is approval-gated (destructive). Test DB seeding is
  proven green by the suite.

## Blocked

- Published domain 500 — platform edge re-registration; not an app defect.
- Register 409 enumeration — needs the email-verification product decision.

## Deferred (accepted, documented in `docs/ARCHITECTURE.md`)

- Redis-backed shared state; Postgres + FTS; RTL tiers 2–3.
- Stripe payments, first-party image storage, SMTP, Sentry.

## Disposition notes (R13 audit findings)

- [R12-b remainder] CLOSED in [R14]: public-profile surface shipped (API + ProfileView
  other-user mode + USER-report navigation with a deleted-user guard). Known limitation:
  the deleted-user guard keys on the overview serializer's exact "Unknown user" preview
  string; if that wording changes, the affordance may appear for a deleted user and the
  profile page's own error state handles the miss (bounded, non-breaking).

- [F2] "misspelled `oderation]` log prefix" — FALSE POSITIVE: byte-level check (`od -c`)
  shows correct `[moderation]`; the audit tool's ANSI-stripping ate the `[m` (same artifact
  as the R12 review nit).
- [F14] Seed emoji strings fixed at source only; the live dev DB keeps its old seeded rows
  until the next reseed (minimal-change decision).
- [R13 ops note] Gate-run OOM hazard (environmental): the sandbox has killed next-server
  processes under memory pressure while the :3000 dev stack is resident; affected
  `bun run test` runs show pure ConnectionRefused cascades with ZERO assertion failures.
  Re-run the suite in that case (independent reviewer reproduced + cleared this twice in
  R13; a clean re-run was fully green). R20 addendum: the hazard can now produce two
  consecutive red runs when the dev server has ballooned (measured 38% RSS); remediation
  that worked — recycle the dev server (supervisor self-heal, R7a precedent), then re-run
  green. Process correction: never write a gate-evidence record before its referenced run
  has actually finished (V-18 was written early and needed corrective record V-19;
  disclosed in the R20 ledger).
- [R13 nit] MessagesView thread-open jump can be consumed by a peer-typing flip that
  arrives before the first messages render (minor UX edge, not a correctness bug —
  independent review).
- [DS-5] Mobile bottom stacking contract (documentation note, kept): the experience booking
  bar assumes MobileTabBar h-14 with `pb-safe` INSIDE (footprint exactly 56px). If
  `viewportFit: "cover"` is ever added to the viewport meta, switch the bar to `bottom-14`
  (today's `calc(3.5rem+env)` would float). No viewportFit change shipped in R13.
