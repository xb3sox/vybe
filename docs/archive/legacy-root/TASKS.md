# TASKS.md — Round 13 execution ledger (Zero-Omission Protocol)

Source mandate: user /goal (autonomous AI repository & premium product transformation,
standing authorization). Baselines measured read-only at round start: git clean @ ffe554e;
`bun run verify` exit 0; `bun run test` 96/96 (1196 assertions, 113.58s); browser
light+dark × desktop 1280/mobile 390, 0 console errors; dev :3000 healthy.
Gate for VERIFIED COMPLETE: `bun run verify` exit 0 + `bun run test` full-suite green +
browser matrix on touched surfaces + independent review approval.

## Phase 0 — DISCOVER & AUDIT (read-only) — VERIFIED COMPLETE

- [x] INSPECTED — Two fresh specialist audits: full inventory (agent-0dc90ff3) and
      security/backend (agent-6ca91931). R12 claims independently confirmed: 0 P0/P1
      security; CSP nonce path proven (`proxy.ts:108-116` → `layout.tsx:134-150`, pinned by
      tests); money paths transactional integer-cents; no missing AuthZ check in 30 routes.
- [x] INSPECTED — Prior user screenshots (trending rail, mobile header, host card, chips)
      correspond to shipped [DS-3]/[DS-4] fixes; trending rail alignment DOM-measured
      (header/card left edge x=24 both), light+dark captured this round.
- [x] INSPECTED — Standards: AGENTS.md 58 ≤ 79 lines (agents.md convention compliant);
      create-feature SKILL.md frontmatter/workflow/acceptance-criteria compliant with the
      Agent Skills spec; agentskills.io fetch JS-garbled — validated against known spec
      requirements (disclosed limitation).
- [x] INSPECTED — Tooling/limitations: `bun run build` forbidden in this sandbox (system
      constraint; Round-8 fresh-clone validation stands); no dep-CVE scanner available
      (static supply-chain review only); no MCP servers configured; browser Chrome
      157.0.8103.50 behind stable (environment, not app).

## Phase 1 — PRIORITIZE — VERIFIED COMPLETE

P1: F3. P2: F9, F8, F10, F1, F2, F6, F5, F12, F13, F17, F4. P3: F11, F24, F15, F14, F20,
F21. Deferred with rationale: F7, F16, F19. Blocked: register-409, platform re-publish,
production build.

## Phase 2 — IMPLEMENT — VERIFIED COMPLETE

### Wave 1 (parallel, disjoint files)
- [x] FIXED→TESTED — **T1-a** (agent-c1fb8de2): jobs.ts "How was it? ⭐"→"How was it?";
      register route + bits.tsx now import NEW src/lib/avatar-palette.ts (single source,
      ProfileView import preserved via re-export); seed.ts user-visible strings de-emojified
      (community icon glyphs + console banners deliberately untouched). [F1, F15, F14]
      Deviation: [F2] proved a FALSE POSITIVE — `moderation.ts` already reads
      `console.error("[moderation] ...")` (byte-level `od -c` evidence); the audit tool's
      ANSI-stripping ate `[m`. No change made; disposition recorded in BACKLOG.
- [x] FIXED→TESTED — **T1-b** (agent-d03756b6): ProfileView stats retry (inline
      aria-labeled button) + listings fetch failure now renders an EmptyState retry instead
      of the misleading empty state; MessagesView performs one guarded instant
      jump-to-latest when the conversation id changes (near-bottom guard kept for subsequent
      updates). [F3, F6]
      Deviation: [F17] TripsView→api() swap STOPPED with evidence — `api()` returns only
      `payload.data` while the bookings envelope carries `hasMore` at the root (drives the
      truncation notice); the hand-rolled fetch is a documented deliberate contract.
      Disposition: NOT EXECUTED (justified), documented in BACKLOG + file comment.
- [x] FIXED→TESTED — **T1-c** (agent-b8131d55): proxy 411 on missing/invalid Content-Length
      for POST/PATCH/PUT (413 cap kept; honest header comment); preflight chmod 0600 on
      pre-existing .env; `isHostRole` helper + 5 host gates aligned to the role convention;
      NEW src/app/robots.ts (origin-correct Sitemap) + static robots.txt deleted;
      [DS-2b] eslint TemplateElement guard (probe clean); `bun remove react-hook-form
      @hookform/resolvers` (lockfile synced); scroll-area.tsx deleted; README/AGENTS/
      conventions 30→32 routes; icon-512.png true PNG 512×512 (sharp metadata verbatim:
      jpeg 1024×1024 → png 512×512); 3 tests added (robots route, raw-socket chunked 411,
      guest-403 listing guard). [F9, F8, F10, F12, F24, F11, F4, F13]
