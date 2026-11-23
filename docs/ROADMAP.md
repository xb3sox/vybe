# ROADMAP — priorities, open items, and shipped history

VYBE — social experiences marketplace (Airbnb-Experiences model): **Discover · Connect · Book · Earn · Manage**.
Next.js 16 SPA over hash routes + REST APIs; Prisma/SQLite; shadcn/ui + Tailwind 4 design system
(tokens in `globals.css`, component rules in `docs/CONVENTIONS.md`).

Doc map: live round status & work-item pipeline → `docs/PROGRESS.md`; shipped history →
`CHANGELOG.md` (pre-R43 full entries: `docs/archive/CHANGELOG-THROUGH-R42.md`); decisions →
`docs/DECISIONS.md`; audit & ledger archive → `docs/archive/` (per-round files
`docs/archive/rounds/R13.md`…`R42.md`; round audits consolidated in `docs/archive/AUDITS.md`;
the pre-R27 backlog register lives in `docs/archive/BACKLOG-THROUGH-R26.md`; the journey task
register lived in `TASKS.md` until its R43 merge into this file — ADR-004). All doc file names
are ALL CAPS (consolidation pass).

## Now — R65 = REGISTER-DRAIN WAVE 3 SHIPPED (the TEST-UPDATE round unlocked + public-GET cache + search URL-addressability + JWT sliding renewal; reviewer PASS WITH WARNINGS, 0 CRITICAL/MAJOR, 3 MINOR + 5 NIT all dispositioned in-cycle); R64/R63/R62/R61/R60 below it

- **R65** — user directive "continue, check mission control for
  remaining work": the MC sweep found the post-R64 register holding 5
  in-session-executable items and executed them in 4 parallel lanes on
  disjoint files. **Lane A the test-update round** (`[A4-D8/A4-D12]`):
  the two R63-deferred test-pinned items finally unlocked — a BARE
  conversation create (the HostDashboard "Message guest" wire shape)
  now mints the recipient's "New conversation from X" MESSAGE badge
  INSIDE the create transaction (R65-M1: badge+row land or vanish
  together; the pre-R65 defect — recipient never learns the thread
  exists — cannot resurface via a stranded row); the HTTP-fallback
  send budget split 30→10/min (socket keeps 30; disclosed residual
  40/min alternating until the Redis/Later cross-process item), with
  the previously-reverted [E-F2] re-shape landed honestly: 14→9 sends
  + an exact-wall pin (10th 201 / 11th 429) + the flood probe fixed to
  read `conversationId` (it had been sending to `/undefined` — the
  limiter tripped over 404s since R63) and now pins sent===10. **Lane B
  public-GET cache** (`[A5-M8/QA4-2]`): `Cache-Control: public,
  max-age=60` on the PROVABLY viewer-independent 200 shapes — the
  no-hostId experiences browse (select whitelist + serializers take no
  viewer input; the `?hostId=` personalized shape is explicitly
  `private, no-store` at the route AND carved out of the client
  matcher) + reviews/recent (zero session reads) + meta (pre-existing
  header); recommendations/communities SKIPPED — both personalize
  (interests/`joined` flags) and were recorded why; `fail()` now
  stamps `no-store` on every error so a 429/4xx can never pin; the
  client `apiRaw` switches `no-store→default` for the exact-path
  allowlist so the browser honors the server headers — QA4-2's ~6
  Discover remount GETs now replay from the HTTP cache (honest scope,
  R65-N1: the dateFrom=now rails and personalized GETs still hit the
  network). **Lane C search URL-addressability** (`[A5-M5]`):
  `#/discover?search=<enc>` is a real surface — decodeHash/encodeView
  grammar (byte-compatible with every existing route — `?` was never
  app-writable), boot seed inside syncFromHash (before the splash
  lifts), live replace-mode mirroring riding the ONE 220ms debounce
  (no search-history spam — documented decision), VybeApp hashchange
  adoption (absent param clears the query: the URL is the truth),
  navigate() discover-target search inheritance. **Lane D JWT sliding
  renewal** (`[A5-L9]`): `maybeSlideSession` on the /api/auth/me
  authenticated branch re-mints the 7d session at half-life
  (<3.5d remaining) — weekly-active users never hit the wall;
  best-effort swallowed; revocation-safe (logout's tokenVersion bump
  kills renewed tokens at the next getSessionUser). Reviewer verdict
  PASS WITH WARNINGS (0 CRITICAL/MAJOR): M1 atomic mint + M2/M3 pins
  + N4 honest flood probe landed in-cycle, N1/N2 comment honesty
  landed, N3/N5 dispositioned (theoretical/pre-existing). Gates:
  verify EXIT=0 ×2 + suite 146/146 ×2 (one transient cold-boot fail
  first run — the documented class) + browser E2E via the :81 gateway:
  deep-link boot + navbar-search mirroring + Back-from-detail search
  restoration + cache replay proven via resource-timing (transferSize=0
  `CACHED` entries) + the bare-conv badge end-to-end in two sessions
  (recipient bell "New conversation from Alex Rivera" → deep-link →
  thread visible with composer). Full ledger: `docs/PROGRESS.md` R65.

