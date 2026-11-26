# CHANGELOG

Summary only — evidence and detail live in the round ledgers (the live round in
`docs/PROGRESS.md`; closed rounds in `docs/archive/rounds/`) and commit messages.
R34–R42 entries below were compressed to summary spines at the R43 documentation
round — the full pre-compression file is preserved byte-verbatim at
`docs/archive/CHANGELOG-THROUGH-R42.md` (74,713 bytes; sha256
065eb9a592d573c1d954e05078a90f8e937963463f62471f8882acbe8dd5a774). R23–R25
entries are a 2026-11-17 docs backfill (those rounds landed with ledgers/commit
messages but without this file's entries — closed as part of R26's docs
reconciliation).


## 2026-11-26 (R67)

- **B1 — register anti-enumeration (resolved)**: the 409-on-taken-email +
  session-on-success pair (two account-existence oracles: response diff and
  cookie diff) replaced by a strictly shape-identical generic 201
  `{verificationSent:true}` on both branches — DUMMY_HASH bcrypt timing
  parity, branch-shared GC, P2002 race folded into the taken-email branch,
  and register NEVER mints a session anymore. Every suite registration now
  signs in explicitly (the approved Ask-First wire change).
- **A5-H1 — email-verification journey + mailer seam**: `EmailVerificationToken`
  (PasswordResetToken pattern: SHA-256 digest only, single-use atomic claim,
  24h TTL, one live token per account) + `POST /api/auth/verify-email` (no
  auto-login — a leaked link must not become a session) + session-gated
  `resend` (5/15min) + `/?verify=` deep link + the "Check your inbox"
  register confirmation + `src/lib/mailer.ts` (single transactional-email
  choke point; dev log transport; SMTP provider account = documented ops
  residual). `VYBE_DEV_RESET_TOKENS` is now the ONE dev-token surfacing gate
  (reset + verify, R26 opt-in rationale carried over).
- **Welcome step moved to first login**: account-scoped `welcomeSeenAt`
  (PATCH `/api/profile {welcomeDone:true}`; both exits stamp it — skip
  included) replaces the per-browser localStorage marker; migration
  `4_r67_email_verification` grandfathers pre-R67 accounts.
- **Unverified nudge**: quiet navbar "Verify email" pill (AlertDialog resend +
  dev panel) for signed-in unverified users; soft verification — the account
  stays fully usable.
- **Reviewer-found, same-theme (pre-existing)**: login timing oracle via
  cost-10 seed hashes (~88ms wrong-password vs ~300ms unknown-email) —
  seed cost 12 + transparent cost-12 re-hash on successful login.
- **Round note**: the first R67 attempt was destroyed by the second full
  sandbox wipe (2026-11-26) before commit; re-executed from the remote.
  Suite 146 → **150/150** (4-test verification journey); verify EXIT=0 ×2;
  browser E2E golden paths zero errors. MC: B1 RESOLVED (H-120), MC-603
  VERIFIED (V-45).

## 2026-11-23 (R66) — repo re-foundation

- **Standalone repo**: the project tree re-founded as a clean standalone repo and pushed to
  `xb3sox/vybe` (private) on top of the staged import history — operational layer (docs,
  scripts, E2E suite, chat mini-service, Mission Control state, CI workflow, lockfile) imported
  byte-exact from the R65 source workspace; sandbox-only scaffolding and import-verification
  artifacts excluded; `.gitignore` deduped; package renamed `vybe`. Rebuilt once after a
  sandbox filesystem wipe (the EVIDENCE.md hazard, hit for real).
- **B4 — backup/restore (resolved)**: `scripts/backup.ts` (WAL checkpoint + `VACUUM INTO`
  snapshot, host uploads alongside, sha256 manifest, retention 14, guarded restore with a
  pre-restore safety copy) + `docs/ARCHITECTURE.md` "Backups and restore". Drilled locally;
  G-BACKUP stays UNVERIFIED pending a production-host drill.
- **Mission Control**: `mc set-activity` command added; round-boundary evidence H-116 (verify +
  E2E 146/146 on the rebuilt tree), B4 resolution H-117, narrative refresh H-118.
- **Communication-style directive** recorded in `AGENTS.md` (user directive).
- **CI**: the first remote push triggered workflow run #1; blocked account-side (Actions
  billing) — re-run once cleared.

## 2026-11-25 (R60)

- Design-system audit + library research round (user directive) → selection
  matrix → user approval → **wave 1 executed same round** (matrix items 1–4).
- **R60-A messages behavioral pack**: history pagination wired
  (`?before=`+cursor, scroll-anchored prepend, "Load older messages"), optimistic
  pending bubble with retry/dismiss, `maxLength=2000`, live-"Seen"
  approximation — socket surface + bubble chrome untouched.
- **R60-B image integrity**: 21 dead seed CDN URLs repaired (targeted DB update
  + seed JSON rewrite, idempotent script), VybeImage broken-image fallback
  sized honestly (no infinite shimmer), gallery right-tile `sizes` fix.
- **R60-C admin quick wins**: payout reject-note column (additive API), cap
  disclosures (Users/Reports/Payouts), category colors tokenized
  (CATEGORY_COLORS hex deleted, dark-mode correct).
- **R60-D booking fixes**: capacity math (no silent dead-end; unsatisfiable
  slots explained + auto-adopt), Esc-during-processing toast, real
  message-host CTA (starts the conversation + navigates), mobile Sheet
  checkout <sm (Dialog ≥640px unchanged).
- Gates: verify EXIT=0 ×3; 146/146 (run-3 after the documented OOM class);
  browser E2E zero console errors; reviewer PASS WITH WARNINGS (W1/N1/N2/N5
  fixed in-cycle). Wave 2 (items 5–8) = R61.

## 2026-11-22 (R59)

- Perf/UX (R45 audit registers): D-8 host payout-history mobile fallback — `md:hidden` stacked cards beside the `hidden md:block` table (scroll-capped at the same max-h-96; divergence from the admin 15-item slice documented in-code) · C-9 MessagesView memo splits — `ConversationRow` + `MessageList` (byte-identical markup; socket events re-render only the affected region) · D-10 admin tick containment — `LiveDateStamp` owns the 30s date interval (the dashboard tree stops re-rendering every 30s) + `memo(KpiCard)`; charts deliberately un-memoized (the poll swaps arrays by design).
- Triage: stale R48-W3 struck (HelpDialog/LegalDialogs/BookingModal already carry the opener-capture pattern — grep evidence). In-cycle: R58-N2 import-order nit; reviewer W2 scroll-cap.

## 2026-11-25 (R58)

- A11y: R51-N6 the host payout radiogroup on the C-F13 roving-tabindex + arrow-key pattern (adjacentRadioIndex; one tab stop; arrows select AND focus — the fourth and last radiogroup) · R58-N3 noted: while `busy` the group's tab stop disappears (pre-existing native semantics).
- Dates: R50 P2#10 standardization — `formatDateShort` shared in bits; the host payout-history inline and the admin local `fmtDate` dupes retired; `fmtSlotDate` rides `formatDateLong` (the " · " separator variant gone); fmtDateTime + the header prose date + the time-only refresh stamp documented as deliberate variants.

## 2026-11-25 (R57)

- Wizard drafts: R56-N1 a fully-blank form never writes (debounce + unmount flush share the rule via the defaultCityRef mirror) — a blank open creates no key; a manual blank-out keeps the last contentful draft; post-Start-fresh no blank key is rewritten · reviewer nits: the TTL comment corrected (lazy read-side pruning exists) + the re-arm guard inlined.
- Host dashboard: R56-N3 the "Views to bookings" sub-label clamps the counter at 0 (defensive display) · R50-N2 host tabs at 36px hit targets (Trips recipe, 38px rendered).
- Docs: stale register entries struck at triage — R47-W2 (receipts shipped R50) and R48-N1 (stepper derives its cap from exp.maxGuests/spotsLeft).

## 2026-11-25 (R56)

- Wizard drafts: R55-N1 skip-write-on-match — the hydrated-snapshot baseline (an untouched reopened draft is never rewritten: no ts refresh / no TTL re-arm; the shared predicate governs both the debounced write and the unmount flush; the first real edit breaks the match) · reviewer W1 re-established-match semantics documented in-code.
- Host overview: R55-N2 bookingConversion clamped [0,100] server-side (the client display clamp stays as parity).
- Prisma: R51-N5 migrations reconciliation — `1_reconcile_drift` (migrate-diff SQL, verbatim) + `migration_lock.toml` + resolve --applied on the db-push-built dev db; `migrate status` up to date; fresh envs replay 0_init + reconcile. Stale R51-N3 peg entry struck (shipped R52, triage-verified).

## 2026-11-24 (R55)

- Bell hardening: R54-W2 sub-ms ref-lag race structurally removed (combined items+cursor state; keep-vs-reset decided inside the functional setList updater from the freshest prev.items.length; listStateRef slimmed to {open}) · R54-W3 shared NOTIFICATIONS_PAGE_SIZE constant in lib/constants.ts (route peek take + Navbar deep-list check; byte-identical behavior) · R54-N4 stale loadOlder appends dropped via the cursor-equality guard (no mid-list gaps).
- Wizard drafts: R52-N1 flush-on-unmount (empty-deps unmount flush over mirrored gate refs; a useIsoLayoutEffect so the wizardKey remount path also reads the flushed payload) · R52-N5 numeric shape guard — blank tolerated, degenerate rejected — shared with the write side so a paused "1.5" holds the last valid draft (reviewer W2) · R51-N4 fmtReplyMins coherent boundaries (59.6→"1h") + bookingConversion [0,100] clamp · R52-N4 restored-photos re-upload hint (role="note").

## 2026-11-23 (R54)

- **Round 54 — W3-rest-2 AlertDialog focus-restore family + R51-N1
  rejection-note prefill + R51-W3 bell poll-reset guard + in-cycle
  notifications page-1 take fix (5 files)**: the ROADMAP's queued R54
  group. **W3-rest-2** completes the controlled-dialog rollout — all
  seven remaining AlertDialogs restore the opener (AdminDashboard:
  pause listing, activate, suspend/restore, resolve/dismiss report,
  delete content; CommunitiesView: leave-community, delete-post) via
  the byte-faithful R48-c pattern (parent-dialect opener refs + gated
  `useIsoLayoutEffect` captures + `onCloseAutoFocus` preventDefault +
  `document.contains` + `focus({preventScroll:true})`); the
  trigger-less AlertDialog close-default is the no-trigger no-op
  (focus → `<body>`) — documented precisely after the reviewer's W1
  (seven misdescribing comments reworded in-cycle). **R51-N1**
  rejection-note prefill fixes the silent reason-wipe: re-rejecting a
  re-queued listing without retyping stored `rejectionNote: null`;
  `/api/admin/overview` now ships the stored reason (additive select +
  row field, admin-gated) and the reject dialog prefills it
  (`.slice(0,300)` mirrors the server cap; null stays blank;
  resubmitting unedited is idempotent). **R51-W3** bell poll-reset
  guard: `load({keepDeepList})` skips the page-1 `setItems`/
  `setNextCursor` reset while the popover is open with appended older
  rows (`listStateRef` mirror read at fetch-land time; unread badge
  still syncs; 25s poll + visibility catch-up guarded; open-fetch and
  closed-state polls reset freely). **In-cycle (lead, E2E-found)**:
  `GET /api/notifications` page-1 `take` was 30 with
  `hasMore = rows.length > 30` — impossible on page 1, so the R51
  "Load older notifications" footer never rendered past 30
  notifications; now `take: 31` (peek-row pattern on every page; sole
  consumer is the Navbar bell; no test covered the old behavior).
  Reviewer agent-f37f764b PASS WITH WARNINGS 0 blockers (W1 + N3
  fixed in-cycle; W2 sub-ms ref-lag race, W3 `> 30` page-size
  coupling, N1 badge-only new-notifs while deep-open, N2 desktop
  Suspend → body, N4 open-fetch/loadOlder gap registered). Gates:
  verify EXIT=0 (251 files) + 146/146 on every clean isolated run +
  browser E2E (prefill live through the host re-queue path; ×7
  AlertDialog restores; bell guard proven with 36 seeded notifications
  through both the visibility catch-up and a real 25s poll tick; zero
  page/console errors).