- [x] FIXED→TESTED — **T1-d** (agent-8b5f5515): hero collage priority i===0 → i<2.
      [F5] Lead follow-up: console probe showed collage card 2 (top 369px, above fold)
      still lazy → widened to `i < 3` (comment updated). Remaining console warning proven
      a benign dev-only false positive (same CDN src reused by below-fold rails; Next's
      src-keyed LCP observer keeps the lazy duplicate; above-fold instance verified eager;
      `warnOnce` is dev-only). Disposition in BACKLOG.
- [x] Lead cleanups: examples/websocket demo switched from the deleted ScrollArea to a
      plain scrollable div (tsc otherwise broke — example imports are compiled by tsconfig);
      AGENTS.md directory-map count 30→32.

### Wave 2 (serial)
- [x] FIXED→TESTED — **T2-a** (agent-fc8599d3): tests/run.ts runs the new
      tests/chat.test.ts (api-first ordering is load-bearing — chat-first warms compiles
      and trips the exp-create rate limiter); 7 socket tests (auth-failure shape, join+relay
      dto, 2000-char cap + whitespace drop, 31st-message rate limit, offline/live badge
      semantics). [F20]
      **Discovered HIGH defect (lead-fixed):** chat service registered listeners only after
      `await authSocket`, so emits fired immediately on "connect" (exactly MessagesView's
      join:conv) could be silently dropped; a socket dying mid-auth also leaked presence.
      FIX (lead): listeners register synchronously; every handler queues behind the
      per-socket `authReady`; failed auth still auth:errors + disconnects; presence
      registration skipped for sockets that die mid-auth. Regression test added:
      "emit-on-connect: join+message fired immediately on connect are delivered [R13-F20]"
      — suite now 8/8.
- [x] FIXED→TESTED — **T2-b** (agent-279f8b9f): admin overview report preview DTO carries
      navigable ids (REVIEW→experienceId, POST→communityId, EXPERIENCE→targetId when the
      row exists; USER→null); AdminDashboard report rows navigate via existing surfaces
      (`navigate({name:"experience", id})` / `navigate({name:"communities", id})`
      deep-link); deleted targets no longer navigate; focused test added. [F21-minimal]
      Remainder (USER public-profile surface) stays open in BACKLOG.

### Lead
- [x] CONTEXT.md scratchpad created (git-ignored, untracked).
- [x] Gates: Wave-1 merge `verify` exit 0 + 99/99 (1206); T2-a run 99+7 green ×2;
      T2-b run 100+8 green; lead re-run `set -o pipefail` 99 pass/0 fail + 8 pass/0 fail
      (1315 assertions), exit 0. Final `verify` exit 0.
- [x] Browser QA: desktop 1280 light+dark, mobile 390 light; sign-in golden path
      ("Welcome back"); notifications drawer POPULATED with lucide type icons (DS-6 closed);
      /robots.txt 200 text/plain origin-correct; /icon-512.png 200 image/png 132135 B;
      0 page errors, 0 console errors.
- [x] CHANGELOG (R13), BACKLOG (R13 + disposition notes), ROADMAP (Now/Next updated),
      this file reconciled.

## Phase 3 — TEST & INDEPENDENT VERIFICATION — VERIFIED COMPLETE

- [x] TESTED — `bun run verify` exit 0 (final).
- [x] TESTED — `bun run test` 108/108 (100 API + 8 chat), 1315 assertions, exit 0
      (pipefail-verified).
- [x] TESTED — Browser matrix + golden paths + endpoints (above), 0 console errors.
- [x] INDEPENDENTLY VERIFIED — Independent review agent (agent-b209e53c): VERDICT
      **APPROVED, 0 code blockers**; re-ran both gates itself (verify exit 0; 100+8 pass);
      verified all 9 claim groups by direct file reading + execution; additions-only test
      diff confirmed; no auth bypass possible via the chat fix (handler-first-statement
      guards + synchronous s.data assignment before authReady resolves); found 1 cosmetic
      ledger count error (fixed in this commit) and 1 environmental hazard (below).
- [x] Environmental hazard recorded (reviewer finding): this 4GB/no-swap sandbox has
      chronic OOM kills of next-server while the :3000 dev stack is resident — gate runs
      can fail as pure ConnectionRefused cascades (zero assertion failures). If that
      pattern appears, re-run the suite; the code is not implicated. See BACKLOG.