- **R64** — user directive "continue, check mission control for
  remaining work": the Mission Control sweep classified the outstanding
  work and the two register heads executed in 2 parallel lanes on
  disjoint files. **Lane A admin overview server-side pagination/
  search/status** (`[R64-A]`): `GET /api/admin/overview` gains optional
  `?tab=` pages (lean `{tab, rows, nextCursor, total}` + X-Total-Count;
  the no-params full payload stays byte-compatible), per-tab `q`
  contains-search, enum-validated `status`, and keyset `cursor` — flat
  `createdAtIso|id` for users/bookings, composite
  `status|createdAtIso|id` walking the [R62-C/6] merged tiers for
  reports/payouts/experiences; `useAdminServerTab` ×5 tables wires the
  debounced search + status pills + Load more (id-deduped append),
  guarded from the 30s auto-refresh, exact "Showing X of Y" server
  totals replacing the at-cap guesses — beyond-cap open reports are
  now reachable at any volume. **Lane B conversation archive/block**
  (`[A4-M3/R64]`): `Conversation.archivedAAt/archivedBAt` + `BlockedUser`
  model + migration `3_r64_conv_archive_block`; PATCH archive ·
  POST/DELETE `/api/users/[id]/block` · block walls on all three send
  paths (start-conv 403, HTTP fallback 403, socket error+ack-false —
  single shared message, no who-blocked leak; in-tx re-check closes the
  race — RV-F4) · per-side auto-unarchive on incoming message ·
  MessagesView row affordance + "Archived (n)" drawer + Ban/AlertDialog
  + blocked banner over a disabled composer (partner-blocked-me stays
  invisible by privacy design). Review fixes in-cycle: RV-F1 `??`
  cursor fall-through (Load more never hid on short pages), RV-F2
  continuation counted into total ("87 of 37"), RV-F3 dev-DB migration
  bookkeeping restored, RV-F4 in-tx block race, nits. Gates: verify
  EXIT=0 ×2 + suite 146/146 ×2 + browser E2E via the :81 gateway incl.
  the cross-session block-wall proof (partner blocks → sender "Not
  delivered" + zero delivery). Full ledger: `docs/PROGRESS.md` R64.

- **R63** — user directive "continue, check mission control for
  remaining work": the post-R62 Next register drained by value. Four
  parallel lanes on disjoint files: **A3-M5 report audit trail**
  (resolvedById/Name/At snapshots stamped in the same conditional
  OPEN→terminal updateMany — a 409 race can never half-stamp; "Resolved
  by NAME · time" on all three admin render sites; the post/review
  deleteContent auto-resolves stamp too) · **A3-M4 community-level
  moderation** (communities reportable end-to-end + guarded irreversible
  admin DELETE with FK cascades + moderation/reports-tab nav +
  data-post-id selector-first report→post focus with cancellable
  retries + Open-first default lens) · **A2-M4 payout destinations**
  (masked-label money journey: host enters destination at request →
  masked snapshot on the row + defaults → "Last used" prefill + host
  history + admin Destination column; the FULL account number is never
  persisted — privacy-by-design) · **polish** (Stepper sr-only
  "Complete" announcement; BookingWidget micro-drift convergence —
  one CHIP_CHROME, rounded-md, opacity-30, max-h-64, mt-1; CONFETTI
  documented deviation). Schema: 6 additive nullable columns +
  migration 2_r63 marked applied (plus 0_init/1_reconcile_drift
  re-marked — the dev DB's _prisma_migrations had lost all records).
  Gates: verify EXIT=0 ×2 + suite 146/146 ×2 + browser E2E golden
  paths zero-error; reviewer agent-08af7a09 PASS WITH WARNINGS → all
  6 findings landed in-cycle. Dispositions (not executed, reasons in
  the ledger): dedicated API tests (no-test-code policy — browser-E2E
  evidence instead), A4-D12 rate-limit split (landed then REVERTED —
  pinned by [E-F2]; needs a test-update round), admin overview
  pagination/search (its own future round), conversation archive/block
  (schema round), UTC notification dates (documented design), RTL +
  email delivery (external/Ask-First). Full ledger: `docs/PROGRESS.md`
  R63.

- **R62** — user directive "find gaps and issues and continue working …
  missing part from all aspects in the user journeys". Five parallel
  read-only audits (guest / host / admin / messaging / global) surfaced
  1 CRITICAL + 7 HIGH + ~20 MED verified gaps; five parallel fix lanes on
  STRICTLY DISJOINT file sets landed them; an adversarial reviewer
  returned SHIP-WITH-FIXES and all six M-fixes + NITs were landed
  in-cycle. Headline completions: the permanently-uneditable uploaded-
  photo listing (CRITICAL, edit dialog's https-only validator vs the
  wizard's `/api/uploads/<uuid>` URLs); the trips signed-out dead-end
  (never re-fetched after login); no DELETE for listings anywhere (host
  or admin — rejected/stale listings accumulated forever); no in-app
  password change or working reset delivery; no delete-account despite
  the Privacy Policy promising it (PDPL market); no socket-reconnect
  message backfill; canned "Message host" CTAs re-spamming existing
  conversations; over-broad bell mark-read; ended bookings offering an
  always-409 cancel; admin demote/mark-paid firing one-click with
  irreversible side effects; unknown hashes silently swallowing; plus
  reviews keyset pagination, availability 40→120, X-Total-Count load-more
  gate, IME guard, per-field payment errors, same-view navigate dedupe,
  register role-drop, live "Seen" receipts, and conversation/thread
  cursor hardening. Full ledger: `docs/PROGRESS.md` R62.


- **R61** — user approval continuation ("continue" after R60's matrix
  approval): the four wave-2 items executed same-round. **R61-E widget
  unification**: `BookingWidget.tsx` (new, 383 lines) — ONE shared
  guests-stepper + slot-picker core (exported pure helpers
  `clampPartyToSlot` / `partyCeiling` / `slotUnsatisfiableFor` /
  `noSatisfiableSlotExists` — the capacity math exists ONCE) consumed by
  both the listing aside and the checkout details step via a 25-prop
  controlled surface; BOTH aria dialects preserved byte-equivalent (time-
  only vs [R46-B2] start–end range chips); every R60-D guard survived
  byte-audited (clamp, unsatisfiable alerts, disabled+described Continue,
  slotSwapped, Esc toast, messageHost CTA, Sheet<sm/Dialog split).
  **R61-F YARL lightbox**: `yet-another-react-lightbox@3.33.1` (the single
  approved dep, C-W2) — custom `"vybe-image"` slide type rendering VybeImage
  2-stage inside YARL's measured rect (keeps zoom math live), counter +
  zoom plugins (counter.css imported — it DOES ship styles; rtl wired via
  portal-root dir — v3.33.1 exposes no rtl prop), tokenized chrome in
  `globals.css` (`.vybe-lightbox` block, zero raw hex — YARL's drop-shadows
  killed, radius calc(var(--radius)-2px), focus-visible ring), opener-focus
  restore, preload 1-neighbor, opacity-only animation (fade 250, swipe 0).
  **R61-G tokenized stepper**: `Stepper.tsx` (new, hand-written after the
  Coss /origin/stepper ONE variant — no package): flame-gradient current /
  volt-complete / muted-upcoming, text-inclusive states, aria grammar
  byte-parity with the old wizard indicator, back-guard built in, 44px
  interactive pills + REV-D-W1 focus rings; used in BOTH the 6-step wizard
  and the 2-step checkout (display-only). **R61-H journey pack**: wizard
  mobile error hint repositioned (visible <640px); pricing → step 2 with a
  label-anchored v2→v3 draft migration (field data preserved, TTL honored,
  R52/R55/R56/R57 guards byte-surviving); Edit dialog full parity (+
  category/city/duration/highlights/included/toBring, geo-quad
  any-of-four-requires-all-four guard) + a LATENT PATCH 500 fixed (parsed
  arrays into JSON-string columns — every Edit save had been 500ing);
  stock-photo picker out of the prod wizard (PRESET_IMAGES deleted, zero
  importers); admin: users-tab role/status FilterPills + "Showing X of Y
  loaded" honesty + profile deep-links (`#/profile/<id>`), Moderation tab
  (reports re-lens + resolve/dismiss/delete on existing endpoints),
  report→post scroll + ring-flame highlight + focus-move. Gates: verify
  EXIT=0 ×3 + suite 146/146 ×2 (the documented OOM class hit every run —
  remedied by running the suite in a dev-server-stopped memory window:
  the fresh dev server's 1.44GB + the :3100 harness's ~2GB peak exceed the
  4GB box); browser E2E all golden paths (incl. the mobile Sheet at 375px —
  R60-D's honest limit DISCHARGED); reviewers PASS WITH WARNINGS ×2, 0
  blockers, 5 review fixes in-cycle (focus rings ×2, focus-move, geo-quad
  symmetric guard, comment codifications). Full detail: the R61 ledger
  (`docs/PROGRESS.md`).
- **R60** — user directive (product-designer/frontend-architect hat): audit the
  product + research premium free shadcn-compatible libraries + deliver a
  selection matrix; independent design+engineering reviewers; then
  "review and verify and approve" → **wave 1 executed same-round**:
  **R60-A** messages behavioral pack (pagination wired + optimistic pending
  bubble + maxLength=2000 + live-Seen approximation); **R60-B** image
  integrity (21 dead seed URLs repaired — targeted UPDATE, never a re-seed;
  fallback tile fixed; sizes 25vw→50vw); **R60-C** admin quick wins (payout
  note column + cap disclosures + categoryColorVar — CATEGORY_COLORS hex
  deleted); **R60-D** booking fixes (capacity math + Esc toast + real
  message-host CTA + mobile Sheet checkout <sm). Gates EXIT=0 ×3 + 146/146
  (run-3 after the documented OOM class) + zero-error browser E2E; reviewer
  PASS WITH WARNINGS (W1/N1/N2/N5 fixed in-cycle). Full detail: the R60
  ledger (`docs/PROGRESS.md`). Wave 2 (items 5–8) = R61 per "Next".
- **R55** — the ROADMAP's queued R55 group (user directive "continue
  working on the next group of tasks with expert agents"): the deferred
  follow-up registers supplied the queue (B-10 stays product-gated).
  **R54-W2** the bell's sub-ms ref-lag race structurally removed — items
  + nextCursor collapsed into ONE list state, keep-vs-reset decided
  inside the functional setList updater from the freshest
  `prev.items.length` (listStateRef slimmed to `{open}`); **R54-W3**
  shared `NOTIFICATIONS_PAGE_SIZE` in `lib/constants.ts` (route peek
  take + the Navbar deep-list check — one source of truth);
  **R54-N4** stale loadOlder appends dropped via the cursor-equality
  guard (the registered mid-list gap class closed); **R52-N1** wizard
  draft flush-on-unmount (mirrored gate refs + an empty-deps unmount
  flush; useIsoLayoutEffect per reviewer W1 so the wizardKey remount
  path also reads the flushed payload); **R52-N5** numeric shape guard
  (blank tolerated, degenerate rejected, maxGuests ≥ minGuests,
  positive-integer slots) shared with the write side so a paused
  degenerate value holds the last valid draft (reviewer W2);
  **R51-N4** fmtReplyMins coherent boundaries + bookingConversion
  [0,100] display clamp; **R52-N4** the restored-photos re-upload hint
  (role="note"; customUrls persistence deliberately rejected —
  localStorage bloat). Reviewer agent-c7eb9ffc PASS WITH WARNINGS 0
  blockers (W1 + W2 fixed in-cycle). Evidence: the R55 ledger in
  `docs/PROGRESS.md`.


- **R54** — the ROADMAP's queued R54 group (user directive "continue
  working on the next group of tasks with expert agents"):
  **W3-rest-2** the AlertDialog focus-restore family — the last seven
  trigger-less confirms (AdminDashboard pause/activate/suspend/
  report/deleteContent, CommunitiesView leave/delete-post) on the
  byte-faithful R48-c pattern; the trigger-less close-default
  (no-trigger no-op → `<body>`; Cancel gets focus on mount only)
  documented precisely after the reviewer's W1; **R51-N1**
  rejection-note prefill — `/api/admin/overview` ships the stored
  reason (additive, admin-gated) and the single reject-open path
  prefills it (slice(0,300) mirrors the server cap; null stays
  blank; unedited resubmit is idempotent) so a re-queued listing's
  reason survives re-review; **R51-W3** the bell poll-reset guard —
  `load({keepDeepList})` skips the page-1 items/cursor reset while
  the popover is open with appended older rows (listStateRef read at
  fetch-land time; badge still syncs; poll + visibility catch-up
  guarded; open-fetch + closed-state polls reset freely); **in-cycle
  (lead, E2E-found)** the R51 page-1 `take:30` bug — hasMore was
  impossible on page 1 so "Load older notifications" never rendered
  past 30; now `take:31`. Reviewer agent-f37f764b PASS WITH
  WARNINGS 0 blockers (W1 comment rewording + N3 defensive slice
  fixed in-cycle; W2/W3 + N1/N2/N4 registered below). Evidence:
  the R54 ledger in `docs/PROGRESS.md`.

- **R52** — the ROADMAP's queued R52 group (user directive "continue
  working on the next group of tasks with expert agents"): **B-11**
  wizard draft persistence — the last unshipped P6 item — a versioned
  `{v:1, step, form}` localStorage snapshot keyed per host
  (`vybe:wizard-draft:{id}`; 300ms debounced writes; hydrate-on-open via
  useIsoLayoutEffect before paint; shape-guarded + try/catch-guarded;
  cleared on publish; quiet 6s "Draft restored" notice; numeric-only
  tweaks count as content — reviewer W1 fixed in-cycle). **W3-rest**
  focus-restore on all six HostDashboard dialogs (activeElement capture +
  onCloseAutoFocus byte-faithful to the AuthModal/TripsView pattern;
  deep-link null-capture no-ops = Radix default). **N3** the remaining
  hardcoded "3.75" peg copies (BookingModal/ExperienceView/SocialProof/
  Footer) now ride the SAR_PER_USD constant — rendered copy
  character-identical. **W4** motion-reduce guards on the AdminDashboard
  listing-preview image. **N2** avatar color-swatch hover opacity-dim →
  border-hover (zero layout shift; roving tabindex untouched).
  Reviewer agent-98aeb5c0 PASS WITH WARNINGS 0 blockers (W1 fixed
  in-cycle; N1–N5 registered below). Evidence: the R52 ledger in
  `docs/PROGRESS.md`.

- **R51** — the ROADMAP's queued next group: the P6 host batch + P7
  pagination pair + the R50 reviewer's W3 TripsView dialog trio + N1
  peg-constant drift. **B-5** payout destination chosen by the host at
  request time (POST optional `method` BANK_TRANSFER|PAYPAL, default
  preserved; radio chips; history humanizer; admin paid-notification
  names the destination honestly — reviewer W1 fixed in-cycle).
  **B-6** rejection reason persisted on the listing (`rejectionNote`
  schema field; admin reject sanitizes; approve/pause/feature clear it;
  quiet destructive "Reason from Vybe" block on REJECTED cards, honest
  "No reason given" fallback). **B-12** exact overview aggregates
  (groupBy + availability `_sum` replacing take:200/2000 slices).
  **B-17** editable minGuests (PATCH effective-merge min≤max 422;
  wizard + edit-dialog Select bounded 1..maxGuests). **B-18** real
  responsiveness (median first-reply + answered % from the bounded
  100-thread window; host-initiated outreach threads excluded —
  reviewer W2 fixed in-cycle; null → "New host"). **B-20**
  views→bookings conversion (live: 0.1% · 5,320 views · 6 bookings).
  **B-15** Trips "Load older trips" keyset pagination; **B-16**
  notification-bell "Load older notifications" footer (+ id tiebreaker).
  **W3** focus-restore on TripsView cancel/ReviewComposer/amend dialogs.
  **N1** receipt + amend peg copy driven by SAR_PER_USD. Reviewer
  agent-aef98b78 PASS WITH WARNINGS 0 blockers (W1/W2/W5/W6 fixed
  in-cycle; W3 + 8 notes registered below). Evidence: the R51 ledger in
  `docs/PROGRESS.md`.

- **R50** — hover-outline removal + user-journey fixes + consistency
  sweep + REA progress check (user mandate "remove hover outline from all
  elements… fix issues in user Journys. check rea progress"): card
  articles' focus-within outlines gone (mouse clicks no longer paint;
  keyboard rings preserved); the cancelled-trip guest receipt restored
  (kebab "View receipt" dialog — code/guests/total paid/card/refund/USD
  charge line/transaction, zero API changes); focus-restore propagated to
  BookingModal/HelpDialog/LegalDialogs; kebab 44/36px targets; the audit
  sweep — outline-ring AA token ×9 files, Trips tabs/row-button targets,
  Messages py-8 + dvh compensation + shared EmptyState, host rows
  title-first, payout method humanized, grammar/locale/radius fixes.
  Reviewer agent-74086e0d PASS WITH WARNINGS 0 blockers (W1/W2/W4 fixed
  in-cycle; W3 registered). REA: catalog intact, bridge session-gone,
  scoped CLI run completed (partial coverage disclosed). Evidence: the
  R50 ledger in `docs/PROGRESS.md`.

- **R49** — card hover de-slop + CategoryChip rows in cards + TripsView
  layout parity + repo-wide AI-slop animation sweep (user mandate "remove
  animation and shadows from cards when hover just use simple subtle clean
  one… ensure all pages layout is consistent… use category chips with icons
  for the cards"): the card family's ONLY hover is a 200ms image opacity
  dim (no transform lift, no scale zoom, no hover shadows — `.card-lift`
  deleted from globals.css, elevation policy texts amended to match);
  the plain-text category line became the shared `CategoryChip` row (icon
  + tint + quiet duration — the detail-page component, aria-labels
  byte-identical, skeleton rhythm aligned); TripsView max-w-5xl →
  max-w-7xl (browse-view parity, measured 1265px); transform-hover slop
  swept repo-wide (active:scale-95 ×12, hover:scale ×5, gallery zooms ×3 →
  color/opacity hovers; functional motion — typing dots, shimmer,
  spinners, vybe-pop — preserved). Reviewer agent-0c79c155 PASS WITH
  WARNINGS 0 blockers (W1/W2/W3/W5 + N1 fixed in-cycle; W4 + N2–N4
  registered). Evidence: the R49 ledger in `docs/PROGRESS.md`.

- **R48** — search inputs (What→Who) + card visual polish + auth-modal
  page-jump fix (Airbnb-pattern research round: live airbnb.com shows
  Where/When/Who with no What — verified on the homepage and the
  /experiences page; GetYourGuide blocked, single-benchmark disclosed):
  hero bar reordered to Where/When/Who with a guests stepper wired
  end-to-end (API maxGuests filter + store + "N+ guests" chips; `q`
  preserved via the desktop palette — mobile free-text search removed,
  disclosed reviewer W1, follow-up registered); cards visually polished
  under a content freeze (badge photo-overlay pill AA both modes, card-lift
  hover, uniform rhythm, outline-ring focus); the auth-modal background
  jump killed at the root (react-remove-scroll double-compensation vs
  scrollbar-gutter:stable → 15px squeeze; @supports override + AuthModal
  focus-restore a11y repair). Reviewer agent-b4b01333 PASS WITH WARNINGS,
  0 blockers (N2 fixed in-cycle; W1–W3 + N1/N3/N4/N5 registered).
  Evidence: the R48 ledger in `docs/PROGRESS.md`.
- **R47** — P1 completion (the user-approved Vybe×REA improvement plan's
  remaining P1 FIX/IMPROVE items; Airbnb patterns, inspired never copied;
  visual/reorganizational only — every handler preserved,
  reviewer-traced): the BookingModal success step dieted to the strict
  close-the-loop anatomy (hero + code chip · one facts line · Total paid ·
  ONE primary CTA · two text links — the narrowing beyond R46's
  five-block anatomy disclosed; the orphaned R30-5 host-notification
  firstMessage restored into TripsView's messageHost in-cycle per the
  reviewer's W1); TripsView rows 10→4 data fields with one primary
  action per state + an aria-labeled kebab (cancel/change-party/Get-help
  prefill/message-host/leave-review all preserved); the R46-deferred
  search-surface consolidation landed — seven surfaces inventoried,
  canonicalized to ONE SearchBar + ONE FilterBar-with-sort + ONE
  CategoryPill + ONE scroll contract (every prior query param
  browser-verified); both card components refined to badge · title ·
  category·duration · price · rating with honest signal gating
  (zero-review cards render no rating; popularity badge rejected as
  fake — the LIST select nulls it). Reviewer agent-236fd6a3 PASS WITH
  WARNINGS, 0 blockers (W1 fixed in-cycle; W2 guest-receipt + W3 kebab
  registered). Evidence: the R47 ledger in `docs/PROGRESS.md`.
- **R46** — booking journey polish + wishlist reachability (the user-approved
  Vybe×REA improvement plan's remaining P1 gaps; Airbnb-checkout patterns,
  inspired never copied; visual/reorganizational only — every handler
  preserved, reviewer-traced): numbered checkout steps ("Step 1 of 2 · Date &
  guests" / "Step 2 of 2 · Payment" + sr-only aria-live progress), slot chips
  with start–end time ranges ("4:00 PM – 9:00 PM · N left"), the success
  screen dieted to five blocks with the long tail behind a native collapsed
  "Details" disclosure (the community-cards narrowing disclosed per the R45
  precedent — join reachable in the destination view), the desktop Wishlist
  nav pill (auth-gate + pendingAction replay), and an in-cycle LegalDialogs
  sr-only-description repair. Three files, zero feature/route/API/schema/store
  changes. Session also executed the mission's REA MCP verification (decision
  1b): `rea mcp doctor` healthy (263 tools + 6 prompts, real tool call) + `rea
  analyze-web-bundle` exit 0 on Vybe's own live bundle (authorized target;
  Airbnb's proprietary bundles deliberately not analyzed — ToS). Reviewer
  agent-042d92ea PASS WITH WARNINGS, 0 blockers. Evidence: the R46 ledger in
  `docs/PROGRESS.md`.
- **R45** — application-wide UX simplification (user mandate: "show less, guide
  better, accomplish more"; Airbnb-pattern inspiration, never copying;
  visual only — zero feature/route/API/logic changes): four parallel read-only
  audit agents (agent-e1c2aee5 booking/auth, agent-9af55561 traveler,
  agent-4c446e9c social, agent-680d52bb dashboards/nav — 48 findings) then
  ~35 fixes across 12 files — the checkout money moment (payment-step order
  recap, one canonical currency line, policy dialog progressive disclosure,
  visible slot scarcity), trip-card clarity (title-first, code on the footer
  hairline, mobile rail wrap), social flattening (feed un-trapped + hairline
  posts, inline chat timestamps), one KPI/pill grammar (admin quiet header,
  6 KPI tiles, host number-first StatCards, ink filter pills), mobile nav
  de-duplication (sheet Explore section removed, search jump discover-only).
  Reviewer agent-83c600d3 PASS WITH WARNINGS, 0 blockers (W1/W2 fixed
  in-cycle). Evidence: `docs/archive/rounds/R45.md` (R46 close).
- **R44** — landing/detail UX simplification (user mandate — Airbnb-pattern
  inspiration, never copying; visual only, zero feature/logic changes): two
  read-only audit agents (design agent-936f3ace + inventory agent-1ac0c857)
  then their ranked findings — compact search-first hero (first result-card row
  ~780→493px at 1440×800), one canonical price grammar on every card surface,
  photo overlays capped at heart + one badge, quiet filter pills, pure-type
  section heads + one H2 scale, detail fold tightened + low-stakes sections
  unboxed, card-radius family unified to 2xl, header-search flame button →
  neutral icon. The full-Reserve-in-fold outcome partially met (recorded
  honestly above). Evidence: `docs/archive/rounds/R44.md`.
- **R43** — documentation round (user mandate; docs only): `TASKS.md` merged into
  this file — the journey backlog register below now carries the Evidence and
  Proposed-fix columns, B-14, and the register's deferrals — closed ledgers R34–R42
  archived byte-verbatim from PROGRESS, CHANGELOG R34–R42 compressed to summary
  spines with the full pre-compression file snapshotted byte-verbatim
  (`docs/archive/CHANGELOG-THROUGH-R42.md`), and measured drift repaired (test
  counts, CI step label, PROGRESS header + the missing R41 work-item row). Root
  returns to the ADR-004 four-doc entry set (README, AGENTS, CLAUDE, CHANGELOG).
  Evidence: `docs/archive/rounds/R43.md`.
- R29 (UX/UI redesign) stands. The user's journey-redesign program then shipped
  R30–R42, one journey per round, browser-verified, gates + independent review at
  each close: R30 14 friction fixes (source audits: P0-A customer agent-6c84d5cb,
  P0-B host agent-28efad80, P0-C community/edge agent-86bcb2b4) → R31 B-1
  community↔experience bridge → R32 B-2 member list → R33 B-3 pre-event reminders
  → R36 full-product QA audit → R37/R38 visual consistency → R39 B-8/B-9 checkout
  + amendment → R40 B-7 check-in window → R41 B-4 community RETURN loop →
  R42 B-13/B-19 polish pair.
- Per-task evidence: the archived round ledgers (`docs/archive/rounds/`), the
  shipped rows below, `CHANGELOG.md`, and the round commits. The VYBE execution
  register below is unchanged and remains the GitHub-migration source.

## Next — the post-R65 register (R65 drained FIVE heads: A4-D8 bare-conv notification + A4-D12 rate-limit split + A5-M8 public-GET cache (+QA4-2) + A5-M5 search URL-addressability + A5-L9 JWT sliding renewal are SHIPPED): forgot-password email delivery (A5-H1 half-shipped: in-app change-password landed; the reset TOKEN is generated but nothing delivers it in production — needs an email provider + secrets, Ask-First) · Arabic/RTL locale (A5-M7: single-market Saudi product ships en-US only — needs next-intl + dictionary + dir flip) · UTC-vs-local notification dates (A5/A1-LOW: formatSlotTimeUTC bodies vs local display — documented [A4-11] design, a product decision not a bug fix) · cross-process rate-limit shared state (the disclosed A4-D12 residual: alternating socket+HTTP paths nets 40/min until the Redis/Later item) · R36 register backlog (LoadError primitive at the 5th-copy threshold, QA4-2 residual rails: time-windowed dateFrom=now URLs + personalized recommendations/communities GETs stay uncached by design — an anonymous variant is the follow-up candidate). Watch items preserved: checkout sticky-header height watch (~97px measured inside the Sheet — the tallest yet; collapse the duplicated step name to number-only ≥sm if it grows) · wizard 7th-step label crowding guard (whitespace-nowrap pills measured ~30px slack at sm with 6). Shipped from that list by R65: the test-update round (bare-conversation recipient notification — badge minted in the create transaction; split rate-limit budgets 30/10 socket/HTTP — [E-F2] re-shaped with an exact-wall pin + the flood probe fixed to a real send path) · public-GET cache headers + client fetch-cache coordination (verified-anonymous allowlist, hostId/private carve-outs, fail() no-store) · search URL-addressability (#/discover?search= round-trip: boot seed, debounce mirroring, hashchange adoption) · JWT sliding renewal (half-life re-mint on /api/auth/me). Shipped from that list by R64: admin overview per-tab cursors + `?q=`/status plumbing (exact totals, Load more, tier-walk keyset) · conversation archive/block end-to-end (migration 3_r64, per-side archive, directional block with the privacy-preserving 403s, auto-unarchive on incoming). Shipped from that list by R63: data-post-id selector-first hunt + cancellable retries · BookingWidget micro-drift convergence (one CHIP_CHROME: rounded-md, opacity-30, max-h-64, mt-1 — FilterPill height stays the users-tab parity value) · Stepper completed-state sr-only announcement · moderation Open-first default lens · `CONFETTI_COLORS` documented deviation (canvas palette — not theme-tokens-eligible). Registered from R60: N3 (anchor-delta vs socket-append batch window — ultra-narrow), N4 (2 extra MessageList renders per send, deliberate). Deferred with reasons: calendar (needs month-windowed availability endpoint — take:40 renders false empties), justified-rows gallery (needs photo dimensions in the data model — Ask-First schema), TanStack table (needs server pagination — the R64 keyset engine now makes this feasible if a future round wants it), logical-property sweep beyond vybe/** (RTL dormant; 34 spots, half in vendored ui/). Prior renumber
  history: R59 took the queued R45 perf trio (D-8 payout mobile fallback +
  C-9 messages memo splits + D-10 admin tick containment) + the stale
  R48-W3 strike; R58 the R51-N6 host-radio roving + the R50 P2#10
  date-format standardization; R57 the R56-N1/N3 pair + the R50-N2 host-tab
  targets + the stale R47-W2/R48-N1 strikes; R56 the R55-N1/N2 pair + the
  R51-N5 migrations reconciliation; R55 the R54-W2/W3/N4 bell set)

R59 follow-up candidates (from this round, deferred with reasons):
**W1** `ConversationRow`'s relative-time captions ("x min ago") can go
stale between loadConvos refreshes — inherent to row memoization (any
parent re-render used to recompute them as a side effect); minute-
granularity cosmetic, self-healing on the active-thread path (the convo
switch swaps all row objects); **N1** the HostDashboard bits-helper
import run remains non-alphabetical after the R58-N2 head-move (the
block was never sorted — full sort deferred).

R58 follow-up candidates (from this round, deferred with reasons):
~~**N2** HostDashboard import ordering (adjacentRadioIndex appended after the
format* run — cosmetic; the block was never sorted)~~ SHIPPED R59 (the
head-of-run move); **N3** while `busy`,
the payout group's single tab stop disappears (disabled excluded from tab
order — pre-existing native/Radix-consistent, not a regression); **N4** a
mid-session `user.city` flip reclassifies an untouched form as contentful
(pre-existing class, hyper-marginal); **R56-W1** the skip baseline stays the
hydrated snapshot (documented accepted in-code).

R55 follow-up candidates (from this round, deferred with reasons):
~~**N1** the wizard reopen rewrites the hydrated draft ~300ms after
every open (ts refresh + TTL re-arm — benign by design; candidate: skip
the write when the form matches the hydrated snapshot)~~ SHIPPED R56 (the
hydrated-snapshot skip — shared predicate on the debounce AND the unmount
flush); ~~**N2** the bookingConversion clamp is display-side only — the
server can still compute >100 (candidate: server-side clamp for parity)~~
SHIPPED R56 (Math.min(100, Math.max(0, …)) in the overview route; the
client clamp stays as parity);
~~**N3**~~ none — the B-10 gate stands as before.

R54 follow-up candidates (from this round, deferred with reasons):
~~**W2** a sub-ms ref-lag race in the bell guard — a guarded poll's
continuation can land between loadOlder's setState and the mirror
re-sync commit, read stale `len === 30`, and reset page-1 last-write-wins
(candidate: decide keepDeepList inside a functional setItems updater)~~
SHIPPED R55 (the structural fix — combined list state + the decision
inside the functional updater); ~~**W3** the `> 30` literal in Navbar
hard-codes the notifications API page size (candidate: a shared constant
or an explicit "appended" flag — a page-size change silently
misclassifies)~~ SHIPPED R55 (NOTIFICATIONS_PAGE_SIZE in lib/constants); **N1** while the bell is open with a deep list,
newly-arrived notifications surface only in the badge count — not
inserted into the open list, and "Load older" (keyset-older) can never
surface them (by-design per R51-W3; logged for the record); **N2**
desktop Suspend Escape → `<body>` (the DropdownMenu-item opener unmounts
with the menu — accepted R48 W2 class; the mobile card-button path
restores); ~~**N4** (pre-existing R51-era) the plain open-fetch racing
loadOlder can merge a stale page-1 boundary with an older-page append,
leaving a mid-list gap~~ SHIPPED R55 (cursor-equality guard drops the
stale append).

R52 follow-up candidates (from this round, deferred with reasons):
~~**N1** a full HostDashboard unmount inside the 300ms debounce window
loses the last keystrokes (candidate: a flush-on-unmount effect)~~
SHIPPED R55 (mirrored gate refs + an empty-deps unmount flush, a
useIsoLayoutEffect for the remount path); **N2** doomed-opener focus
transient (comment wording only — terminal state is the accepted R48 W2
class); ~~**N3** no draft discard path / TTL~~ SHIPPED R53;
~~**N4** restored custom/uploaded images render in "Your lineup" but
aren't re-selectable~~ HINT SHIPPED R55 (quiet re-upload note; the
customUrls-persist path deliberately rejected — localStorage bloat);
~~**N5** degenerate numbers (NaN spotsTotal) pass the shape guard —
cosmetic "NaN spots"~~ SHIPPED R55 (positive-integer guards shared by
the read and write sides).

R51 follow-up candidates (from this round, deferred with reasons):
~~**W3** the notification bell's 25s poll resets loaded-older rows to page 1
mid-scroll while open~~ SHIPPED R54 (guard; plus the in-cycle page-1 take
fix that made the Load older footer render at all);
~~**N1** re-rejecting an already-REJECTED listing without retyping the note
wipes the persisted reason~~ SHIPPED R54 (admin-UI prefill);
**N2** cursor naming divergence — conversations use `oldestCursor`/`?before=`
while bookings/notifications now use `nextCursor`/`?cursor=` (unify when a
fourth paginated surface appears); ~~**N3** remaining hardcoded "3.75" peg
copies (BookingModal:639, ExperienceView:938, SocialProof:72, Footer:164 —
propagate SAR_PER_USD when touching those files)~~ SHIPPED R52 (the ROADMAP
entry was stale — R56 triage verified SAR_PER_USD live in all five files;
only the honesty-locked verbatim-copy comments mention "3.75"); ~~**N4** bookingConversion
unclamped >100% edge + fmtReplyMins 59.6→"60m" boundary rounding~~
SHIPPED R55 (display clamp + single half-up round then decompose);
 ~~**N5** migrations drift (rejectionNote + PasswordResetToken
are db-push-only — a migrations-reconciliation round)~~ SHIPPED R56
(`1_reconcile_drift` + `migration_lock.toml` + resolve --applied on the
db-push-built dev db; migrate status "up to date"; fresh envs replay
0_init + reconcile); **N6** ~~host-tab 30px parity~~ host SHIPPED R57 + ~~roving-tabindex
radio keyboard semantics~~ SHIPPED R58 (the host payout radiogroup — the
fourth and last — on the C-F13 pattern; all four radiogroups now rove).

R50 follow-up candidates (from that round, deferred with reasons):
~~**W3-rest-2** the AlertDialog family without focus-restore (AdminDashboard
×5, CommunitiesView ×2)~~ SHIPPED R54 (the trigger-less close-default is the
same no-op the Dialog family had — the Cancel-path difference dissolved once
the default was read from the Radix source, reviewer W1); ~~**N2** host-tab
30px hit targets (admin 44px / Trips 36px now — one shared tab recipe still
unfinished)~~ host SHIPPED R57 (min-h-9 py-2 — the Trips recipe, 38px
rendered; the shared-tab recipe consolidation stays open); **N3** Navbar search-input focus-within:ring-2 documented as the
deliberate text-input exception to the hover-outline removal; **N4**
HostDashboard micro-empties (1054/1255/1321) stay inline by design (partial
conversion); **P1#4 audit** auth-gate dialects (host/admin bespoke cards vs
SignInPrompt — S/M); ~~**P2#10 audit** date-format standardization (host/admin
on formatDateLong)~~ SHIPPED R58 (formatDateShort shared in bits; the
month/day/year dupes and the fmtSlotDate separator variant retired onto
formatDateLong; fmtDateTime/header-prose/time-stamp documented as
deliberate variants); **P3#14 audit** Admin header PageHeader fold-in.

R49 follow-up candidates (from that round; W4 + N2 shipped R52):
**W4** ~~motion-reduce guards on the AdminDashboard image + ProfileView avatar
opacity hovers~~ SHIPPED R52; **N2** ~~avatar color-swatch hover dims the
color being evaluated~~ SHIPPED R52 (border hover); **N3** gallery double-dim (opacity-90 + black/10 overlay ≈ 0.81
luminance — acceptable, revisit only if it reads heavy); **N4** surviving
brightness-95/105 color-filter hovers (ui/button flame variant,
BookingModal, MessagesView send) — policy-compliant, listed for
completeness.

1. **B-10 Arabic locale / RTL UI (P2–P7, large)** — product-gated; the logical-property
   groundwork already landed (R24–R26); needs explicit user sign-off.
2. ~~**W3-rest-2** AlertDialog focus-restore family (admin ×5, communities ×2)~~
   SHIPPED R54.
3. ~~**R51-W3** notification-bell poll-reset vs loaded-older rows~~
   SHIPPED R54 (the R54 guard + the in-cycle page-1 take fix).

R48 follow-up candidates (from this round, deferred with reasons):
**W1 mobile text-search entry point** (the removed What input was the only
mobile <md q entry; Airbnb mobile web keeps one — conscious sign-off needed:
either a mobile search field in the nav or accept chips+filters as the
mobile intent model); **W2** AuthModal focus-restore on the navbar Sign-in
path (opener unmounts — Radix default, no regression, gap class persists);
~~**W3** propagate the opener-capture/onCloseAutoFocus pattern to
HelpDialog/LegalDialogs/BookingModal (pre-existing close-to-body gap)~~
STALE — struck at the R59 triage (grep evidence: HelpDialog, LegalDialogs,
AND BookingModal all already carry the opener-capture/onCloseAutoFocus
pattern — the entry described work that had already landed);
~~**N1** guests cap mismatch (UI stepper 12 vs API clamp 16 — align the
rationale or the caps)~~ STALE — struck at the R57 triage (the stepper
derives its cap from `exp.maxGuests`/`spotsLeft` live; the API Zod caps
at 50 with the per-exp check — no literals to align); **N4** empty-state copy mentioning party size.
R47 follow-up candidates (from that round + the mission plan, deferred
with reasons): ~~**W2 guest receipt visibility** (refund amount / charge
method / transaction id no longer render guest-side post-hoc — a quiet
cancelled-row receipt affordance or Get-help receipt block is the
candidate fix; the R47 reviewer's W2)~~ STALE — shipped R50 (the
TripsView `receiptTarget` kebab "View receipt" path with the full
refund / charge-method / transaction-id receipt dialog; entry struck at
the R57 triage); the desktop kebab 36px target
parity (R47 W3, cosmetic); the DesktopSearch typeahead port into the
canonical bar's What field (capability consolidation; the R45
minimal-hero mandate constrains placement); a real "Trending" badge would
require adding `popularity` back to the LIST select (cards deliberately
show none today — honest signals only). R46 follow-up candidates (remaining
after R47 consumed the search-surface consolidation): the desktop
step-line redundancy below 640px only (reviewer N1, cosmetic); a REA-driven
deep pass on Vybe's own build bundles (the /tmp artifacts are session-scoped
and did not enter the repo). R45 UX-simplification follow-up candidates
(from the R45 audits, deferred with reasons): ~~perf memo splits (C-9
MessagesView ConversationList/MessageList;
D-10 AdminDashboard chart/KpiCard memoization + the `now` interval)~~
SHIPPED R59 (C-9 `ConversationRow` + `MessageList` memo splits;
D-10 the `now` tick contained in a `LiveDateStamp` atom + `memo(KpiCard)` —
charts deliberately un-memoized, the 30s poll swaps arrays by design);
~~host-dashboard payout-history mobile fallback (D-8 — mirror the admin
hidden-md-table + stacked-card pattern)~~ SHIPPED R59 (stacked cards beside
the hidden-md table; scroll-capped at the same max-h-96 — the divergence
from the admin 15-item slice documented in-code); `.vybe-container` / card-shell utility
dedupe (D-11 — ~46 inline repeats); a shared 11px Chip primitive (D-5 — five
hand-rolled pill shells). Earlier R44 follow-up candidates still open: detail-page booking-slot popover-style date selector (the recorded
partial fold outcome — Reserve lands ~1046px because the inline slot-pill picker
is the product surface); SearchBar desktop `rounded-2xl` → full pill merge
(Airbnb morphing search); header-pill visual deferral to the hero band on discover
at md+ (both stay mounted); `.vybe-container` utility dedupe (8 inline repeats);
CategoryPill/FilterFacet chip-shell unification; landing vertical-rhythm token
(one section-spacing pair). Audit sources: agents 936f3ace/1ac0c857 (R44 DISCOVER)
+ agents e1c2aee5/9af55561/4c446e9c/680d52bb (R45 DISCOVER, 48 findings).