## 2026-11-23 (R53)

- **Round 53 — B-14 recently-viewed rail + W3-rest dialog focus-restore
  batch (×6) + R52-N3 draft TTL/Start-fresh (6 files, client-only)**: the
  ROADMAP's queued R53 group. **B-14** recently-viewed rail on discover —
  new `src/lib/recently-viewed.ts` (localStorage `vybe:recently-viewed`,
  `{v:1, items:[…]}`, cap 12, dedupe-by-id-with-front-move, 30-day per-entry
  TTL, per-field shape guards, try/catch + SSR guards); recording fires when
  the detail payload arrives (404-gated, never during render); the rail
  renders mount-gated after the results grid (SectionHead + native scroller
  in the rail slide rhythm, 260px cards, visually capped 8, hides when
  empty) with a slim `RecentlyViewedCard` (the full cards require the
  29-field DTO — the recent entry carries card-DTO fields only;
  CommunitiesView's attached-experience card is the precedent). **W3-rest**
  completes the controlled-dialog focus-restore rollout: ExperienceView
  photo lightbox (openLightbox captures activeElement at all 3 gallery
  call-sites; in-dialog prev/next never overwrite) + report-experience;
  AdminDashboard reject-experience + reject-payout; CommunitiesView
  report-post + start-community (AlertDialogs ×7 deliberately deferred —
  separate follow-up). **R52-N3** draft hygiene: `WIZARD_DRAFT_VERSION` → 2
  with required `ts` (v1 drafts die at the shape guard; the write
  overwrites), 30-day TTL on read, and a quiet "Start fresh" button on the
  Draft-restored notice (clears + blankForm + step 0 + "Started fresh"
  flip; focus parks on the persistent status `<p>`). Reviewer
  agent-3ab4825d cycle-1 **FAIL — 1 blocker** (B1 `touch-pan-y` on the
  native rail scroller kills mobile horizontal swiping — JS-drag-surface
  class only) + W1 dead API + W2 a11y parity — **all three fixed in-cycle
  by lead** (touch-action verified auto in-browser; dead `clearRecentlyViewed`/
  `excludeId` dropped; rail `role="group"` + review-count `aria-label="N
  reviews"`); N1 rail CLS tradeoff, N2 multi-tab last-write-wins, N3
  privileged-viewer recording, N4 the 429 flake class — registered. Gates:
  verify EXIT=0 (249 files) + 146/146 on every clean run (two documented
  environmental flakes passed on immediate re-runs) + browser E2E (B-14
  visit→record→rail→click→re-rank loop; six Escape focus-restores; Start
  fresh + stale-v1 discard; zero console errors). Evidence: the R53 ledger
  in `docs/PROGRESS.md`.

## 2026-11-23 (R52)

- **Round 52 — B-11 wizard draft persistence + W3-rest HostDashboard
  focus-restore batch + N3 peg-constant propagation + W4 motion-reduce
  guards + N2 avatar-swatch hover (7 code files, client-only)**: the
  ROADMAP's queued R52 group. **B-11** — the last unshipped P6 item —
  wizard draft persistence: a versioned `{v:1, step, form}` localStorage
  snapshot keyed per host (`vybe:wizard-draft:{id}`), 300ms debounced
  writes, hydrate-on-open via `useIsoLayoutEffect` (restored step lands
  before paint), shape-guarded reads, try/catch on read/write/clear,
  cleared on publish, quiet 6s "Draft restored" notice; the reviewer's
  W1 fixed in-cycle — numeric-only tweaks (city/min/max guests/
  duration) count as draft content. **W3-rest** focus-restore on all
  six HostDashboard dialogs (cancelBooking, completeBooking,
  cancelSlot, EditListingDialog, Celebration, wizard — activeElement
  capture + `onCloseAutoFocus` byte-faithful to the
  AuthModal/BookingModal/TripsView pattern; deep-link null-capture
  no-ops are Radix's default). **N3** peg propagation: the remaining
  hardcoded "3.75" copies in BookingModal/ExperienceView/SocialProof/
  Footer now ride the `SAR_PER_USD` constant (rendered copy
  character-identical; the only remaining runtime literal is the
  constant itself). **W4** motion-reduce guards on the AdminDashboard
  listing-preview image + ProfileView hovers. **N2** avatar
  color-swatch hover: opacity dim → border-color hover (permanent
  transparent border — zero layout shift; keyboard roving tabindex
  untouched). Reviewer agent-98aeb5c0 PASS WITH WARNINGS 0 blockers
  (W1 fixed in-cycle; N1 debounce-tail-on-unmount, N2 doomed-opener
  transient-focus comment, N3 no draft TTL/discard path, N4 restored
  images not re-selectable, N5 degenerate-number shape-guard pass —
  all registered). Gates: verify EXIT=0 (248 files) + 146/146 ×3
  (no flakes) + browser E2E (draft round-trip ×2, focus restores on
  wizard + EditListing Escape, all four peg surfaces live, guard +
  swatch classes in DOM, zero console errors). Evidence: the R52
  ledger in `docs/PROGRESS.md`.

## 2026-11-22 (R51)

- **Round 51 — P6 host batch + P7 pagination pair + TripsView dialog
  focus-restore + receipt peg constant (11 code files + schema)**: the
  ROADMAP's queued next group. **B-5** payout destination chosen by the
  host at request time (POST `/api/host/payouts` optional `method`
  BANK_TRANSFER|PAYPAL, default preserved; HostDashboard radio chips;
  history humanizer; admin paid-notification names the destination
  honestly — "PayPal account"). **B-6** rejection reasons persisted on
  the listing (`rejectionNote` schema field + db push; admin reject
  sanitizes 300-cap; approve/pause/feature clear it; "Reason from Vybe"
  quiet destructive block on REJECTED dashboard cards, honest "No
  reason given" fallback). **B-12** exact overview aggregates (groupBy
  status + availability `_sum`, replacing take:200/2000 slices). **B-17**
  editable minGuests (PATCH effective-merge min≤max 422; wizard +
  edit-dialog Select bounded 1..maxGuests; booking-create validation
  untouched). **B-18** real responsiveness (median first-reply mins +
  answered-inquiries % from the bounded 100-thread window; host-initiated
  outreach threads excluded per reviewer W2; null → "New host"). **B-20**
  views→bookings conversion (bookingConversion + totalViews +
  netBookings). **B-15** Trips "Load older trips" keyset pagination
  (strict cursor `createdAtISO|id`, garbage→422, additive nextCursor).
  **B-16** notification-bell "Load older notifications" footer (+ `id:
  "desc"` orderBy tiebreaker for createMany-tied rows). **W3** focus-restore
  on TripsView's cancel/ReviewComposer/amend dialog trio (data-kebab-for
  kebab capture, onCloseAutoFocus byte-faithful). **N1** receipt + amend
  peg copy driven by SAR_PER_USD. Reviewer agent-aef98b78 PASS WITH
  WARNINGS 0 blockers (W1 pay-copy destination + W2 host-first-thread
  exclusion + W5 cap comment + W6 comment overclaims — all fixed
  in-cycle; W3 bell poll-reset + 8 notes registered). Gates: verify
  EXIT=0 (247 files) + 146/146 ×2 post-changes + live API probes +
  browser E2E (PayPal request → PENDING row; reason block on REJECTED
  card; "30m · answers 100%" + "0.1% · 5,320 views · 6 bookings"
  cards; receipt peg; Escape → kebab focus restores; minGuests combobox).
  Evidence: the R51 ledger in `docs/PROGRESS.md`.

## 2026-11-22 (R50)

- **Round 50 — hover-outline removal + user-journey fixes + consistency
  sweep + REA progress check (15 code files)**: the 3 card articles'
  `focus-within` outlines removed (they painted on every mouse click;
  keyboard focus keeps the stretched buttons' own focus-visible rings).
  Journey fixes: R47-W2 guest receipt restored — cancelled Trips rows'
  kebab gains "View receipt" opening a Dialog (booking code · guests ·
  Total paid · card ••last4 · refunded line with honest zero-refund
  fallback · charge-currency USD line · transaction id — every field
  already rode the guest payload, zero API changes); R48-W3 focus-restore
  (opener-capture + onCloseAutoFocus) propagated to BookingModal
  (checkout + nested policy dialog), HelpDialog, LegalDialogs; R47-W3
  kebab 44px mobile / 36px desktop guaranteed by CSS semantics. Audit
  (agent-237cb1cb, 15 findings) → lead fixes: outline-primary →
  outline-ring ×9 files/19 swaps (AA token; light --primary 2.89:1);
  Trips tabs 27→36px + row buttons 32→36px; Messages py-8 rhythm + dvh
  compensation + shared EmptyState; host rows title-first; payout
  "BANK_TRANSFER" → "Bank transfer"; Communities h1/locale/payout-CTA
  grammar. Reviewer agent-74086e0d PASS WITH WARNINGS 0 blockers
  (W1 MessagesSkeleton sync + W2 receipt kebab capture via
  data-kebab-for + W4 comment fix — all fixed in-cycle; W3 the remaining
  13+ controlled-dialog focus-restores registered for R51). REA progress:
  catalog intact (204 CLI commands / 263 MCP tools), MCP bridge
  session-scoped-gone, scoped CLI run on TripsView+ExperienceCard
  completed with disclosed partial coverage. Gates: verify EXIT=0 (246
  files) + 146/146 (OOM re-run protocol) + browser E2E incl. the receipt
  golden path with focus restore. Evidence: the R50 ledger in
  `docs/PROGRESS.md`.

## 2026-11-22 (R49)

- **Round 49 — card hover de-slop + CategoryChip rows in cards + TripsView
  layout parity + repo-wide AI-slop animation sweep (13 code files +
  policy docs)**: the experience-card family lost every transform/shadow
  hover — `.card-lift` (translateY + shadow) and the `scale-[1.03]` image
  zoom retired; the ONE sanctioned card hover is a 200ms image opacity dim
  (`group-hover:opacity-90`, motion-reduce guarded; skeleton chip line
  aligned). The cards' plain-text "Category · Duration" line became the
  shared `CategoryChip` row (icon + category tint + quiet duration text —
  the same component as the detail page; aria-labels byte-identical).
  TripsView `max-w-5xl` → `max-w-7xl` (browse-view layout parity; measured
  1265px). Repo-wide slop sweep: `active:scale-95` ×12 (incl. AuthModal),
  `hover:scale-110/105` ×5, gallery `duration-500 scale-105` ×3 → color/
  opacity hovers; globals.css `.card-lift` deleted (zero users;
  `.shadow-rest` stays — hero SearchBar only) and the elevation policy
  texts amended to match (CONSTITUTION C-L6, CONVENTIONS Visual system,
  check-conventions message — no hover elevation exists anymore).
  Functional motion preserved: typing dots, skeleton shimmer, spinners,
  vybe-pop boot splash, MotionConfig mount entrances. CommunitiesView card
  focus tokens unified to `outline-ring` (was a two-color focus pair).
  Reviewer agent-0c79c155 PASS WITH WARNINGS 0 blockers (W1/W2/W3/W5 + N1
  fixed in-cycle; W4 + N2–N4 registered). Gates: verify EXIT=0 (245 files)
  + 146/146 + lead browser E2E (chip+icon cards, zero .card-lift DOM,
  Trips parity + 5 rows). Evidence: the R49 ledger in `docs/PROGRESS.md`.

## 2026-11-22 (R48)

- **Round 48 — search inputs (What→Who) + card visual polish + auth-modal
  page-jump fix (Airbnb-pattern research round; 10 files)**: Research first
  — live airbnb.com (homepage AND /experiences, pattern-study only): the
  search bar is **Where / When / Who — no "What" free-text**; web_search
  results were generic so the live UI is the primary evidence (GetYourGuide
  blocked — single-benchmark conclusion, disclosed). R48-a
  (agent-1c742a23): hero SearchBar reordered to Where/When/Who — the What
  input removed, a Who guests stepper added (−/"2 guests"/+ · 1–12 ·
  0=Any · aria-live · 44px mobile) wired end-to-end: API `guests` param
  (clamp 0–16 → `where.maxGuests gte`), store `SearchFilters.guests`,
  FilterBar "N+ guests" chip + clear-all, DiscoverView param + empty-state
  reset, MobileSearchJump re-pointed to the Where trigger; `q` contract
  preserved live-verified via the desktop palette (merge both directions);
  zero dangling What-input refs. **Disclosed narrowing (reviewer W1)**:
  mobile (<md) loses free-text search (the removed input was the only
  mobile q entry; Airbnb mobile keeps one — registered for conscious
  sign-off). R48-b (agent-c8f6f0ac): cards visually polished under a
  content freeze (text/aria/handlers byte-identical) — badge moved to a
  photo-overlay pill (AA 15.25:1 light / 14.88:1 dark), image rounded-2xl +
  hover scale 1.03, `.card-lift` on both wrappers, uniform space-y rhythm,
  outline-ring focus token (was 2.89:1); VLM light+dark review PASS.
  R48-c (agent-5242a238): the auth-modal background jump root-caused and
  killed — react-remove-scroll's scrollbar compensation double-pays against
  R37's `scrollbar-gutter: stable` (measured: main width −15px squeeze,
  scrollY never moved; navigation ruled out); fix =
  `@supports (scrollbar-gutter: stable){ html body[data-scroll-locked]{
  margin-right: 0 !important } }` (empirically decisive synthetic-lock test
  by the reviewer) + an AuthModal a11y repair (opener-capture +
  onCloseAutoFocus restore — controlled dialogs without DialogTrigger were
  dropping keyboard users on body; focus now returns to the opener,
  preventScroll avoids the post-login navigation fight). Gates: verify
  EXIT=0 ×2 + suite 146/146 + lead browser E2E (guests=2 commit + API 200,
  card anatomy intact, modal open/close scrollY 196/196 width 1265/1265);
  reviewer agent-b4b01333 PASS WITH WARNINGS, 0 blockers, N2 (skeleton
  rhythm) fixed in-cycle by lead, W1/W2/W3 + N1/N3/N4/N5 registered.
  Post-commit reconcile + VERIFY addendum follow per the R28–R47 pattern.

## 2026-11-22 (R47)

- **Round 47 — P1 completion: booking success/row diet + search-surface
  consolidation + card anatomy refinement (the user-approved Vybe×REA
  improvement plan's remaining P1 FIX/IMPROVE items; Airbnb patterns,
  inspired never copied; 10 files, zero feature/route/API/schema/store
  changes)**: BookingModal (agent-533079ef) — the success step dieted beyond
  R46's five-block anatomy to the strict close-the-loop anatomy (hero +
  copyable code chip with the R45 focus target preserved · one facts line ·
  Total paid · ONE full-width "View my trips" CTA · two text links .ics +
  "Book another"; the Directions action, Message-host CTA + its garnish
  POST, the receipt disclosure, and the community cross-sell + its fetch
  removed — narrowing disclosed; the R30-5 host-notification firstMessage
  the removal orphaned was restored into TripsView's messageHost in-cycle
  per the reviewer's W1). TripsView (agent-f3336e52) — rows 10→4 data
  fields (thumbnail + title · date/time line · "N guests · SAR X total" ·
  one status chip) with one primary action per state + an aria-labeled
  kebab (cancel/change-party/Get-help code prefill/message-host/leave-review
  all preserved, reviewer-live-verified). Search consolidation
  (agent-795691d1 — the item R46 deferred as high-risk): seven surfaces
  inventoried, canonicalized to ONE SearchBar (hero + mobile top search,
  role="search") + ONE FilterBar (absorbed the DiscoverView sort Select
  verbatim) + ONE shared CategoryPill + ONE scroll contract; the Navbar
  MobileTopSearch duplicate and the map's local chip row deleted; every
  prior query param + the merge-commit contract browser-verified;
  DesktopSearch palette + map-local controls kept with reasons. Cards
  (agent-6ea2ff8f) — badge (Featured flag / createdAt<30d "New", popularity
  unused because the LIST select nulls it) · title · "Category · Duration" ·
  price per person · rating gated on reviewCount>0 (zero-review cards render
  no rating line); city moved to the aria-label; taglines removed. Gates:
  verify EXIT=0 (243 files) + suite 146/146 + lead agent-browser golden
  path to VYBE-J4GKX5 (strict success anatomy + 409 duplicate-guard
  rationale surfaced) + mobile 390px zero overflow; independent adversarial
  reviewer agent-236fd6a3 PASS WITH WARNINGS, 0 blockers, W1 fixed in-cycle,
  W2 (post-hoc guest receipt visibility) + W3 (kebab 36px desktop parity)
  registered as follow-ups. Session also completed decision 1b's REA CLI
  leg: built rea-agents in /tmp + a scoped `analyze-javascript-application`
  run on two Vybe source files (real run, tool-reported partial coverage,
  no Airbnb target, no artifacts in-repo).

## 2026-11-21 (R46)

- **Round 46 — booking journey polish + wishlist reachability (the approved
  Vybe×REA improvement plan's remaining P1 gaps; Airbnb-checkout patterns,
  inspired never copied; three files, zero feature/route/API/schema/store
  changes)**: BookingModal — numbered checkout step indicator ("Step 1 of 2 ·
  Date & guests" / "Step 2 of 2 · Payment", one muted 11px line, no chrome on
  processing/success; SR progress via sr-only aria-live + aria-describedby on
  DialogContent; R45 focus manager untouched), slot chips show start–end time
  ranges via the new pure helper `formatSlotRange(startAt, durationMins)`
  ("4:00 PM – 9:00 PM" — chip text + aria-label; scarcity suffixes kept), and
  the success screen dieted to five blocks (hero + code, one summary line,
  icon action row for .ics + directions with the exact original
  href/download/target/rel, Message host + View my trips CTAs, a collapsed
  native "Details" disclosure holding meeting point / charged / transaction /
  refund line + one "Find your crew →" line). **Disclosed narrowing (reviewer
  W1)**: the success step's stacked community cards (memberCount, tags,
  inline Join) collapse to the single "Find your crew" link — the fetch and
  top-scored navigation are preserved and join stays reachable in the
  community view it opens. Navbar — the desktop lg+ nav-pill row gains
  "Wishlist" (text-only per the row's R29 grammar; the exact sheet-row
  requireAuth reason + pendingAction replay; mobile sheet row already existed).
  LegalDialogs — the two root-mounted legal dialogs gain sr-only descriptions
  (the Radix "Missing Description" console warning class is gone from fresh
  loads). Session also executed the mission's REA MCP verification (decision
  1b): `rea mcp doctor` healthy (263 tools + 6 prompts, real `binary_session`
  tool call) + `rea analyze-web-bundle` exit 0 on Vybe's own live bundle
  (authorized target; Airbnb's proprietary bundles deliberately not analyzed);
  evidence in the R46 ledger. Gates: verify EXIT=0 ×2 (242 files) + suite
  146/146 post-last-edit (two intermediate invocations flaked via the
  documented sandbox OOM/teardown hazard — clean sequential re-run with the
  browser closed) + agent-browser E2E (booking golden path to VYB-ZMCMFM with
  the five-block anatomy; wishlist pill gate + post-login replay to
  #/wishlist; mobile 390px zero overflow; fresh-load console 0 errors / 0
  DialogContent warnings); reviewer agent-042d92ea PASS WITH WARNINGS, 0
  blockers (W1 fixed in-cycle, W2 discharged).

## 2026-11-20 (R45)

- **Round 45 — application-wide UX simplification (user mandate; Airbnb-pattern,
  visual only; zero feature/route/API/logic changes; the one new effect is a
  pure focus manager)**: four parallel read-only audit agents (booking/auth
  agent-e1c2aee5, traveler agent-9af55561, social agent-4c446e9c, dashboards/nav
  agent-680d52bb — 48 ranked findings) → ~35 fixes across 12 files (+313/−360).
  Checkout money moment: payment-step order recap (date · time · guests | SAR
  total + muted USD; browser-measured "Sat, Nov 21, 3:00 PM · 1 guest | SAR 315
  $84"), the mixed-currency footer duplicate deleted, inline PARTIAL-refund
  dump collapsed to headline + policy-dialog link, sold-out/low-stock slot
  chips gain visible "· Full"/"· N left" suffixes, slot-list scroll cap
  softened (44→64), sandbox clause dev-only (NODE_ENV gate), success receipt
  reordered Meeting point → Charged → Transaction (id demoted to one 11px
  line), step title "Date & guests", focus follows each checkout step.
  Trip cards: title-first scan order (one status pill; ended rows drop the
  CONFIRMED+Ended stack), booking code → card-footer hairline "Need help?
  Booking {code}", mobile action rail flex-wrap (zero 390px overflow) + 44px
  min-heights, card-on-file pill unwrapped, tabs px-3/13px, cancel + amend
  dialogs join the canonical USD grammar, Reviewed pill volt → ink. Account
  surfaces: R44 de-chipping carried through (wishlist/profile chips gone),
  rating deduplicated to the header block, 4 stat boxes → one divided
  container (public 2-in-3 grid fixed), bespoke signed-out gate → shared
  SignInPrompt, avatar swatch 52px hit areas. Chat: per-bubble timestamps
  inline (was an 18px block per message), healthy connection = dot only,
  panes 3xl → 2xl + skeleton mirror, aria-current on the active row.
  Communities: feed un-trapped from its 384px inner scroll window, posts
  flattened to hairline blocks (attach card stays the one box), ghost unliked
  hearts, grid Join → compact pill / Joined → quiet chip, "why crews" strip →
  guest-only line, Leave demoted + bogus aria-pressed removed, Load-more
  moved out of the member scroller. Dashboards/nav: admin ink banner → quiet
  PageHeader (duplicate HeaderChips deleted, 3 freshness signals merged),
  8 KPI tiles → 6 (fees + refunds folded into the GMV sub-line), report
  filter pills flame → ink, host StatCards standardized on the quiet
  number-first grammar, edits-re-enter-review caveat 3×→2×, mobile sheet's
  Explore section removed (tab bar owns the four destinations),
  MobileSearchJump discover-only (was yanking admins off the console), dead
  code excised (HeaderChip + five unused icons + two selectors). Gates:
  verify EXIT=0 ×2, suite 146/146 sequential ×3 (one disclosed
  concurrent-invocation flake by the implementer — no code-caused failure),
  agent-browser E2E golden paths incl. a new booking confirmation
  (VYB-73TX3P) + mobile 390px zero overflow + zero page errors; independent
  adversarial reviewer agent-83c600d3 PASS WITH WARNINGS, 0 blockers (W1
  WCAG label-in-name + W2 dev-sandbox asymmetry fixed in-cycle +
  browser-re-verified). Deferred to R46+: perf memo splits (C-9/D-10), payout
  mobile fallback (D-8), `.vybe-container` dedupe (D-11), Chip primitive
  (D-5). Evidence: the R45 ledger in `docs/PROGRESS.md`.

## 2026-11-20 (R44)

- **Round 44 — landing/detail UX simplification (user mandate; Airbnb-pattern,
  visual only; zero feature/logic changes)**: two read-only audit agents (design
  audit agent-936f3ace + code inventory agent-1ac0c857) → implementation of
  their ranked findings across 10 surfaces — hero compressed ~580→286px
  (search-first band: one-line H1, merged stats+host row, 2-card collage; first
  result-card row ~780→493px, fully above the fold at 1440×800); one canonical
  price grammar on every card surface (price pill moved off the photo into the
  content column — bold amount + muted "/ person"); card photo overlays capped
  at heart + one badge; MatchBadge + "Trending now" restyled volt → quiet ink
  chip (signals intact); FilterBar inactive pills quieted (font-medium 13px,
  hit targets unchanged); SectionHead decorative icons dropped + one H2 scale;
  detail fold tightened (toolbar py-2.5, gallery 420→340px, unboxed
  included/bring + meeting point + reviews over hairlines — host card and
  rating summary stay boxed); card-radius family unified to 2xl; header-search
  flame button → neutral icon. Skeletons mirror every resized surface. Gates:
  verify EXIT=0, suite 146/146 (one transient cold-boot fail, re-run clean ×2),
  browser-verified desktop+mobile; the full-Reserve-in-fold outcome partially
  met (~1046px, inline slot-pill picker is the product surface — popover-style
  date selector recorded as a ROADMAP candidate). Independent reviewer verdict
  and post-commit reconcile in the R44 ledger. Ledger: `docs/PROGRESS.md`.

## 2026-11-20 (R43)

- **Round 43 — documentation re-consolidation (docs only; user mandate)**: root
  returns to the ADR-004 four-doc entry set — `TASKS.md` merged into
  `docs/ROADMAP.md` (journey backlog register with Evidence/Proposed-fix
  columns, B-14, deferrals, R30 audit provenance); closed ledgers R34–R42
  archived byte-verbatim (9/9 byte-diff identical, sha256-verified);
  CHANGELOG R34–R42 compressed to summary spines with the full pre-compression
  file snapshotted byte-verbatim (`docs/archive/CHANGELOG-THROUGH-R42.md`);
  measured drift repaired (routes 41→43, tests 146, CI label, PROGRESS header
  + the missing R41 work-item row); PROGRESS 91,474 → ~31 KB. Independent
  adversarial reviewer (agent-550acd0e) cycle-1 REJECT (pre-written gate-evidence
  cells — the V-18 class) → all findings fixed in-cycle → cycle-2 verdict PASS
  WITH WARNINGS, 0 blockers. Gates: verify EXIT=0 ×3 (240 files), suite 146/146,
  mc GREEN (H-90). Ledger: `docs/PROGRESS.md`.

## 2026-11-20 (R42)

- **Round 42 — P4 polish pair (B-13 + B-19)**: B-13 help dialog with three-tier
  booking-code prefill (`src/components/vybe/HelpDialog.tsx` module-store singleton;
  Footer / Trips / legal-footer entries; honest fallbacks — never a fabricated code
  or invented SLA) + B-19 snapshot-based rendering for deep-links to self-paused
  listings (booking-holder carve-out on the detail GET + reviews mirror; read-only
  ExperienceView; the host's own paused listing keeps its widgets) + the measured
  exp-create limiter 15→30/min drift repair (17 suite hostA creations vs the 15/min
  cap). Reviewer agent-c604305e PASS WITH WARNINGS, 0 blockers (W1/W2/W3 fixed
  in-cycle); gates verify EXIT=0 + suite 146/146 (×4, incl. two unloaded-sandbox
  runs) + mc GREEN H-87; browser-verified desktop 1440 + mobile 390. Ledger:
  `docs/archive/rounds/R42.md`.

## 2026-11-20 (R41)

- **Round 41 — community RETURN loop (B-4)**: post create + member fanout in one
  transaction (unmuted ACTIVE members minus author, orderBy joinedAt asc, take
  200), unread-row-as-throttle dedupe (reading the bell re-arms), mute on
  `CommunityMembership.mutedAt` via `PATCH /api/communities/:id {muted}`, bell
  icon + `/communities/` deep-link branch + visibilitychange catch-up;
  CommunitiesView silent visibility refetch; pure module
  `src/lib/community-notifications.ts`. Reviewer agent-fb4341df PASS WITH
  WARNINGS, 0 blockers (W1/W2 fixed in-cycle); gates verify EXIT=0 + suite
  143→145 (three consecutive runs) + mc GREEN H-84; browser-verified live
  (fanout badge, deep-link, mute persistence + suppression, visibility
  refetch). Ledger: `docs/archive/rounds/R41.md`.

## 2026-11-20 (R40)

- **Round 40 — booking round follow-through (B-7)**: host check-in / no-show
  mark-completed window — new `POST /api/bookings/:id/complete` with the
  auto-complete job's exact transition semantics (host/admin; window opens at slot
  start, the cancel guard's complement; no separate no-show state by design; the
  manual route and the job race on the same conditional updateMany so
  notifications fire exactly once); HostDashboard mirror Check action. Reviewer
  agent-32984639 PASS WITH WARNINGS, 0 blockers (W3 fixed in-cycle); gates verify
  EXIT=0 + suite 143/143 ×3; REG-GATE H-72 incident disclosed + remediated
  (V-38..V-44, H-82/H-83); check-in→completion→guest-review loop proven live
  desktop+mobile. Ledger: `docs/archive/rounds/R40.md`.

## 2026-11-20 (R39)

- **Round 39 — booking round (B-8 + B-9 + QA2-3)**: checkout stale-availability
  re-validation at the details→payment transition (vanished slot → adopt-first-open
  + banner; too-few-seats → clamp + banner; fail-open to the authoritative server
  tx) + guest-count amendment (`POST /api/bookings/:id/amend` — target-state
  natural idempotency, integer-cents delta, accumulating refunds shared with the
  cancel route, seats-first conditional guard) + the QA2-3 reminder deep-link pin.
  Reviewer agent-b14565ff PASS WITH WARNINGS, 0 blockers (W1/W2/W5 fixed
  in-cycle); gates verify EXIT=0 + 143/143; amendment money ledger proven live
  increase→decrease→cancel. Ledger: `docs/archive/rounds/R39.md`.

## 2026-11-20 (R38)

- **Round 38 — visual consistency follow-through**: three further Messages
  layout-shift mechanisms eliminated (container-scoped autoscroll — was yanking the
  whole page 0→304px; min-h-16 chat header; absolute desktop nav badge) + Home
  loading-state CLS (ReviewsSkeleton twin reserving 516px, card skeleton rows,
  hero stats) + Footer dead-links repair (the `gated()` boolean bug — four links
  dead for signed-in users). Reviewer agent-eddc1f86 PASS WITH WARNINGS, 0
  blockers; gates verify EXIT=0 + 143/143 (one environmental OOM exit-1
  root-caused, re-run clean). Ledger: `docs/archive/rounds/R38.md`.

## 2026-11-20 (R37)

- **Round 37 — cross-page visual consistency**: the Messages desktop navigation
  layout shift root-caused to two mechanisms and fixed (the lazy chunk's loading
  skeleton was ~430px shorter than the loaded view — now mirrors its outer layout,
  frozen-skeleton probe docH 1204/792 constant; `scrollbar-gutter: stable` pins
  the page width) + Home audit fixes (today-rail chip-priority ladder, mobile
  composer clearance below the fixed tab bar). Presentation-layer only. Gates
  verify EXIT=0 + 143/143 (one environmental exit-1 disclosed). Ledger:
  `docs/archive/rounds/R37.md`.

## 2026-11-19 (R36)

- **Round 36 — full-product QA audit**: nine QA dimensions as four parallel
  read-only audit subagents (visual/content, functional/error, UX/a11y with
  computed contrast, perf/security) + a live Chromium browser matrix incl. the
  golden-path E2E → 54 findings, 0 Critical, 4 High → ~40 fixed (copy honesty,
  WCAG AA contrast, Communities category tokens, leave-community confirm,
  dead-thread inline errors, MissionControl lazy-chunk, immutable static caching,
  1.35MB dead imagery deleted). Reviewer agent-514e2c69 PASS WITH WARNINGS, 0
  blockers (cycle-1 fixes applied); gates verify EXIT=0 + 143/143. Deferred QA
  register in ROADMAP. Ledger: `docs/archive/rounds/R36.md`.

## 2026-11-19 (R35)

- **Round 35 — repository excellence**: four parallel read-only audit subagents
  (code / security / hygiene / QA) → minimal-diff remediation — messages poll
  stale-response guard, phantom emits removed, dead code purged (incl. a latent
  tokenVersion bypass), placeholder-secret fail-closed, take caps on moderation
  scans, Prisma-typed filter bags, +5 tests 138→143 closing the uploads-route
  coverage gap, upload/ untracked (5.2MB), 12 unused Radix deps removed; plus the
  post-close C-X1 gate-ordering defect fixed (gitignore-aware doc-path check).
  Reviewer agent-dbdfb261 PASS WITH WARNINGS → cycle-1 fixes applied; gates verify
  EXIT=0 + 143/143; browser QA desktop/tablet/mobile clean. Ledger:
  `docs/archive/rounds/R35.md`.

## 2026-11-19 (R34)

- **Round 34 — documentation streamline (docs only)**: seven closed ledgers R27–R33
  archived byte-verbatim (7/7 byte-diff identical); PROGRESS.md slimmed 79,946 →
  17,220 bytes; route-count drift 39→41 fixed across living docs; verify EXIT=0
  before + after. Ledger: `docs/archive/rounds/R34.md`.

## 2026-11-19 (R33)

- **Round 33 — B-3 pre-event reminders (P4 backlog head) + R32 post-review follow-ups**:
  guests no longer rely on memory alone. (1) The jobs tick gains a 5th failure-isolated
  pass: upcoming CONFIRMED bookings (slot within 24h, nearest-first, take-bounded) earn
  at most two notifications — a 24h heads-up and a 2h "starting soon" — via
  check-then-create dedupe on (userId, REMINDER, link, title); missed 24h windows never
  retro-fire; guests only (host awareness = NEW_BOOKING + dashboard). (2) The decision
  logic lives in a NEW pure module `src/lib/reminders.ts` (windows, link, dedupe
  predicate, copy) so the suite can pin it without the jobs' server-only guard;
  REMINDER joins the PATCH type whitelist + the bell's icon map (AlarmClock), and the
  reminder row routes into Trips' upcoming tab. (3) Session "review with agents"
  findings dispositioned: members endpoint now gates `user.status ACTIVE` on BOTH row +
  count queries (suspended members read as nonexistent, like every public user-directory
  surface); member-grid fetches carry a latest-request token guard (supersession-safe
  join/leave refetch vs load-more); the skeleton renders only for an empty grid (no
  flash on refetch). Reviewer agent-4315dd6b: PASS WITH WARNINGS (0 critical/high; F-1
  horizon constant dedup FIXED, F-8 size-independent test FIXED, F-2 denormalized
  memberCount divergence ACCEPTED+disclosed). Tests: 138/138 (api 118 · mc 12 · chat 8;
  first run red-uncaptured disclosed, two consecutive clean re-runs). Gates: verify
  EXIT=0; browser QA — reminders fired live in dev and deduped across ticks, bell rows
  verified + routed, suspended member vanished live (11→10→11 net-zero), mobile 375 +
  RTL, zero page errors. Audit housekeeping: B-2 backlog row struck; R32 VERIFY
  addendum (274/275 file-count drift + duplicate history id H-21) + append-only ERRATUM
  record H-59.

## 2026-11-19 (R32)

- **Round 32 — B-2 community member list (P5 HIGH backlog head)**: the CONNECT stage
  finally shows who's in the crew. (1) NEW public `GET /api/communities/[id]/members` —
  zod-validated pagination (page ≥1, limit 1..48 default 24; malformed → 422 per the
  app-wide A3-9 convention), rate-limited, 404 for unknown communities, rows ordered
  `joinedAt` asc so new joins never reshuffle earlier pages, exact total via count +
  `hasMore` flag, lean rows {id, name, avatarColor, joinedAt}. (2) Community detail
  gains a "Members {total}" section after the feed: avatar grid (3 cols mobile / 4
  desktop, max-h-96 scroll per the long-list rule), "Joined Mon YYYY" labels, Load
  more with dedup, skeleton loading, inline error retry; member cards open public
  profiles like the feed's author identities. (3) Join/leave refetches page 1 so the
  viewer's own card appears/disappears. Tests: members endpoint test (pagination slice
  = first rows of the stable full order, row shape, far-page empty, 404, 422 — 134
  total). Gates: verify EXIT=0; tests 134/134. Browser QA (demo account): member card
  → profile navigation, join-refetch (9→10 with own card) + leave-refetch (10→9),
  mobile 375 + RTL + guest visibility, zero page errors; QA was read-only plus one
  net-zero join/leave cycle (restored).

## 2026-11-19 (R31)

- **Round 31 — B-1 community↔experience bridge (P5 HIGH backlog head)**: the two halves of
  VYBE finally share a surface. (1) Schema: `CommunityPost.experienceId?` relation
  (onDelete SetNull — a post survives its listing being deleted). (2) Post create accepts
  an optional `experienceId` and re-validates the listing is APPROVED server-side (422
  otherwise) so unapproved rows can never leak into feeds; both community post GETs
  serialize a slim `serializeExperienceCard` (id/title/city/country/price/
  durationMins/image/rating/reviewCount — 9 fields).
  (3) Community composer gains "Attach an experience": debounced search of the same
  public APPROVED-only endpoint Discover uses, chip preview with remove, card renders in
  the feed; the feed card is a single open target into the standard experience view.
  (4) Booking success gains "Keep the vibe going": `/api/communities/suggest` scores
  communities against the booked experience (+2 city mention in name/slug/description,
  +1 per overlapping tag capped at 3; zero-score communities are never suggested), rows
  disclose the real reason ("your city · foodie"), Join works inline (guest join replays
  post-signin via requireAuth; row flips to Open). Tests: new API test covers attach
  happy path + PENDING/bogus 422 + suggest scoring/parsing/400/404 (133 total). Gates:
  verify EXIT=0; tests 133/133 single clean run. Browser QA (demo account, 1440px +
  375px + RTL): attach → post → card → experience view E2E; booking success block with
  scored rows; Join flip verified on a real non-member row (left first, re-joined);
  both QA bookings cancelled afterward (policy-consistent partial refunds 45%).
  Re-land note: the round commit `d6546ce` and the R30 commit `f1d74b9` were later lost
  to the third sandbox `.git` rollback (documented hazard; the R30 tree physically
  survives inside the mislabeled amend artifact `3b70550`); R31 was re-landed as one
  commit of the identical reviewed tree with both gates re-run green — full disclosure
  in the PROGRESS R31 VERIFY section.

## 2026-11-18 (R30)

- **Round 30 — journey-redesign program opened + both user-reported bugs fixed**: (1) BUG
  FIX: the communities report dialog that opened itself and could never close —
  `ReportPostDialog`'s `open={!!post}` resolved `post` to the imported api helper (always
  truthy), not the `reported` prop; now `open={!!reported}` (browser-verified: community
  detail loads clean, post/like/report reachable). (2) "Published is not working" verdict:
  every publish pipeline reproduced E2E (host submit → admin approve → live; pause/resume;
  review publish; community post; full new-host journey) — no code defect; the stuck dialog
  had blocked communities and the dev DB was auto-reseeded at boot (preflight `users: 0`).
  (3) Journey program: three read-only P0 audits via parallel subagents (customer / host /
  community+edge+cross-journey) → `TASKS.md` living register (14 done this round, B-1..B-20
  backlog with file:line evidence). (4) P1 booking/trust fixes: duplicate-booking guard
  (same guest + same slot + live CONFIRMED → 409 naming the booking code; spec-mandated
  contract change, tests updated + new guard test), host self-pause blocked while future
  confirmed bookings exist (422 with guidance; admin path unchanged), host cancel-booking
  UI wired to the existing full-refund PATCH (confirm dialog + refund disclosure), booked
  dates get a "N booked" badge + "cancel date (refunds guests)" path (availability GET
  returns host-scoped booking counts; PATCH action:cancel), edit-dialog copy made honest
  (edits re-enter review and pause selling). (5) P3 checkout/confirmation fixes: RFC-5545
  .ics "Add to calendar" + Google Maps "Get directions" on the success step (derived from
  the confirmed booking only), "Message host" now sends a default firstMessage with the
  booking code (the host finally gets a notification), review eligibility extended to
  slot-ended CONFIRMED bookings (client + server mirror the auto-complete boundary),
  anonymous heart-taps replay the save after sign-in (`requireAuth` action callback),
  `finishWelcome` no longer clobbers a replayed pending navigation
  (`consumePendingAction` → boolean), host COMPLETION notification deep-links to /host,
  occupancy computed from a real 30-day bounded query. Verified: verify EXIT=0, tests
  132/132 deterministic, browser QA across all the above flows including full checkout E2E,
  host cancel E2E (DB: CANCELLED + REFUNDED 13216/13216), date cancel E2E (REFUNDED
  21280/21280), pause guard, and the welcome+pending-action landing on My trips. Throwaway
  QA accounts + test listing deleted; disclosed additive dev data kept (one demo booking,
  one review, two full-refunded cancellations, one community post, one conversation).