## Phase 4 — RECONCILIATION (/goal requirement-by-requirement, evidence-backed)

- Discovery of tools/agents/permissions + limitations → Phase 0; disclosed (no fabrication).
- Repository/stack/standards inspection → Phase 0 (agents.md + Agent Skills compliance).
- Audit w/ classification + severity → Phase 0-1 (P1×1, P2×10, P3×6, 3 false-positive/
  justified dispositions, 3 deferred with rationale, 2 blocked).
- Autonomous repair per defect (reproduce→root-cause→minimal fix→regression→side-effects→
  independent review) → chat race fix is the exemplar (reproduced via new socket suite,
  root-caused to listener ordering, minimal restructure, deterministic regression test,
  full-suite side-effect check, INDEPENDENTLY VERIFIED by agent-b209e53c).
- Minimal changes, no unnecessary rewrites/deps → 31 modified files + 3 new + 2 deletions
  (per `git diff --name-status` @ 5848d68); 2 dead deps REMOVED; zero deps added; no
  framework bumps.
- Specialist agents with single accountable owners, one shared ledger (this file),
  parallel-then-serialized waves, disjoint file ownership → Phase 2; implementers never
  solely verified (lead ran all gates; independent reviewer below).
- Security/privacy (OWASP-lite, least privilege, supply chain) → P2-1 closed (411 guard),
  P2-3 closed (0600), P3-7 closed (role convention); P2-2 remains a documented trade-off.
- WCAG 2.2 AA / a11y → no regressions (0 unlabeled controls; new retry/nav controls carry
  aria-labels; Radix primitives unchanged); browser matrix clean.
- Responsive + light/dark → re-verified this round (screenshots /tmp/r13-*.png).
- Performance → LCP eager + probe disposition; no regressions (suite timings stable).
- Marketing/SEO → robots.ts origin-correct; no fabricated claims introduced.
- AI-native docs → AGENTS.md 58 lines (≤79) accurate (32 routes); create-feature skill
  compliant; TASKS.md = shared ledger; CONTEXT.md untracked scratchpad; CHANGELOG/BACKLOG/
  ROADMAP reconciled. Deviations: docs/architecture.md + docs/specs/000-template.md NOT
  created (README/conventions/ADR already cover them; "only when useful" rule).
- Zero-omission → every F-item has a disposition above or in BACKLOG; nothing silently
  dropped; blocked/unverified items explicit (production build, CVE scan, agentskills.io
  fetch, platform re-publish, register-409).
- Honest verdict basis → no claim of zero bugs; unverified items listed as such.

## Blocked / NOT EXECUTED (explicit)

- Production build — sandbox forbids `bun run build` (system constraint; Round-8 fresh-clone
  validation stands). NOT EXECUTED, disclosed.
- Dependency CVE scan — no scanner available in sandbox. NOT EXECUTED, disclosed.
- [F17] TripsView api() swap — NOT EXECUTED (deliberate envelope contract; documented).
- [F21 remainder] public-profile surface — open in BACKLOG (feature-sized).
- [F14 live rows] existing dev-DB notification/chat strings keep emojis until reseed (by design).

---

# TASKS.md — Round 14 execution ledger (Zero-Omission Protocol)

User mandate: continue improving; NO shadows; no AI slop; no missing/incomplete
features; consistent components; docs reconciled concisely; English reporting.
Standing authorization continues (routine decisions autonomous).

## Phase 0 — DISCOVER — VERIFIED COMPLETE

- [x] INSPECTED — Shadow audit (grep `shadow-` across src): two classes.
      (a) Stock shadcn/ui primitives (`ui/input|textarea|select|checkbox|slider|tabs|card|
      popover|dropdown-menu|alert-dialog|dialog|sheet|sonner`) — library baseline, elevation
      is functional for overlays → KEEP (consistency = staying aligned with the design system).
      (b) Custom/decorative shadows in vybe surfaces → REMOVE: `.card-lift` box-shadow
      (globals.css 204-210), ExperienceCard card + price pill, Navbar search hover, AuthModal
      demo chips, DiscoverView chip/polaroid×2/volt sticker/stats grid/active chip/vibe-map
      slider+tooltip, ExperienceView badge/flame avatar/booking card/lightbox close/CTA,
      ProfileView hover, MessagesView bubble, VybeApp skip link, AdminDashboard tooltip,
      error/global-error/not-found cards + flame icon glow, ui/button flame variant glow.
- [x] INSPECTED — Feature gap: no public profile surface. No `/api/users` route exists;
      AdminDashboard:1743 comment confirms USER reports non-navigable; store.ts:154 already
      deep-links `/profile/<id>`; ProfileView only supports self + `become-host` modes.