### Journey backlog register (merged from `TASKS.md` at R43 — evidence-anchored)

| ID | Friction | Evidence | Proposed fix | Priority |
|----|----------|----------|--------------|----------|
| B-5 | ~~No host payout destination (method admin-stamped)~~ SHIPPED R51 | host/payouts/route.ts:121 | payout method onboarding at first request | P6 MED |
| B-6 | ~~Rejection reasons invisible in dashboard~~ SHIPPED R51 | admin/experiences/[id]/route.ts:85-93 | persist note on experience; render on REJECTED card | P6 MED |
| B-11 | ~~Wizard draft lost on dialog close~~ SHIPPED R52 | HostDashboard.tsx:1684-1686 | localStorage draft keyed by host | P6 MED |
| B-17 | ~~minGuests un-settable/un-editable~~ SHIPPED R51 | wizard blankForm; PATCH forbids | optional wizard field | P6 LOW |
| B-18 | ~~Host responsiveness unmeasured (responseRate fiction)~~ SHIPPED R51 | schema default 96 | compute real median reply time | P6 LOW |
| B-20 | ~~Views→bookings conversion rate absent~~ SHIPPED R51 | HostDashboard.tsx:866-870 | derived stat | P6 LOW |
| B-12 | ~~Occupancy/active listings from take:200 slice~~ SHIPPED R51 | host/overview/route.ts:21-28,133-134 | exact counts | P6 LOW |
| B-14 | ~~No recently-viewed / compare surface~~ SHIPPED R53 (rail; full compare remains P0-A candidate) | P0-A COMPARE | recent rail on discover | P2 LOW |
| B-15 | ~~Trips pagination absent (100-row cap)~~ SHIPPED R51 | TripsView.tsx:244-249 | "load older" button | P7 LOW |
| B-16 | ~~Notification bell 30-row cap~~ SHIPPED R51 | notifications/route.ts:15 | pagination | P7 LOW |
| B-10 | No Arabic locale/RTL UI switch (logical-property groundwork exists app-wide) | layout.tsx:136 | locale toggle + Arabic strings + fonts | P2-P7 MED (large; product-gated) |