## 2026-11-17 (R29)

- **Round 29 — UX/UI audit + redesign of the four public surfaces (user brief; Airbnb/Linear
  reference points; audit first, then implement)**: (1) Landing simplified from 15 stacked bands to 8 rendered sections (footer unchanged) —
  `WhyVybeBento.tsx`, `HowItWorks.tsx` (+ CommunitiesTrio), `FinalCta.tsx` DELETED, `FeesBand`
  removed (fee facts live once, in FAQ + footer) and the "Picked for your mood" rail removed
  (duplicated the FilterBar category chips; personalization still shows via grid match badges);
  every kept section keeps its honest hide-on-empty/error behavior. (2) Hero rebuilt: the
  gradient-clipped headline (an AI-slop tell near the light-mode AA floor) → solid ink + one
  solid `--flame-deep` line; eyebrow chip, rotated volt sticker, accent tint band and the
  per-element stagger removed (one quiet fade); "Become a host" demoted to a quiet link; the
  StatStrip band folded into one muted inline counts row; collage frame border-4 → border.
  (3) Cards: the full-image background-tinted scrim (the light-mode "washed-out white
  overlay" the brief flagged) removed from grid + featured cards; all image chips solid
  surfaces (no /95 alpha, no backdrop-blur); Featured pill volt → quiet ink; at most ONE left
  chip per card; MatchBadge moved off the photo into the content rows; the featured card's
  image absorbs grid-row height (flex-1) so the dead gap above the host row is gone; host-row
  treatment unified across card types; "(1 reviews)" grammar fixed; CategoryCard scrim cut to
  the bottom third. (4) Auth/Join: the full-height flame header became a compact card header
  (fixes the bg-white/20 close-button contrast); register slimmed from 8 fields + 17 pills +
  2 checkboxes to credentials-only (name/email/password/terms); city + interests moved into
  the one-time welcome step (now the personalization step — Save via `PATCH /api/profile` with
  a loading state and an honest skip); the register-time host toggle retired in favor of the
  existing Become-a-host flow. (5) Desktop nav → text-only pills; mobile sheet/tab-bar icons
  unchanged. (6) Per-section scroll-reveal motion retired (Reveal primitive deleted;
  SectionHead/HostFees/SocialProof render statically). Verified: verify EXIT=0 (276 tracked
  files), tests 131/131, browser QA light+dark × 1280/390 — zero page errors, programmatic
  section inventory (all 5 removals absent, all keeps present), no horizontal overflow,
  full register → welcome → interests+city save E2E (`PATCH /api/profile` 200, sign-out
  clean), screenshots `qa-artifacts/r29/01-11`.

## 2026-11-17 (R28)

- **Round 28 — review follow-through (user-approved execution items)**: the end-to-end
  review's approved subset executed. (1) B6 qa-artifacts eslint-ignore — `eslint.config.mjs`
  gains `qa-artifacts/**`; lint fully clean, 0 warnings. (2) B2 dev-DB reseed — approved
  destructive refresh; DB rebuilt via `db:push` + `scripts/seed.ts` (8 communities, 20 posts,
  20 reviews, 32 bookings); the hidden hero stat and Communities data now render; the
  throwaway R26 browser-test account was wiped with it (disclosed additive test data);
  browser sanity + API probes clean, zero page errors. (3) VYBE-5 in-repo part —
  `.github/workflows/ci.yml` (bun install frozen → verify → full isolated test suite →
  fresh-clone production build; live the moment a remote is pushed — no remote exists, so
  the file is dormant until then; build step closes B5's substance on CI runners where the
  in-session-build prohibition does not apply). (4) The VYBE execution register (VYBE-1…9
  with acceptance criteria + dependencies) adopted into `docs/ROADMAP.md` as the verbatim
  migration source for GitHub Issues/Projects when a remote lands; M-4 seed nit probed
  (NOT reproduced — 6× stable id, detail 200) and the probe recorded in its row. MC:
  follow-through in the immediate post-commit commit (the R26/R27 pattern) — blockers
  B-2/B-6 resolved via the single-writer CLI, gate evidence recorded at the round HEAD,
  reconcile; no gate-evidence claim precedes its run. Independent adversarial review
  (agent-62e81ac4): PASS WITH WARNINGS — 0 critical, 1 HIGH honesty finding (MC claims
  written ahead of reality) fixed pre-commit by rewording + executing the follow-through
  as its own commit; 1 LOW + 3 NITs noted and dispositioned in the ledger. Gates: verify
  EXIT=0, tests 131/131, zero page errors on the reseeded landing.

## 2026-11-17 (R27)

- **Round 27 — knowledge-base consolidation (docs only; user mandate: essential core docs,
  no same-purpose duplicates; ADR-004)**: `docs/` went from 13 living docs to the essential
  8 (PROJECT, ARCHITECTURE, CONSTITUTION, CONVENTIONS, ROADMAP, PROGRESS, DECISIONS,
  EVIDENCE). Round artifacts archived verbatim via git mv + archive headers (UX-RESEARCH /
  DESIGN-DECISIONS / IMPLEMENTATION-PLAN → `docs/archive/rounds/R20.md`; the closed
  backlog register → `docs/archive/BACKLOG-THROUGH-R26.md` with its live content absorbed:
  actionable open items + Blocked + deferred into `docs/ROADMAP.md`, the OOM re-run
  protocol + durable-evidence practice into `docs/EVIDENCE.md`, the DS-5 mobile-stacking
  contract into `docs/CONVENTIONS.md`). `docs/traceability.md` + `docs/baselines.md`
  merged into one `docs/EVIDENCE.md` with refreshed measured numbers + reproduction
  commands. The closed R19/R20/R22 full ledgers extracted byte-verbatim from PROGRESS.md
  into `docs/archive/rounds/R19.md`, `R20.md`, `R22.md`; the R26 W3 follow-through records
  appended as a dated addendum to `R26.md`; PROGRESS slimmed to the live
  ledger + condensed closed-round index. Every living reference re-pointed (AGENTS routing
  + directory map, constitution §1/C-W3/C-F2/C-O1/O2/C-ACC3/§4, README, DECISIONS, PROJECT,
  `src/lib/mission-control/state.ts` fallback next-action text, five marketing-component
  comments); `scripts/check-conventions.ts` ROUTING_SOURCES re-pointed (baselines →
  evidence; backlog dropped — content now lives in already-scanned ROADMAP/evidence, so
  gate coverage is preserved or increased; gate-affecting edit executed under the user's
  explicit mandate, disclosed in ADR-004 + the R27 ledger). The evidence refresh also
  caught and fixed the route-count drift (four living docs claimed 34; measured
  `find src/app/api -name route.ts | wc -l` = 39) and the stale "16 models" claim (17).
  Zero application behavior/schema/dependency/UI changes. Verified: `bun run verify`
  EXIT=0, full `bun run test` re-run recorded in the R27 ledger, browser sanity on `/`.
  Independent fresh-eyes review recorded in the R27 ledger. Disclosed:
  `project-state/state.json` keeps one stale prose reference ("Ready backlog items in
  docs/backlog.md" — single-writer state, no CLI verb for prose edits); ADR-001/002 and
  archived ledgers keep their historical backlog mentions by design.

## 2026-11-17 (R26)

- **Round 26 — Wave 1 completion: forgot-password + a11y leftovers** (ledger:
  `docs/archive/rounds/R26.md`): the last open Wave-1 item — a full
  password-reset journey. New `PasswordResetToken` model (raw 256-bit token stored only
  as SHA-256, single-use via an atomic in-transaction claim, 30-minute expiry, one live
  token per account — superseded on re-request; additive schema push, no data touched);
  `POST /api/auth/forgot-password` (anti-enumeration: byte-identical responses, identical
  crypto work on both branches, dual rate limits — per-email 5/15min + per-IP 30/15min —
  opportunistic expired-token GC, atomic one-live-token issuance; the dev-only
  `devResetToken` is an EXPLICIT opt-in via `VYBE_DEV_RESET_TOKENS=1` (this sandbox's .env +
  the test orchestrator only; a bare NODE_ENV gate would leak working tokens on any
  staging origin), appears only when a token was actually persisted, and never in
  production) and
  `POST /api/auth/reset-password` (friendly invalid/used/expired early-outs, atomic
  single-use claim so a concurrent replay cannot double-spend, password rotation +
  tokenVersion session revocation in the same transaction, honest "just used or expired"
  claim-failure copy). AuthModal gains the
  forgot step (44px "Forgot password?" entry, generic confirmation, honest dev
  shortcut panel), the reset step with a "Request a new reset link" error escape, focus management on every step transition (focus moves into
  the first field of the chosen step), and `/?reset=` deep links open the reset
  step directly (param stripped — no replay via refresh). W2-10 leftovers: every host-dashboard wizard/editor input + the city
  SelectTrigger now at 44px (`min-h-11`, browser-measured), and the last
  physical-direction CSS swept to logical properties (`text-start`, `me-/ms-`,
  `pe-/ps/border-s`, `end-`) across ExperienceView/CommunitiesView/HeroSection/
  WhyVybeBento/HostDashboard/AdminDashboard/AuthModal. Tests: new "Password reset
  journey" suite (full rotation + success envelope, superseding, replay, forged,
  enumeration-safety, suspended-account refusal) — **131/131 pass** (was 128), single
  clean run. Independent adversarial review (agent-a33ea580): **PASS WITH WARNINGS,
  0 critical / 0 high**; correction cycle 1 resolved both mediums (the bare NODE_ENV
  gate → explicit opt-in; a pre-written review placeholder → the real verdict) and all
  actionable lows (per-IP forgot bucket, expired-token GC, atomic one-live-token
  issuance, honest 409 copy, focus management, logical-property stragglers, two new
  tests) before commit. Verified: tsc/eslint/conventions EXIT=0,
  dev-server curl probes, agent-browser E2E desktop+mobile (ghost vs real email, deep
  link, in-browser replay + forged rejection + escape, golden path incl. capacity
  disable at 8 guests, 44px measurements, post-correction focus checks; screenshots
  `qa-artifacts/r26-*`). One
  self-caught pre-commit bug fixed: devResetToken initially leaked for ghost emails
  (dev-mode existence oracle) — now gated on actual persistence. Disclosed: one
  throwaway browser-test account in the dev DB; token expiry implemented but not
  test-exercised (needs clock injection); dev-server restart for the new Prisma
  client (documented HMR transient, cleared on reload); R23–R25 CHANGELOG backfill.

## 2026-11-17 (R25) — backfilled by R26

- **Round 25 — product-audit Wave 1+2**: histogram denominator fixed to the exact
  breakdown total; `GET /api/mission-control` ADMIN-gated (401/403 + regression
  test) with the `?ops=1` pill still working for signed-in admins; checkout capacity
  consistency (undersized slot pills disabled with spoken reason, party-clamp
  notice, stepper bounds); the approved filter simplification (City facet removed,
  Rating+Duration folded into a More-filters chip with count badge, explicit
  Any-price presets, active-filter summary chips + Clear-all across every search
  surface, dead `minPrice` removed from the store); first-party host image upload
  (`POST /api/uploads` host-gated + magic-byte sniffing + UUID storage, immutable
  GET, multipart ceiling, wizard Upload-from-device); Wave-2 set: cancellation
  tiers on the listing sidebar, checkout no-dates escape, live SAR preview on both
  host price fields, light-mode AA fixes (cat-*-strong, biz-strong, amber-600 star,
  success-strong, text-primary → flame-deep residue, mobile search focus ring,
  sonner tokens). Verified: tsc/eslint 0, tests 128/128 (new 401 test), agent-browser
  E2E across the set.

## 2026-11-16 (R24) — backfilled by R26

- **Round 24 — filter UX simplification** (ledger:
  `docs/archive/rounds/R24.md`): hidden toggle panel + duplicated category
  tiles replaced by one always-visible chip row (Airbnb/GetYourGuide pattern) — facet
  chips with committed-value labels, in-chip clear, leading Clear-all, RTL-safe
  edge fades, popover on md+ / bottom sheet on mobile with instant apply;
  LocationSelector + DatePickerField refactored to shared CityChoices/DateChoices so
  hero and results provably render one behavior; elevation md→lg per independent
  review. Verified: tsc/eslint/conventions 0, tests 127/127, agent-browser
  390/768/1280 light+dark interaction cycles, VLM independent visual review PASS.

## 2026-11-16 (R23) — backfilled by R26

- **Round 23 — search unification + SAR display + browser-realtime fix**: three
  expert audits drove five implementation waves (search-commit contract across all
  three search surfaces, page-by-page view fixes, SAR display model, browser-socket
  realtime repair), each browser-verified plus independent review.


## 2026-11-16 (R22)

- **Round 22 — weakest-areas design wave (closes R20 audit items 5 + 8)**:
  the sections that never received the R21 marketing-module treatment were
  upgraded by parallel designer agents (disjoint file ownership; lead
  single-writer on DiscoverView). New `marketing/SocialProof.tsx` (reviews
  rebuilt as featured-quote hierarchy with the newest real booking + compact
  supporting cards; FAQ rebuilt as a two-column intro + card accordion; FAQ
  copy moved character-identical with the fee numbers still derived from the
  pricing constants), new `marketing/FinalCta.tsx` (ink band keeps its
  honesty-locked copy and gains the two-stroke V echo, a flame ember glow and
  a volt pin-trail; dark mode flips the band light with token-driven decor),
  new `marketing/RailSection.tsx` (rail system extracted from DiscoverView:
  2px scroll-progress bar that hides on fully-fitted rails, directional edge
  fades, RowSection rebuilt on SectionHead with the honest Browse-all visible
  on all viewports as a shared 44px BrowseAllAction), StatStrip restyled into
  a bordered strip with dividers. DiscoverView headers (category, mood,
  weekend, map) unified onto SectionHead and the local rail/FAQ/reviews/CTA
  code deleted. Independent design review: PASS WITH WARNINGS, 0 blockers
  (agent-fb5c4825); all 4 nits fixed and re-verified in-browser. Zero
  API/schema/dependency changes. Verified: `bunx tsc --noEmit` EXIT=0,
  ESLint EXIT=0, `audit:conventions` EXIT=0 (258 files), `bun run test`
  EXIT=0 127/127 (1384+52+77 = 1513 assertions, single clean run after the
  documented dev-server recycle for the OOM hazard — one red ConnectionRefused
  cascade run disclosed, zero assertion failures in it), agent-browser matrix
  1280/768/390 light+dark: reviews, FAQ (accordion opens, aria-expanded),
  final CTA both themes, StatStrip wrap, rail progress bar (fill moves,
  back-arrow appears, fitted rail hides the bar), Browse-all 96x44px, search
  golden path lands on #explore, heart -> auth modal with reason, footer
  pushes naturally; 0 page errors on a clean load.

Summary only — evidence and detail live in the round ledgers (`docs/PROGRESS.md`,
`docs/archive/rounds/`) and the round audits (`docs/archive/AUDITS.md`).

## 2026-11-16 (R21)

- **Round 21 — public-facing experience transformation**: the discover landing
  (the entire public-facing site) rebuilt into a deliberate marketing narrative
  without touching routes, the store, APIs, or the app functionality. New
  `src/components/vybe/marketing/` module: `primitives.tsx` (Reveal scroll
  reveals under the root MotionConfig reduced-motion contract, SectionHead with
  an action slot rendered on all viewports), `HeroSection.tsx` (recomposed split
  hero; social proof moved OUT of the hero into a StatStrip with exact meta
  counts — the "6+" host overstatement fixed), `WhyVybeBento.tsx` (5-cell
  asymmetric bento incl. a put-to-use previously-unreferenced `city-*.jpg` asset
  and an abstract map-pin cell), `HowItWorks.tsx` (3-step card flow + the new
  CommunitiesTrio loop), `HostFees.tsx` (host split with a fee diagram built
  from `HOST_SHARE_RATE`/`SERVICE_FEE_RATE` constants + a "Simple, honest
  pricing" strip). DiscoverView composes the new order (hero → stats →
  categories → grid → mood/today/weekend rails → bento → map `#city-map` → how
  → crews → reviews → FAQ → host `#host` → pricing → final CTA); rails "Browse
  all" now renders on mobile too; final-CTA label standardized to "Explore
  experiences" and its em-dash copy fixed. Guest dead-end repair: footer
  "Become a host" routes signed-out users to the public host pitch instead of
  the signed-in-only `#/profile/become-host`. Research/design documents added
  at the repo root (`docs/UX-RESEARCH.md`, `docs/DESIGN-DECISIONS.md`,
  `docs/IMPLEMENTATION-PLAN.md`): evidence-based facts vs labeled assumptions, the
  honesty guardrails (no fabricated social proof, no real-payment claims), and
  the shipped section map. Zero API/schema/dependency changes. Verified:
  `bunx tsc --noEmit` EXIT=0, ESLint EXIT=0 on all touched files,
  `audit:conventions` EXIT=0 (250 files), `bun run test` EXIT=0 (127/127),
  agent-browser QA at 390/768/1280 in light+dark: hero, bento, fee diagram,
  pricing strip, FAQ accordion, map lazy-load, auth gates with reason strings,
  footer host jump, final-CTA scroll, signed-in personalization (match badge
  rail, bell badge, avatar tab) all verified; 0 page errors.

## 2026-11-15 (R20)

- **Round 20 — homepage UX self-review round 2**: the READY row "R15 UX self-review
  follow-ups (9 accepted items)" pointed at a list recorded only in the R15 delivery
  chat summary — never versioned, lost with that session. R20 replaced it with a fresh
  versioned audit (`docs/archive/rounds/R20.md`: top-10 weaknesses,
  file:line evidence, agent-browser at 1280+390 light+dark). Eight items implemented:
  (1) global mobile search no longer stacks above the hero search on discover (first
  card 1095→1056); (2) 44px mobile touch targets across the search/filter funnel + sheet
  rows (paired `lg:min-h` overrides keep the desktop joined bar at 32px); (3) light-mode
  hero gradient start stop → `--flame-deep` (5.69:1, clears 3:1 large-text AA) with a
  `.dark` override keeping `#ff5a30`; (4) dark-mode OSM tiles dimmed via a restrained
  `.dark` filter + leaflet container on `--muted` (no invert); (6) Mission Control pill
  view-aware — lifts above the experience booking bar at mobile (7px measured gap) and
  clears the footer status line (`sm:bottom-16`), R18's 24px tab-bar contract preserved
  everywhere else; (7) global mobile search submit lands on `#explore` (rAF hunt ≤20
  frames); (9) mood-rail zero-result `EmptyState` with Browse-all recovery; (10) footer
  trust-promise rows removed ("Secure payments" claimed an unimplemented feature) +
  duplicated booking-count line removed. Deferred: #5 heading-scale system + #8 rail
  wayfinding (one paired design round). Zero API/schema/dependency changes. **Incident
  disclosure**: mid-round a sandbox filesystem rollback reset the repo to `f530dc0`,
  destroying the original R19 commits and this round's first build (environmental; R19
  was re-delivered verbatim from the session transcript, `258f0d5` + `6d5e286`; the R20
  diff was re-applied byte-identically and committed early to shrink the uncommitted
  window). Verified: verify EXIT=0 (250 tracked files), tests EXIT=0 127/127 (1515,
  single clean run ×2), browser matrix light+dark × 1280/390 per acceptance criterion,
  0 new console errors. Independent review: **PASS, 0 blockers** (agent-9327d1ba,
  committed-round review; re-ran gates + browser itself); N1 pre-existing list/detail
  seed inconsistency noted in backlog, N2 cosmetic accepted.