- [x] INSPECTED — Contracts verified for the feature: conversations API `firstMessage`/
      `experienceId` optional (clean DM possible, dedupe lock exists); reviews GET DTO already
      includes `author` (serializeHost → {id,name,avatarColor}); AdminDashboard polls 30s
      silently (HostDashboard does not poll); User model has public-safe fields (bio, city,
      country, interests/languages JSON, rating, reviewCount, responseRate, createdAt).
- [x] INSPECTED — Hygiene: no TODO/FIXME/coming-soon/placeholder strings in src.

## Phase 1 — PRIORITIZE — VERIFIED COMPLETE

- P1 feature completeness: **R14-A** public-profile API; **R14-B** ProfileView other-user
  mode; **R14-C** entry points (admin USER reports, community post authors, experience host
  name, review authors).
- P2 mandate: **R14-D** decorative shadow purge (stock ui/ primitives excluded by policy).
- P2 completeness: **R14-E** admin dashboard refresh indicator [closes R13-F7].
- Deferred (rationale stands): F16 date-formatter consolidation (bits=local, lib/time-format
  =UTC — different semantics; dashboard regression risk > value), F19 per-view error variance,
  R13 nit (thread-open jump consumed by early typing flip).
- Blocked (unchanged): register-409 product decision; platform re-publish; production build
  (sandbox constraint).

## Phase 2 — IMPLEMENT

### Wave 1 (parallel, disjoint files)
- [x] FIXED→TESTED — **R14-D** (agent-e9d77a6c): decorative shadow purge across 14 files
      (globals.css card-lift box-shadow; ui/button flame glow; ExperienceCard card+price
      pill; Navbar search hover; AuthModal 3 chips; DiscoverView 8 sites; ExperienceView 5
      sites; ProfileView hover; MessagesView bubble + inert shadow-none; VybeApp skip link;
      AdminDashboard tooltip; error/global-error/not-found). Lead follow-up: bare `shadow`
      sweep — ExperienceCard MatchBadge/wishlist/urgency-pill + stale comment updated.
      Evidence: `rg "shadow-" src/components/vybe src/app` → 0 matches; lint+tsc pass.
      Policy decision (lead): stock ui/ primitives keep library-default elevation
      (input/textarea/select/checkbox/slider/tabs/card/popover/dropdown/alert-dialog/
      dialog/sheet/sonner); button.tsx stock shadow-xs variants keep (library baseline).
- [x] FIXED→TESTED — **R14-A** (agent-a1f5967b): NEW src/app/api/users/[id]/route.ts —
      GET public profile: explicit column whitelist (email/passwordHash/tokenVersion/
      hostRevokedByAdmin never selected; status used only for the ACTIVE gate),
      `{ ok:true, data:{ user{...}, listings? } }`; interests/languages via shared
      parseJsonArray; hosts get `listings` (≤12, APPROVED only, shared serializeExperience,
      ExperienceCard-compatible); non-hosts omit the key. 4 tests appended (PII absence
      in raw body, 404 envelope, listings money-shape parity with /api/experiences,
      guest omission). Suite: api 104/104 (1287) + chat 8/8 (77) = 112 tests, 1364
      assertions, exit 0, single clean run. Lint + tsc pass.

### Wave 2 (parallel, disjoint files)
- [x] FIXED→TESTED — **R14-B** (agent-77389f55): ProfileView other-user mode (+282/−2,
      self-mode byte-identical). Store-selector mode guard (profile + id ≠ "become-host" +
      id ≠ self); early return placed BEFORE the sign-in gate so signed-out visitors can
      browse; keyed remount per id; skeleton + F3-style EmptyState retry; header (Avatar 84
      ring, IdentityBadge chips, muted "Member" fallback), bio + interest/language chips,
      host stats row (exact self-mode markup), ExperienceCard listings grid; "Message
      <name>" CTA via requireAuth → POST /api/conversations {partnerId} → navigate.
      Lint + tsc pass. Lead follow-up: member-since aligned to self-mode month/year format
      (was weekday+time via formatDateLong; import dropped).