Execution model (subagent-first, the R30–R33 pattern): read-only audit agents per journey
before code; implementation one journey per round, browser-verified per the UX/UI quality
protocol; gates + independent review at each round close. Order rule: correctness-adjacent
(P3) → engagement loop (P5) → host/metrics batch (P6) → pagination (P7); B-10 last (gated).

### Execution register (from the review session; GitHub-ready)

| ID | Priority | Item | Acceptance criteria | Depends on |
| --- | --- | --- | --- | --- |
| VYBE-1 | Critical | Production infra + deploy path | Target in ARCHITECTURE; runbook or one-command deploy; build validated outside sandbox; G-INFRA + G-DEPLOY PASS | Platform access |
| VYBE-2 | Critical | Backups + monitoring + error tracking | Restore defined AND tested; error tracking wired; G-BACKUP + G-MON PASS | VYBE-1 |
| VYBE-3 | High | Real payments (PSP) | PSP behind bookings flow; SAR pricing kept; webhook + idempotency tests; refunds match tiers | Business decision |
| VYBE-4 | High | Transactional email + verification decision | SMTP wired; reset truly delivered; MC B1 409 resolved per decision | Provider account |
| VYBE-5 | High | Remote + CI + GitHub Issues/Projects migration | Remote created; this CI workflow green on PR; register below migrated verbatim; gates cite CI evidence | User approval (GIVEN 2026-11-17 for the in-repo part) |
| VYBE-6 | Medium | Perf verification on production build | LCP/INP/TBT per key view at 1280+390; G-PERF PASS with repro | VYBE-1 |
| VYBE-7 | Medium | SEO decision: crawlable listing URLs | ADR recorded; if go: renderable detail URLs + real sitemap entries | Architecture decision |
| VYBE-8 | Medium | Redis-backed shared state before horizontal scale | Same-interface swap; multi-process smoke test | VYBE-1 |
| VYBE-9 | Low | B2 reseed + B6 lint-ignore approvals | Executed with evidence | APPROVED + DONE at R28 |