## 2026-11-15 (R19)

- **Round 19 — baseline re-verification and evidence-integrity repair**: the C-X1 gate
  went red at HEAD `f530dc0` — the living backlog cited a pre-fix R17 verify log under
  `docs/archive/rounds/` that the `*.log` gitignore rule had kept out of version control
  (`git log --all` empty; unrecoverable). **Erratum**: the R17 entries in this CHANGELOG
  and the R17 ledger describe an "archived" log that never entered git; those historical
  records are preserved verbatim (corrected forward, never rewritten). Living docs
  corrected (`docs/backlog.md` R17 entry + R19 note adopting durable-evidence practice:
  cite versioned paths only, or embed measured numbers + reproduction command); R18
  ledger archived verbatim to `docs/archive/rounds/R18.md`; work-items table
  reconciled (R18 DONE with its commits); plan `docs/archive/rounds/R19.md`. Zero application-code changes. Verified: verify EXIT=0 (249 tracked
  files), tests EXIT=0 127/127 (1515 assertions, single clean run), Mission Control
  evidence refreshed at the round HEAD via `scripts/mc.ts`; skills re-attempt third
  network-blocked timeout (R18 limitation stands). Independent review: PASS WITH
  WARNINGS, 0 blockers (agent-385c80e2); see `docs/PROGRESS.md` R19 ledger.
  **Re-delivery disclosure**: the original R19 commits were destroyed by a sandbox
  filesystem rollback (commit objects absent from the store and reflog; environmental
  incident); this entry and the round's docs were re-applied verbatim from the session
  transcript and re-verified against the gates before re-commit.