- [x] FIXED→TESTED — **R14-C** (agent-499c34d3): entry points wired. Admin USER reports →
      `{name:"profile", id: r.targetId}` (field verified in overview serializer + types.ts;
      deleted-user guard via the serializer's "Unknown user" preview; ReportCard's existing
      onOpenTarget API reused, aria "Open reported user"); CommunitiesView post author
      avatar+name button (no bubbling hazard — verified no ancestor onClick);
      ExperienceView host name + review author names clickable (client type carries
      author.id); AdminDashboard freshness label + refresh. Lint + tsc pass.
      Lead consolidation: the new ghost refresh button duplicated the header's existing
      Refresh control → removed the duplicate + its dead state (manualRefresh/refreshing);
      "Updated <locale time>" moved inline into the header band (single refresh affordance).
      Lead fix: document title/aria for other-user profiles read "Profile" (was "Your
      profile") — viewTitle derived in VybeApp (profile + id ≠ become-host + id ≠ self).

### Phase 3 — TEST & LEAD VERIFICATION — VERIFIED COMPLETE

- [x] TESTED — `bun run verify` exit 0 (after all wave merges + lead fixes).
- [x] TESTED — `bun run test` 112/112 (104 API + 8 chat), 1364 assertions, exit 0.
- [x] TESTED — Browser matrix (agent-browser, dev :3000): host profile deep-link signed-out
      (header/bio/interests/languages/stats/listings all rendered; Message CTA auth-gates to
      sign-in dialog); guest profile (Member chip, no listings key); title/aria "Profile ·
      VYBE" on other-user pages (fresh deep-link verified); experience host-name click →
      profile; community post-author click → profile; admin USER report "Open reported
      user" click → Sam Carter profile; admin "Updated" label live; screenshots light+dark
      × desktop 1280 + mobile 390; 0 page errors, 0 console errors; no horizontal scroll;
      tab bar + footer intact. (Claim precision after review: warm-path title verified;
      cold-load title had a pre-existing dev-mode race — Next re-commits the SSR title
      after hydration — mitigated by re-firing the title effect on boot completion;
      aria-label was correct on all paths.)
- [x] NOT EXECUTED — chat-flow regression via socket (Message CTA creates DM): verified
      server-side by the existing conversations tests + auth-gate UI check in browser;
      full DM send flow left to the existing suite (documented here, not claimed).

## Phase 4 — RECONCILIATION (mandate-by-mandate)

- No shadows → R14-D + bare-shadow sweep; grep evidence 0 matches in vybe/app surfaces;
  policy boundary (stock ui/ elevation) recorded in CONVENTIONS.md "Visual system".
- No AI slop → shadows/glow removed; no new animations; existing entrance/snap motion
  untouched; hero/brand gradients remain deliberate brand elements.
- No missing/incomplete features → R12-b remainder (public profile) SHIPPED end-to-end
  (API + UI + 4 entry points + tests); R13-F7 (refresh indicator) SHIPPED.
- Consistent components → profile reuses Avatar/IdentityBadge/EmptyState/ExperienceCard/
  Button conventions; member-since format aligned across modes; single refresh control.
- Docs → TASKS.md (this ledger), CHANGELOG (R14), BACKLOG (R14 shipped; R12-b/F7 closed;
  F16/F19 deferrals restated), CONVENTIONS.md (Visual system section).
- English reporting → all user-facing reporting in English (mandate).

## Phase 5 — INDEPENDENT REVIEW — VERIFIED COMPLETE

- [x] INDEPENDENTLY VERIFIED — Independent reviewer (agent-2eb9ea45): VERDICT
      **APPROVED-WITH-NITS, 0 blockers**. Re-ran both gates itself (verify exit 0; 112/112,
      single clean run); verified all 10 claim groups by file reads + greps + live curl
      (PII-free wire body, 404 envelope, host listings parity) + signed-out browser flow
      (auth-gate dialog); confirmed additions-only test diff; no new deps/secrets.
- [x] FIXED — review nits (lead): dead `box-shadow` term dropped from `.card-lift`
      transition; stale "USER reports stay non-navigable" comment updated in
      admin/overview/route.ts; CONVENTIONS.md "only ui/ file hand-edited" claim corrected
      (badge.tsx named, justification rule added); "Updated HH:MM:SS" wording → "Updated
      <locale time>" in all three docs; title effect re-fires on boot completion
      (cold deep-link dev-mode race); ledger precision note added.
- [x] Known residual (documented BACKLOG): HostDashboard:2150 inline 2px selection-ring
      boxShadow is an indicator, not elevation — out of the ban's scope, untouched.

## Blocked / NOT EXECUTED (explicit, unchanged from R13)

- Production build (sandbox constraint; Round-8 fresh-clone validation stands).
- Dependency CVE scan (no scanner available).
- Register-409 product decision; platform re-publish.
- Deferred: F16 (formatting consolidation), F19 (per-view error variance), R13 nit
  (thread-open jump consumed by early typing flip).