Wave-1/2 dispositions stand as recorded at R26 (TRUST_PROXY operator fix, report-index drift
disproven).

## Open items (register — actionable)

R36 QA audit register (deferred with evidence — from the QA-1/QA-2/QA-3/QA-4 reports
plus reviewer W3 and the live browser console; triage against the B-register above):

- **R40-W2 cancelled-slot completion gap (shared: auto-complete job + manual route)**
  (LOW): a CONFIRMED booking stranded on a host-cancelled slot (reachable only when
  the host date-cancel's per-booking tx is swallowed by moderation.ts failure
  isolation) can be completed by both the jobs tick and the new manual complete
  route — no state corruption (completion touches no slot counters), but the guest
  stays charged for a host-cancelled date and gets a review nudge. Registered as a
  shared gap rather than a manual-only guard: a guard the job lacks would be pure
  asymmetry. Fix, if ever product-wanted: guard both paths on slot.status ≠
  CANCELLED with a refund-first policy decision.
- **qa-artifacts tsc scope gap** (LOW, surfaced by the R40 REG-GATE incident):
  `qa-artifacts/**` is exempted from eslint (R28) but still compiled by `tsc
  --noEmit` — a QA probe with a type error can RED the verify gate mid-session
  (exactly what H-72 caught). Candidate: a tsconfig exclude mirroring the eslint
  ignore, or keep QA probes type-clean by convention (current state: fixed +
  working).