## 2026-11-15 (R18)

- **Round 18 — Mission Control (ADR-003)**: product delivery and production-readiness
  system. NEW `project-state/state.json` (git-persisted, zod fail-closed strictObject,
  atomic writes; evidence-backed seed from the R17 baseline — 11 areas, 26 milestones,
  5 verification records, 6 blockers, 10 release gates, history), NEW `scripts/mc.ts`
  (single sanctioned writer: show / verify / set-status / add-blocker / resolve-blocker /
  set-gate / set-approval / reconcile; `--file` override; transition guards — VERIFIED
  requires a FRESH PASS record), NEW `GET /api/mission-control` (read-only ok() envelope,
  force-dynamic), NEW `src/lib/mission-control/` (schema.ts + state.ts: four computed
  dimensions with UNKNOWN/NOT_APPLICABLE excluded, commit+14-day freshness, blocker
  ranking, next-best action, mandatory-gate readiness + human approval boundary), NEW
  `src/components/mission-control/` (floating widget + side panel: dimension bars, 11-area
  roadmap with expandable milestones, ranked blockers, gates, activity; theme tokens,
  lucide icons, 44px targets, light+dark), `src/app/page.tsx` mounts it beside VybeApp.
  `tests/run.ts` registers `tests/mission-control.test.ts` (11 tests/52 assertions:
  schema rejections, freshness boundary, dimension math, readiness gate combos, blocker
  ranking, REG- precedence, gate-tag re-open scope, IO round-trip, fail-closed read, :3100
  E2E). Reconcile re-runs gates and auto-reopens verify-gated milestones on regression
  (explicit `gate` tags on records; REG-* CRITICAL production-blocking). Verified: verify
  EXIT=0, tests EXIT=0 127/127 (1515 assertions, additions-only 116→127), CLI probes
  (show/verify/reconcile/refusal/REG fail-path, seed pristine via --file temp copies),
  GET 200 warm 9–25 ms, browser QA light+dark × desktop+mobile (8 screenshots), reconcile
  red-path probe (7 verify-gated milestones reopened incl. MC-201, test-gated untouched). Honest limitations: skills
  research (`npx skills` vercel-labs) network-blocked in sandbox (two timeout proofs);
  mandatory gates G-INFRA/G-DEPLOY/G-MON/G-BACKUP/G-PERF honestly UNVERIFIED — readiness
  NOT READY pending the documented exceptions. Independent review: PASS WITH WARNINGS,
  0 blockers (agent-c067f4bb, re-ran gates + probes itself); W1 (reopen count 6→7, incl.
  MC-201) + W2 (stale test count) fixed in correction cycle 1 of max 3; N1 (plan seed
  synced with gate field), N3 (MC-503 task rows set DONE via the validated state lib —
  `mc task` subcommand recorded as backlog candidate), N5 (primitive-shape rejection
  assertions added) addressed; N2 (single fallback in nextAction, unit-pinned) disclosed
  in the ledger; N6 cosmetic-accepted.