- **QA4-2 remount-refetch churn** (MED): view-switch remount refires ~6 Discover GETs with
  zero client cache/staleTime (`VybeApp.tsx:243` key + `DiscoverView.tsx:120-236` mount
  effects). Fix: 60s staleTime or store-level last-results cache (design-adjacent — needs
  its own round decision).
- **QA4-4 duplicate trending fetch** (LOW): `/api/recommendations` trending slice overlaps
  the grid's `sort=trending` payload (~16.3KB ×2) on default load.
- **QA4-7 upload pixel-dim validation** (LOW): ≤5MB 20k×20k PNG passes sniff → client decode
  pressure; sharp metadata check rejected as CPU-per-upload trade-off.
- **RESOLVED R39 — QA2-3 reminder= deep-link wiring**: Navbar consumes `/trips?reminder=<id>`
  (store field + branch before the generic /trips fall-through); TripsView pins the owning
  tab + rings the row 8s. Ledger: R39 in `docs/PROGRESS.md`.
- **QA2-7 presence consumer gap** (LOW): server `presence` emit is a TESTED feature
  (`tests/chat.test.ts:380`); the app UI never listens — a product decision, not dead code.
- **QA2-8 filter-reset semantics** (LOW, defensible): "Clear all filters" keeps the search
  query; "Reset search" clears it — two intents, disclosed design.
- **QA3-11 latent default Button variant** (LOW): `bg-primary text-primary-foreground`
  (3.11:1) has no live callers; one future `<Button>` without variant ships an AA fail —
  comment note only.
- **QA3-14 Avatar decorative prop** (LOW): avatars announce `role="img"` even beside visible
  names — SR verbosity polish.
- **QA3-15 Reserve sign-in disclosure** (LOW): guest CTA reveals the gate on click —
  deliberate continuation-replay pattern.
- **W3 avatar gradient midpoint** (LOW): avatarInk ratios were validated at full stops;
  the 135° gradient midpoint drops B45ADF/8A6BE0 to ~3.8-4.3:1 with ink (white scores
  higher there). role="img" 3:1 graphics floor passes everywhere; supplementary to names.
- **next/image sizes=100vw warning** (LOW): one hero-card remote image logs a Next.js
  sizing hint in the dev console (QA4 measured the local hero at ~220px rendered).
- **QA4-6 cross-browser static signals** (INFO): color-mix ×248 + @container ×3 — Baseline
  2023; Safari ≤16.1 loses cosmetic shimmer/scrollbar tints. Chromium-only sandbox:
  engine rendering NOT tested — disclosed limit, never claimed.

R35 audit register (deferred with evidence — from the A-1/A-2/A-3/A-4 reports):

- **Retry-block 5th-copy threshold met** (R13-F19 revisit trigger): ~14 "Couldn't load"
  EmptyState+Retry blocks across 10 files — build the shared `<LoadError>` primitive.
- **Date/time formatting ~8 implementations** (R13-F16 superseded count): consolidation
  remains deferred (regression risk in the large dashboards); threshold re-recorded.
- **Orchestrator watchdog + signal handling** (tests/run.ts): no timeout deadline, no
  SIGINT/SIGTERM teardown — a hung suite can leak the :3100 group until the next run's
  stale-guard; failure output now tee'd (R35) but a hard deadline is still absent.
- **tests/ tsc+eslint exemption**: 181KB of test TS never type-checked/linted by `verify`
  (design choice; candidate: a dedicated `tsc -p tests` gate).
- **Test-quality nits** (A-4): cwd-dependent TEST_DB in two test files; chat presence-offline
  unasserted; shallow 401/403 envelope checks at three sites; 24h-cancel boundary probe.
- **CI hardening on first remote push** (self-documented in ci.yml header): pin bun-version,
  least-privilege `permissions:`, SHA-pin the two actions. (The count-bearing step
  label went count-agnostic at R43 — the count lives in `docs/EVIDENCE.md`.)
- **Mode-bit sweep** (R29 deferral stands): most tracked files 755; `state.json` group-writable.
- **Sharp dependency**: 0 code imports — implicit Next-standalone image-optimizer runtime dep;
  keep + documented here.
- **Chat CORS `origin: true`**: reflecting-CORS is inert behind the `allowRequest` same-origin
  gate + SameSite=Lax cookies (A-2 reviewed-accepted); tighten to same-origin echo if the
  gateway topology ever changes.
- **Login-CSRF theoretical posture**: relies on SameSite=Lax (A-2 reviewed-accepted; no CSRF
  tokens on mutations — document in the deployment runbook when third-party-cookie
  populations matter).
- **MessagesView threadLoading edge** (R35 reviewer w-4): a poll tick superseding an in-flight
  `loadActive` can hold the skeleton on an empty thread until the next load — cosmetic,
  self-healing; fix opportunistically with the R36 checkout round.

Product / platform:

- **Wave 3–4 backlog** (user-approved audit roadmap): CI workflow now IN-REPO
  (`.github/workflows/ci.yml`, R28 — verify + test + fresh-clone production build; live
  when a remote is pushed); real PSP for checkout (VYBE-3); SMTP + email verification
  (VYBE-4; the opt-in `VYBE_DEV_RESET_TOKENS` shortcut is the honest stopgap); analytics
  basics; Redis-backed multi-process rate-limit/notifications state (VYBE-8).
- **Demo-seed list/detail consistency** (R20 N1): `?limit=1` id vs detail 404 hazard —
  NOT reproduced in 6 consecutive probes (R28); row stays until a repro exists.