## 2026-11-15 (R17)

- **Round 17 — Operating-system reconciliation (ADR-002)**: the R16 constitution reconciled
  with the revised operating-system mandate — constitution v1.1 (five consolidated pillars
  over the eight philosophies, every C-* rule ID stable; 10-phase workflow with a new
  BASELINE phase; work-item pipeline BACKLOG→READY→IN_PROGRESS→IN_REVIEW→VERIFIED→DONE +
  BLOCKED; C-G3 review ladder PASS / PASS WITH WARNINGS / REJECT with a max-3-cycle cap and
  escalation; BUILDER/INDEPENDENT-REVIEWER separation written into the rule). Knowledge base
  per spec: NEW `docs/PROJECT.md`, NEW `docs/ARCHITECTURE.md` (architecture/security/
  deployment/trade-offs moved verbatim-in-substance from README, which is slimmed to
  run/setup), NEW `docs/DECISIONS.md` (decision index), NEW `docs/PROGRESS.md` (renamed from
  docs/tasks.md: project-status header + work-item pipeline + active round ledger),
  `docs/ROADMAP.md` case-normalized; R16 ledger archived to `docs/archive/rounds/`; stale
  root duplicates (AUDIT-REPORT/BACKLOG/ROADMAP/TASKS.md) preserved verbatim under
  `docs/archive/legacy-root/`; traceability matrix regrouped by pillar. Convention gate
  scope extended to the whole knowledge base (ROUTING_SOURCES += PROJECT, ARCHITECTURE,
  DECISIONS, ROADMAP, PROGRESS, baselines — rule logic byte-identical). **Repo repair
  (evidence-backed)**: 28 untracked scaffold remnants removed — src/middleware.ts
  crash-looped the dev server (Next 16 fatal "Both middleware file … and proxy file … are
  detected", dev.log ×6), public/robots.txt 500ed /robots.txt (conflicting public file), and
  26 more 0-importer remnants (ui components + tailwind.config.ts importing deps removed in
  R12) made the pre-fix `verify` EXIT=2 (40 tsc errors; log archived at
  `docs/archive/rounds/r17-verify-baseline.log`). Verified: post-repair + post-fix verify
  EXIT=0 (235 tracked files, 14.06s), tests EXIT=0 116/116 (1463 assertions, builder AND
  independent reviewer, single clean runs), `/` 200, `/robots.txt` 200 (R13 route restored),
  CSP ×1; gate caught 3 real dead-path violations in the round's own docs pre-commit
  (C-X1 working). Independent review: **PASS WITH WARNINGS, 0 blockers** (agent-c0157889;
  re-ran both gates itself), 1 warning + 3 nits all fixed in VERIFY, 1 correction cycle of
  max 3.

## 2026-11-15 (R16)

- **Round 16 — Engineering constitution (AI engineering operating system)**: the repo's
  operating rules consolidated into NEW docs/CONSTITUTION.md — precedence order, the
  mandatory 9-phase workflow (DISCOVER → UNDERSTAND → PLAN → IMPLEMENT → TEST → REVIEW →
  VERIFY → DOCUMENT → DELIVER), the eight engineering philosophies operationalized as
  numbered C-* rules (Articles L/X/W/G/O/B/F/S, each with Required/Prohibited/Enforcement/
  Verification), cross-cutting controls (SEC/INT/ARC/DAT/PRF/REL/ACC/COL/EVAL), Definition
  of Done per task class, and a justified-exceptions register (incl. the R14→R15 elevation
  reconciliation codified as C-L6). NEW docs/traceability.md maps every philosophy and
  control to rules → files → enforcement → verification → status, with an
  enforced-vs-documented honesty note. NEW docs/baselines.md — measured, DORA-adapted
  delivery metrics (48 commits, 14/48 ≈ 29% fix-class rate, gate timings) where every
  number carries its reproduction command. NEW scripts/check-conventions.ts (zero
  dependencies, 218 tracked files): elevation policy, relative runtime origins, secret
  patterns, emoji-free runtime surfaces (C-X5), doc-path integrity — wired into `bun run
  verify` (tsc + eslint + gate) with a standalone `audit:conventions` script, fail-closed
  outside a git repo, and a structural anti-hang guard. AGENTS.md routes the constitution
  first; NEW CLAUDE.md discovery pointer; NEW ADR-001 records the decision; R15 ledger
  archived to docs/archive/rounds/R15.md; route-count drift fixed (32→34 across six
  docs). The gate's first run caught a real pre-existing violation: HostDashboard's
  category-picker active ring (boxShadow spread → equivalent outline). Verified: `verify`
  EXIT=0 ×3 (12–21s); `test` EXIT=0 116/116 (1463 assertions) single clean run; browser QA
  (homepage render, host sign-in, create-dialog ring live); violation path probe-proven
  exit-1-fast in both directions. Independent review: round 1 CHANGES-REQUIRED — 1 blocker
  (gate hung on the violation path for non-global regexes; the clean path passing was not
  evidence of enforcement) — fixed and re-proven by the reviewer (exit 1 in 0.027s); round 2
  **APPROVED-WITH-NITS, 0 blockers** (agent-c4df2767). 16 files touched.

## 2026-11-15 (R15)

- **Round 15 — World-Class Product & UX/UI Transformation (homepage)**: the Discover
  view rebuilt as a premium editorial marketplace ("Your city. Your kind of fun.") —
  hero with the What/Where/When search cluster (NEW SearchBar / LocationSelector /
  DatePickerField, wired to the /api/experiences filters), mood-chip picks
  ("Picked for your mood", honest category mappings), "What's happening today?"
  (local-day slot window) and "This weekend" (Fri–Sun window, featured editorial
  variant) rails on embla carousels with prev/next controls, image-led category
  tiles, unified card design system (NEW cards.tsx: standard/featured/compact
  variants), NEW map/CityMapSection.tsx — real interactive Leaflet + OpenStreetMap
  raster tiles (open-source, keyless, CSP-compatible) with real listing markers,
  marker→preview, Map↔List toggle, category/city/distance filters and
  list-card→experience deep-links — and NEW GET /api/reviews/recent feeding the
  "Loved out there" social-proof section (PII-whitelisted: author name +
  avatarColor only, APPROVED-listings mask, rate-limited, param clamping). Seed
  gains deterministic homepage slot guarantees (today + weekend) with a
  per-experience registry + 7-minute collision bump closing the Availability
  [experienceId,startAt] P2002 surface on Fri/Sun runs. Hero stat row hides
  zero-value stats (honest; no fabricated substitutes). Dependencies (license-
  verified on the npm registry): embla-carousel-react (MIT), leaflet (BSD-2-Clause),
  react-leaflet (MIT), @types/leaflet (MIT). Docs restructured in the same round:
  root keeps README/AGENTS/CHANGELOG only; roadmap/backlog/tasks under docs/,
  R13/R14 ledgers + R5 audit archived, NEW docs/archive/rounds/round-15-homepage.md as the
  plan source of truth. Round diff: 51 files, +2508/−553 (incl. docs moves).
  Verified: `bun run verify` exit 0; tests 116/116 (108 API + 8 chat, 1463
  assertions) exit 0; browser QA desktop 1280 + mobile 390, light+dark — IA A–J
  functional end-to-end (search→results, mood chips, rails, map markers/preview/
  list toggle→experience deep-link, favorites incl. guest auth-gate→sign-in→
  server 200), 0 page errors; independent review APPROVED-WITH-NITS, 0 blockers
  (agent-95a56981); nits fixed (mode-churn normalization 24 files → 644, ledger
  precision, backlog path).

## 2026-11-14 (R14)

- **Round 14 — shadow purge + public profiles (mandate: no shadows, no AI slop, no missing
  features, consistent components)**: decorative shadow purge across 14 custom surfaces plus
  the `.card-lift` box-shadow and bare-`shadow` stragglers (elevation is border-only now;
  stock ui/ primitives keep library defaults). NEW public-profile API `GET /api/users/[id]`:
  explicit column whitelist (email/passwordHash/tokenVersion/hostRevokedByAdmin never
  selected), ACTIVE-only with 404 envelope, host listings via the shared
  `serializeExperience` (ExperienceCard-compatible); 4 API tests (raw-body PII absence, 404
  shape, listings money-shape parity, guest omission). ProfileView other-user mode: viewable
  signed-out, F3-style error/retry, member-since consistent with self mode, host stats +
  listings grid, "Message" CTA via requireAuth → conversations deep-link. Entry points
  wired: admin USER reports navigate to profiles (`targetId` + "Unknown user" deleted-guard),
  community post authors, experience host name, review authors. Admin dashboard freshness
  label ("Updated <locale time>" stamped on every successful poll; single consolidated Refresh
  control) closes R13-F7. Document titles/aria now read "Profile" on other-user pages vs
  "Your profile" for the signed-in user.
  Verified: `bun run verify` exit 0; tests 112/112 (104 API + 8 chat, 1364 assertions) exit 0;
  browser matrix — host + guest profiles, admin report navigation, post-author navigation,
  message auth-gate, light+dark × desktop+mobile — 0 page errors, 0 console errors.

## 2026-11-14 (R13)

- **Round 13 — autonomous repair & verification wave (user /goal, standing authorization)**:
  read-only discovery + two fresh specialist audits (full inventory; security/backend) re-confirmed
  R12 claims (0 P0/P1 security; CSP nonce path proven; honest test records). Shipped:
  security hardening (proxy rejects POST/PATCH/PUT with missing/invalid Content-Length with
  411 — closes the chunked pre-parse bypass; pre-existing `.env` chmod 0600 in preflight;
  host gates aligned to the role-column convention via `isHostRole` in auth.ts); chat service
  **emit-on-connect race fixed** (listeners register synchronously, every handler queues
  behind the socket's `authReady`; presence no longer leaks for sockets dying mid-auth) with
  a brand-new 8-test socket suite (`tests/chat.test.ts`: auth failure shape, message relay,
  2000-char cap, whitespace drop, 30/min rate limit, unread badges, emit-on-connect
  regression); UX correctness (ProfileView stats retry + listings error state replacing the
  misleading empty state; MessagesView one guarded instant jump-to-latest on thread open);
  admin reports navigate to their targets (REVIEW→experience, POST→community, EXPERIENCE→
  experience; deleted targets no longer navigate; USER target stays open — public-profile
  surface); SEO (`src/app/robots.ts` metadata route with origin-correct Sitemap line, static
  localhost-baked robots.txt removed); hero collage fully eager (console LCP probe: remaining
  warning proven a benign dev-only duplicate-src false positive — the above-fold instance is
  eager); zero-emoji sweep of `jobs.ts` + seed notification/chat strings (community icon
  glyphs and existing dev-DB rows unchanged by design); `icon-512.png` re-encoded as a true
  512×512 PNG; hygiene (react-hook-form + @hookform/resolvers removed, unused
  scroll-area.tsx deleted with the websocket demo moved to a plain scrollable div, avatar
  palette single-sourced in `lib/avatar-palette.ts`, docs route counts corrected 30→32,
  [DS-2b] eslint guard extended to template-literal classNames). Gates: `verify` exit 0;
  `test` 108/108 (100 API + 8 chat, 1315 assertions) across multiple green runs; browser
  light/dark × desktop 1280/mobile 390 with 0 console errors; /robots.txt + /icon-512.png
  live-verified 200 (text/plain, image/png); notifications drawer populated-state icons
  verified (DS-6 closed).

## 2026-11-14 (R12)

- **Round 12 — full audit → benchmark → implement wave (user /goal)**: four read-only
  specialist audits (UX/journeys/a11y, frontend quality/perf, backend/security/perf,
  marketing/identity; 0 P0 security findings). Shipped: hero CTAs + honest stats + how-it-works
  / category tiles / city cards / FAQ / trust copy (18 generated brand images, og 1344x768,
  icon-512, manifest); SEO hardening (title template, canonical, OG url, explicit twitter set,
  nonce-safe JSON-LD with suppressHydrationWarning, sitemap.xml, robots Sitemap, manifest);
  security/reliability (frame-ancestors dev-only, Permissions-Policy additions,
  fail-loud uncaughtException, SIGTERM drain, chat loopback bind + room cap +
  connected-recipient notification skip, Report composite indexes, moderation auto-cancel
  retry pass, favorites take 100 + card-DTO projection, slot-DELETE rate limit, conversations
  race 503, randomUUID transaction ids); UX (booking cancel-payment affordance + refund copy
  from constants, trips past-slot bucket, reviews/thread loading skeletons, lightbox arrows +
  swipe, typing-indicator SR text, dvh chat pane, posts report + author delete, community
  deep-link `#/communities/:id`, one-time post-register welcome step + consent checkbox,
  notification fallback toast, 44px targets, MobileTopSearch view allowlist, footer clearance
  under the experience booking bar, toast mobile offset clears the tab bar); copy governance
  (~90 em/en dashes purged from user-visible strings, terminology unified, honest payout copy);
  perf (per-field zustand selectors app-wide, wishlist DTO memoized, useCallback handlers);
  hygiene (22 unused ui components + 9 dead deps removed, globals.css token-generated
  utilities deduped, strict `no-explicit-any` + `ban-ts-comment` re-enabled). Gates:
  verify 0/0, tests 96/96 (1196 assertions; one cold-compile transient re-run green),
  browser matrix light+dark x desktop+mobile with 0 console errors after the nonce
  hydration fix.

## 2026-11-14 (DS-4)

- **Round 11 — brand, mobile UX & zero-emoji pass (user-reported)**: logo mark redrawn as a
  single-apex V (white left arm, volt right arm); boot splash branded (logo + shimmer bar,
  reduced-motion safe). Mobile header decluttered — theme toggle moved desktop-only, new
  Sheet "Settings" theme row; notification types render lucide icons. "Your host" card
  rebuilt for mobile (stacked, nowrap stats, full-width Message button, 💬 → MessageCircle).
  Zero-emoji sweep across interest chips (Auth/Profile/Communities), community tiles (legacy
  DB emoji rows resolved at render; new rows store icon keys), booking success, report
  dialogs, dashboards, Trips chips, rating filter. Flame-glow shadows stripped from both
  dashboards. Hero staggered entrance (MotionConfig reducedMotion-aware), rails snap-scroll,
  grid cards bottom-aligned, empty-trending-rail guard, footer "Popular cities" column wired
  to search. Verified in-browser light+dark × desktop+mobile (hero, rails, footer, sheet,
  host card, notifications, communities, profile, auth); emoji/glow repo audits clean;
  tests 96/96.
- **Review follow-ups [DS-4]**: independent review BLOCKER — community-create schema still
  capped `icon` at 4 chars (emoji-sized), rejecting 11/16 icon keys with 400 → relaxed to
  `min(1).max(24)` (default `compass`); regression test added (longest key `landmark`
  persists verbatim, second user to respect the 3/user/60s create limiter). Nits fixed:
  server notification titles de-emojied (7 strings across bookings/reviews/register/payouts/
  admin), community icon-picker buttons 44px, splash logo renders non-interactive span when
  onClick is absent, footer comment corrected, redundant sheet aria-label dropped. Verified
  end-to-end in the live app: community created with the `landmark` key (probe row deleted
  after). Tests 96/96 (1196 expect() calls).

## 2026-11-14 (DS-3)

- **Round 10 — registry & layout pass (user-reported)**: RowSection rails aligned to the
  container (header/first card/Browse-all share edges at every viewport); hero collage
  de-overlapped (title-safe layout math, min-h 470); header enhanced with shadcn registry
  components — mobile Sheet menu (all destinations reachable on mobile now) and desktop
  Command instant search (server-backed suggestion groups, Enter = full search); footer
  rebuilt on Separator + flex-gap with a Trips link; `shadcn` skill installed
  (`.agents/skills/shadcn/SKILL.md`; the `npx skills add` CLI hangs cloning the monorepo
  in this sandbox, so the identical SKILL.md was fetched directly from
  shadcn-ui/ui@main); DS-2 eslint `bg-white` token guard shipped and probe-tested.
  Verified in-browser: alignment math (header=rail=244px at 1720w), suggestion popover,
  Enter search, sheet in signed-out/host states, dark footer; tests 96/96.

## 2026-11-14

- **Design-system polish (user-reported)**: theme consistency — tokenized overlay
  surfaces on card images (price pill, category chip, heart, urgency chip, gallery
  "+N") that were unreadable in dark mode; ONE search component (navbar desktop +
  global mobile bar, hero duplicate removed); nav dedupe (account dropdown no longer
  repeats "My trips"); removed decorative clutter (marquee, floating cards, ping
  halos, glow orbs, noise texture, logo glow/rotate, ✦/⚡ glyphs, decorative
  Sparkles icons); hero copy rewritten, rotating word dropped. Verified in-browser
  light+dark, desktop+mobile; tests 96/96.

## 2026-11-13 (late)

- **Round 9 — moderation completeness**: report dedupe (`duplicate:true`), reporter
  notifications on resolve/dismiss/delete, admin DELETE for reported posts/reviews
  (rating recompute, dashboard action). Tests 91 → 96, browser E2E verified.

## 2026-11-13

- **Docs system**: AGENTS.md (agent operations, boundaries), spec-validated `create-feature`
  skill, `docs/CONVENTIONS.md`, ADR template, git-ignored `CONTEXT.md`; ROADMAP/BACKLOG/CHANGELOG.
- **Hygiene**: gitignore sqlite sidecars + build dirs; untracked platform/runtime artifacts;
  fixed stale `src/middleware.ts` ref and stale harness note.

## 2026-11-12

- **R8b**: `middleware.ts` → `proxy.ts` (Next 16 convention); production build + runtime
  re-verified in-session (nonce match, hydration, golden path, 0 console errors).
- **R8**: preview/published outage fix — CSP `frame-ancestors` allowlist for platform embeds,
  X-Frame-Options removed, dev-server crash supervisor, `force-dynamic` for nonce CSP,
  `next start` serving contract; first validated production build.

## 2026-11-11 and earlier

- **R7a**: self-hosted fonts; empty-DB auto-seed preflight (availability hotfix).
- **R7**: Content-Security-Policy rollout (per-request nonce + strict-dynamic).
- **R6**: money — Float → integer cents across schema and backend; wire stays USD dollars.
- **R5**: full application audit and fix wave (security, RBAC, payments, moderation, tests —
  91-test isolated E2E suite; see `docs/archive/AUDITS.md`).