- **Sandbox rollback mitigation** (R19; recurring — the R31 re-land was the third
  rollback): keep uncommitted windows short; commit as soon as gates pass; in-repo
  auto-commit hook is a scoped-decision candidate on first recurrence after R31.
- **Durable-evidence home for gate logs** (R19): versioned paths or measured numbers +
  reproduction command (`docs/EVIDENCE.md` baselines); versioned
  `docs/archive/rounds/*.log.txt` remains a candidate on first real need.

Mission Control / process:

- **MC CLI task-level subcommand** (R18): `mc task --id MC-x-Ty --status` if task rows
  are edited more than rarely; same gap for the current-activity text (validated state
  lib precedent).
- **Content-based evidence staleness** (R18): freshness is commit+14-day based;
  per-record file scoping is a recorded candidate.
- **Numeric-drift pattern** (R16): measured counts embed their reproduction command
  (`docs/EVIDENCE.md`); re-derive at round close (the R27 refresh caught the 34→39 route
  drift).

Code-level notes (revisit on trigger):

- **Secret-scan widening** (R16): non-hex literal secrets stay out of scope; widen only
  with a false-positive analysis.
- **TripsView `api()` bypass** (R13-F17): intentional (bookings envelope carries `hasMore`
  at the root); documented in-file.
- **Dev-only LCP `warnOnce` false positive** (R13-F5): observer keeps the below-fold
  duplicate lazy; dev-only, no action.
- **Date/time formatting implemented 4×** (R13-F16): consolidation deferred — regression
  risk in the large dashboards outweighs the dedupe value today.
- **MessagesView thread-open jump edge** (R13 nit): scroll-to-message can be consumed by
  a peer-typing flip; minor UX edge, not a correctness bug.
- **Per-view retry-block variance** (R13-F19): acceptable; revisit if a 5th+ copy appears.
- **Cold deep-link title race** (R14): dev-mode SSR title re-commit races the SPA title
  effect; re-check against a production build before treating as an app defect.
- **Seed fallback bump edge** (R15): 23:59 window-end collision bumps +7min past midnight
  — unique but escapes its day window; cosmetic only.

## Blocked (needs owner/decision)

- Published domain 500 — platform edge re-registration; not an app defect (MC B3).
- Register 409 enumeration — needs the email-verification product decision (MC B1; SMTP
  is the Wave-4 item).
- Production backup/restore definition — no production DB exists; define before real
  deployment (MC B4).
- KYC/host verification — needs a product decision + an external provider (journey
  register deferral, R30-era).

## Later (accepted trade-offs — revisit when scaling; documented in `docs/ARCHITECTURE.md`)

- Shared state store (rate limits, presence) before horizontal scaling; Redis-backed
  multi-process rate-limit/notifications state.
- Postgres + FTS path (SQLite single-writer, LIKE scans).
- RTL/i18n tiers 2–3; real payments (Stripe — the simulated in-app ledger is
  sandbox-by-design; the production PSP is the VYBE-3 infra blocker, not an
  in-repo defect), first-party image storage, SMTP, error tracking (Sentry).
- Search UX: server-side facet counts + recent-searches persistence.
- Web-push notification leg — same email-infra blocker as VYBE-4 (journey register
  deferral); the SMTP half is the Wave-4 item.
- Views-map link: the listing map stays decorative by current design decision (journey
  register deferral).

## Shipped

- **R43** — documentation re-consolidation (docs only): `TASKS.md` → the ROADMAP
  register; R34–R42 ledgers archived byte-verbatim; CHANGELOG compressed + the
  full file snapshotted byte-verbatim; drift repaired (43 routes / 146 tests /
  CI label / PROGRESS rows). Gates: verify EXIT=0 ×3 (240 files) + 146/146 + mc
  GREEN H-90; reviewer agent-550acd0e cycle-1 REJECT (pre-written gate-evidence
  cells) → fixed in-cycle → cycle-2 PASS WITH WARNINGS, 0 blockers (the R43
  ledger in `docs/PROGRESS.md`).
- **R42** — P4 polish pair (B-13 help dialog + B-19 paused-listing snapshots; exp-create
  limiter drift repair). Tests 146/146 ×4; gates green. Ledger:
  `docs/archive/rounds/R42.md`.
- **R41** — B-4 community RETURN loop (post fanout, mute, visibility refetch). Tests
  145/145; gates green. Ledger: `docs/archive/rounds/R41.md`.
- **R40** — B-7 host check-in / no-show mark-completed window. Tests 143/143 ×3;
  gates green. Ledger: `docs/archive/rounds/R40.md`.
- **R39** — B-8 checkout re-validation + B-9 guest amendment + QA2-3 pin. Tests
  143/143; gates green. Ledger: `docs/archive/rounds/R39.md`.
- **R38** — visual consistency follow-through (Messages CLS trio, Home skeletons,
  Footer dead-links). Tests 143/143; gates green. Ledger:
  `docs/archive/rounds/R38.md`.
- **R37** — cross-page visual consistency (Messages nav layout shift root-caused ×2 +
  Home fixes). Tests 143/143; gates green. Ledger:
  `docs/archive/rounds/R37.md`.
- **R36** — full-product QA audit (54 findings, ~40 fixed). Tests 143/143; gates green.
  Ledger: `docs/archive/rounds/R36.md`.
- **R35** — repository excellence: audits A-1/A-2/A-3/A-4 (read-only subagents) →
  remediation — messages poll stale-guard, dead code purged (CategoryCard,
  getSessionUserId, phantom socket emits, db-repair, shots/), placeholder-secret
  fail-closed, take caps on moderation scans, Prisma-typed filter bags, uploads-route
  test coverage closed (+5 tests, 138→143), upload/ untracked (5.2MB), 12 unused Radix deps
  removed; reviewer PASS WITH WARNINGS → cycle-1 fixes (cn import, demote_host cap) applied;
  gates EXIT=0; browser QA desktop/tablet/mobile clean.
- **R34** — documentation streamline: seven closed ledgers archived byte-verbatim;
  PROGRESS slimmed; docs audit (names ALL-CAPS verified, living refs clean).
- **R33** — B-3 pre-event reminders + R32 post-review follow-ups (suspended-member gate,
  stale-response guard, skeleton honesty, register hygiene incl. the H-59 erratum). Tests
  138/138; gates green; MC follow-through at `25eadce`.
- **R32** — B-2 community member list (paginated public endpoint, avatar grid, tests).
  Tests 134/134; gates green.
- **R31** — B-1 community↔experience bridge (post cards + attach + suggestions).
  Tests 133/133; gates green; re-land after the third sandbox rollback (disclosed).
- **R30** — journey P0 audits → `TASKS.md`; 14 P1/P3 friction fixes; gates green.
- **R29** — UX/UI audit + redesign: landing 15 bands → 8 sections; hero rebuilt; card
  overlays standardized; auth register credentials-only + welcome personalization; nav
  text-only; scroll-reveal retired. Tests 131/131; browser QA light+dark × desktop+mobile.
- **R28** — review follow-through: B6 lint-ignore (0 warnings), B2 dev-DB reseed
  (user-approved), VYBE-5 CI workflow in-repo; execution register adopted.
- **R27** — knowledge-base consolidation (13 → 8 living docs; ADR-004).
- **R25/R26** — product-audit Wave 1+2 (correctness, trust, filter simplification,
  uploads, cancellation tiers, forgot-password journey); **R24** — filter UX
  simplification; **R23** — search unification + SAR model + realtime fix; **R22** —
  weakest-areas design wave; **R21** — public-facing marketing narrative; **R20** —
  homepage UX self-review 2; **R19** — evidence-integrity repair (disclosed rollback);
  **R18** — Mission Control (ADR-003); **R17** — operating-system reconciliation
  (ADR-002); **R16** — engineering constitution (ADR-001); **R15** — homepage
  transformation + docs restructure; **R14** — shadow purge + public profiles; **R5–R13**
  — audit fixes, money-as-cents, CSP, self-healing boot, supervisor, production-readiness
  and repair waves.
- Evidence per round: `CHANGELOG.md`; ledgers: `docs/archive/rounds/`.
