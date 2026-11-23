# CHANGELOG

Summary only — evidence and detail live in the round ledgers (`docs/PROGRESS.md`,
`docs/archive/rounds/`) and commit messages. R23–R25 entries below are a
2026-11-17 docs backfill (those rounds landed with ledgers/commit messages but without
this file's entries — closed as part of R26's docs reconciliation).

## 2026-11-20 (R42)

- **Round 42 — P4 polish pair (ROADMAP R42 head item; B-13 + B-19)**: two parallel
  read-only audit subagents → minimal-diff implementation → browser-verified
  (desktop 1440 + mobile 390) → independent adversarial reviewer PASS WITH WARNINGS,
  0 blockers (W1/W2/W3 fixed in-cycle + one disclosed copy-neutralization) → gates
  EXIT=0 + 146/146 + mc GREEN H-87.
  - **B-13 — help dialog with booking-code prefill**: the entire support surface was
    one plain-text email inside the Terms/Privacy footers. New
    `src/components/vybe/HelpDialog.tsx` (module-store singleton mounted at the app
    root, the LegalDialogs pattern): support@vybe.io with C-F6-guarded copy buttons
    and a three-tier booking-code prefill — (a) the explicit code a Trips row hands
    in, (b) the signed-in caller's latest booking via the existing
    guestId-scoped `GET /api/bookings` (createdAt-desc, so `data[0]`; no new
    endpoint, no cross-user exposure), (c) honest fallbacks for guests,
    booking-less accounts, and transient lookup failures (a `codeError` copy
    branch — a failed fetch is never presented as "no bookings"). Never a
    fabricated code, never an invented SLA. Entries: Footer "Contact support"
    (guest-visible, deliberately pre-auth — the suspended-login dead end points
    here), a status-agnostic "Get help" action on every Trips row (aria-label
    carries the code), and the legal-footer address itself now opens the dialog
    (the original friction point, closed).
  - **B-19 — snapshot-based rendering for deep-links to paused listings**: a Trips
    row deep-link to a listing the host later self-paused 404'd into the "no longer
    exists" state, losing the booking context. The detail GET and its reviews
    mirror now carve out SELF-paused listings (`status === "PAUSED" && !suspendedByAdmin
    && !pausedBySuspension`) for callers holding ANY booking on them (booking count
    keyed on the caller's own guestId; the identical 404 message everywhere so the
    mask leaks no listing state; moderation-paused, PENDING, and REJECTED stay gone).
    ExperienceView renders the live row read-only: attribution-neutral warning
    banner, sidebar paused note with Message-the-host (still live), no guests
    stepper / slot picker / price breakdown / Reserve / sticky mobile bar; the
    availability fetch is skipped for non-privileged viewers while the host's own
    paused listing keeps its full widgets + real dates; hard reload on the
    `#/experience/:id` hash survives (the carve-out is server-side); the booking
    POST's APPROVED re-check stays the double-safety. New test describe pins the
    full matrix (145→146 tests).
  - **[REG] exp-create limiter 15→30/min drift repair**: the suite held 17 hostA
    listing creations against the 15/min "suite-safe" cap (measured: 16
    `createApprovedListing(hostA)` + 1 direct POST) — a margin calibrated when the
    suite was smaller, tripped twice (429s) once the unloaded sandbox ran it fast.
    30/min restores the design property while the flood cap stands.

## 2026-11-20 (R41)

- **Round 41 — community RETURN loop (ROADMAP R41 head item; B-4)**: communities were
  a join-and-go surface — posts by other members never produced a notification (the
  COMMUNITY type was reserved in the schema comment but produced by zero call sites),
  and an open feed could not catch up after a background stint. The round ships the
  full loop, additive only (join/leave routes untouched). Server: post create + member
  fanout in one `$transaction` (recipients = unmuted ACTIVE members minus the author,
  take 200 ordered joinedAt-asc so a >200-member community drops deterministically);
  the unread row IS the throttle — a member whose last COMMUNITY row is unread gets no
  second row, and reading the bell re-arms the channel (the R33 dedupe isomorph with
  `read:false`); mute lives on `CommunityMembership.mutedAt` via
  `PATCH /api/communities/:id {muted}` (cmember-throttled 60/min, unknown-community
  404, non-member 404) — deliberately not a join/leave action so a POST fall-through
  can't silently no-op; COMMUNITY joined the notifications PATCH whitelist at the same
  moment as its first producer (the R33 same-moment invariant); copy follows the
  MESSAGE preview convention (author + 100-char slice, no relative-time claims).
  Client: bell gains the Users icon, the `/communities/` deep-link branch (was
  dead-ending into the "no longer available" toast), and a visibilitychange catch-up
  (the AdminDashboard E-F4 mirror); CommunitiesView gains a silent visibility refetch
  (detail + member grid; stale content stays on screen on failure) and a members-only
  hero-band mute toggle (aria-pressed, Bell/BellOff); leave-dialog copy updated for
  honesty ("stop seeing in your list" — mute now owns "stop updates"). Decision logic
  in the pure module `src/lib/community-notifications.ts` (the reminders.ts split).
  Tests 143 → 145 (pure-module assertions + the full HTTP journey: notify → author
  excluded → mark-by-type → re-arm → coalesce → mute suppresses → read-then-unmute
  re-arms → non-member 404). Browser-verified live (agent-browser, desktop 1440):
  badge 5→6 on a cross-user post, row deep-links into the community, mute persists
  across reload (server truth), a muted member's next post creates no row (DB-checked),
  and tab-away-and-back refetched the feed live (Posts 3 → 5 without a reload).
  Reviewer PASS WITH WARNINGS, 0 blockers — W1 (mute PATCH unthrottled) and W2
  (non-deterministic fanout drops) fixed in-cycle; six of eight nits taken. Gates:
  verify EXIT=0, suite 145/145 (three consecutive runs), `mc reconcile` GREEN (H-84).

## 2026-11-20 (R40)

- **Round 40 — booking round follow-through (ROADMAP R40 head item)**: B-7 host
  check-in / no-show mark-completed window, browser-verified live (desktop 1440 +
  mobile 390) and proven in the dev DB. Bookings only reached COMPLETED through the
  auto-complete jobs tick — the host had no way to close a session at the venue
  (check-in, or a guest who never showed) without waiting out the tick. New
  `POST /api/bookings/:id/complete` reuses the job's exact transition semantics:
  host or admin (cancel-route symmetry — the guest cannot close their own booking);
  the window opens at slot start, the exact complement of the cancel route's [A-F8]
  started-slot guard (cancellations close and check-in opens at the same instant;
  no upper bound — a tick delayed behind a backlog must not lock the host out);
  no-show ≡ completed today — no separate no-show state by design, one action
  closes both (disclosed in the confirm dialog); the manual route and the job race
  on the same conditional `updateMany({ id, status: CONFIRMED })` so notifications
  fire exactly once whichever wins; completion releases no seats, refunds nothing,
  decrements no counters; the job's COMPLETION notification pair lands verbatim
  (guest "How was it?" → `/trips?review=<id>`, host "≈$ added to your balance" →
  `/host`, per-booking rounded 88% share computed from the in-tx re-read). The
  host dashboard Bookings row gains the mirror Check action — `completable` is the
  exact mirror of `cancelable` (strict > vs <= on the same instant, never
  overlapping), 44px success-tinted button, confirm dialog with the no-show
  disclosure and `variant="success"` confirm. Reviewer: PASS WITH WARNINGS, 0
  blockers — W3 (hostShare read the pre-tx snapshot) fixed in-cycle (in-tx fresh
  read); W1 (no automated tests for the new endpoint — in-session no-test-code
  policy, same disposition as R39's W3, live browser evidence substituted);
  W2 (no host-cancelled-slot guard — mirror-consistent with the job's identical
  exposure) registered as a shared job+manual gap. Gates: verify EXIT=0 (228
  tracked files), first suite 143/143. The mid-session REG-GATE incident is
  disclosed: reconcile H-72 went RED on a tsc defect in a qa-artifacts probe
  (eslint-exempt but tsc-scanned — latent scope gap registered) and the fail-closed
  design auto-reopened 7 verify-gated milestones; remediated via the R28–R39
  post-commit pattern. Docs: PROGRESS R40 ledger, ROADMAP renumbered R40→R41,
  TASKS.md B-7 → shipped row.

## 2026-11-20 (R39)

- **Round 39 — booking round (ROADMAP R39 head items)**: B-8 + B-9 + the QA2-3
  fold-in, all browser-verified live (desktop 1440 + mobile 390) and proven in the
  dev DB.
  (1) **B-8 checkout stale availability**: slots were fetched once at BookingModal
  mount, so a sell-out between mount and submit surfaced as a 409 AFTER the guest
  typed card details (the server POST transaction was already race-safe — the gap
  was UX only). The details→payment transition now re-fetches availability,
  converges the UI, and only proceeds when the slot genuinely seats the party:
  vanished slot → adopts the first open slot + sold-out banner (payment step never
  reached); too-few-seats → party clamped with the honest banner; re-check failure
  fails open to the authoritative server guard; the button shows
  "Checking availability…" with aria-busy while checking.
  (2) **B-9 guest-count amendment**: bookings were immutable post-booking. New
  `POST /api/bookings/:id/amend` — target-state semantics make replays naturally
  idempotent (zero-delta no-op); guest-owner or admin only; CONFIRMED + future-slot
  only (same cutoff as cancel); delta = exact integer-cents recompute
  (unit × guests → serviceFeeCents → total); increase charges the difference on the
  same payment row (stays PAID), decrease refunds it (refundCents accumulate,
  PARTIALLY_REFUNDED); seats-first conditional guard closes the amendment oversell
  race; clamped release + FULL→OPEN parity on decrease; BOOKING_AMENDED
  notifications to guest (/trips) and host (/host); Trips rows gain a "Guests"
  action opening a dialog with a spotsLeft-aware stepper and a live delta preview
  (Now/New/charge/refund rows). The cancel route's refund writes switched
  overwrite→increment so amendment refunds survive a later cancel — increment ≡
  overwrite for every legacy flow (refundCents always 0 pre-cancel), proven live:
  increase 13216→19824¢, decrease back to 13216¢ (refund 6608¢), cancel adds
  5900¢ → cumulative 12508¢ with slots fully restored 6/6.
  (3) **QA2-3 reminder deep-link**: `/trips?reminder=<id>` notifications dropped
  their id in the generic /trips branch; Navbar now consumes it (store field +
  branch before the fall-through), TripsView pins the tab that owns the booking
  today (upcoming/completed/cancelled — no eligibility gate, so
  cancelled-after-send reminders still land) and rings the row for 8s.
  Independent adversarial reviewer: PASS WITH WARNINGS, 0 blockers — W1
  (concurrent-amendment snapshot drift on both money routes) fixed in-cycle with
  in-tx re-reads (exact under SQLite single-writer), W2 (increase could leave an
  OPEN/0-spots slot) fixed with FULL-flip parity, W5 (server-TZ dates in
  notification copy) fixed UTC-pinned; W3 (no automated tests for the amend route
  — in-session policy constraint) and W4 (review-pin symmetry) accepted. Gates:
  verify EXIT=0, suite 143/143. Docs: PROGRESS R39 ledger, ROADMAP renumbered
  R39→R40, TASKS.md B-8/B-9 → shipped row.

## 2026-11-20 (R38)

- **Round 38 — visual consistency follow-through (user mandate)**: three further
  Messages layout-shift mechanisms eliminated past the R37 fixes, all
  root-caused with live instrumentation and fixed presentation-layer only.
  (1) CRITICAL: the live-update autoscroll used `el.scrollIntoView()` via
  `scrollToId("chat-scroll-end")`, which scrolls every scrollable ancestor —
  with the Messages doc viewport+304px tall, every sent/received message and
  peerTyping toggle yanked the whole page 0→304px (intercepted call stack
  captured). Now container-scoped: a real in-thread send keeps scrollY at 0
  with zero document scroll events while the chat pane stays pinned to bottom.
  (2) HIGH: the chat-header row rendered 24px pre-`partner` fetch → 64px loaded
  (measured CLS 0.011) — `min-h-16` reserves it (65px constant, live-verified).
  (3) MEDIUM: the desktop nav pill's inline unread CountBadge resized it ~26px
  whenever unread loaded/cleared (entering Messages marks read → the whole nav
  row shuffled) — badge is now absolute-positioned (MobileTabBar pattern), pill
  width 97px with badge == without, count still announced to AT.
  Home enhancement (loading-state CLS): the reviews section previously rendered
  NOTHING while loading (whole ~450–500px section inserted on arrival, shoving
  FAQ/host/footer down) — a structural `ReviewsSkeleton` twin now reserves
  516px through the swap (live-verified via MutationObserver; hide-on-empty
  contract unchanged); `ExperienceCardSkeleton` now mirrors the loaded card's
  meta row + pinned host row (was ~30–50px/row short); the hero stats row is
  reserved while meta loads (honest zero-count hiding untouched). QA sweep
  caught a real functional bug: four footer links (Trips, Wishlist, Host
  dashboard, Create an experience) were DEAD for signed-in users — the Footer's
  `gated()` ignored requireAuth's return value, which is true-without-running-
  the-action when signed in; boolean-gate repair (the Navbar pattern), all 20
  requireAuth call sites repo-wide audited (only Footer broken), guest
  auth+replay path and signed-in path both live-verified. Gates: verify EXIT=0
  (227 files, lint 0 warnings), 143/143 clean run (one environmental exit-1
  root-caused to a kernel OOM kill of the isolated :3100 test server — dmesg
  proof, browser freed, re-run clean — plus a wedged :3003 dev chat service
  restarted). Independent adversarial reviewer agent-eddc1f86: PASS WITH
  WARNINGS, 0 blockers — every claim re-verified live; W1–W4 residual CLS
  floors (skeleton reservations are floors, not exact matches) documented as
  future polish candidates. Docs: PROGRESS R38 ledger, CHANGELOG,
  TASKS/ROADMAP booking round renumbered R38→R39.

## 2026-11-20 (R37)

- **Round 37 — cross-page visual consistency (user mandate)**: the Messages view's
  desktop navigation layout shift root-caused to two mechanisms and eliminated.
  (1) The lazy MessagesView chunk's loading skeleton (a 256px block) swapped in
  ~430px shorter than the loaded view, dropping the footer +304px mid-navigation
  and toggling the page scrollbar — unique to Messages (every other view is
  statically imported). The skeleton now mirrors the loaded view's outer layout
  exactly (container, PageHeader-row height, fixed-height two-pane grid, below-lg
  pane visibility); frozen-skeleton probe: docH 1204 / height 792 — identical to
  the loaded view, at desktop and mobile. The dashboards' skeleton got the same
  class of fix (viewport-anchored first screen). (2) No scrollbar-gutter
  reservation existed app-wide, so headed browsers shifted every centered
  max-w-7xl surface ~8px horizontally whenever view heights crossed the viewport
  threshold (Discover 6762px ↔ empty Trips 908px ↔ Messages grid) —
  `html { scrollbar-gutter: stable }` now pins the page width (no-op on
  overlay-scrollbar platforms). Home audit (VLM-assisted, DOM-geometry-triaged)
  then caught two real defects, both fixed: the today-rail compact cards' slot
  chip slid ~21px under the near-opaque heart button when a Featured pill shared
  the overlay row (the I-1 chip-priority ladder now lets the slot chip win on
  compact cards; 68px clearance after), and the mobile Messages grid's 13rem
  chrome reservation never included the 56px fixed tab bar, landing the composer
  row ~4px under it (below-lg base now reserves it; 51px clearance after; lg+
  desktop math unchanged). Presentation-layer only — no features removed, no
  business logic touched. Gates: verify EXIT=0 (227 files, lint 0 warnings),
  suite 143/143 clean run (one environmental exit-1 disclosed — all printed
  summaries green, the R36 contention class), mc reconcile GREEN post-commit at
  the HEAD. Disclosed limits: headless Chromium hides classic scrollbars, so the
  gutter reservation is verified as computed-style + served-CSS with spec
  behavior reasoned; VLM audit claims individually triaged to DOM geometry.

## 2026-11-19 (R36)

- **Round 36 — full-product QA audit (user mandate)**: nine QA dimensions, executed
  as four parallel read-only audit subagents (visual/content, functional/error,
  UX/a11y with computed contrast tables, perf/security with measurements) + a live
  Chromium browser matrix incl. the golden path E2E (register → gated Reserve →
  continuation replay → slot → guests → test-card payment → "Booking confirmed!" →
  Trips CONFIRMED). 54 findings, 0 Critical, 4 High. ~40 fixed (one implementation
  subagent, minimal diffs, no business logic): Terms charge-at-booking honesty +
  interpolated fee percentages; "Exact location shared after booking" reworded
  (coords are public); AA contrast fixes (Button success volt-ink, tooltip
  flame/volt-ink, warning toast icon, light --ring flame-deep, full-opacity
  outline, per-luminance avatar ink, gradient text alpha); CommunitiesView tints →
  category token system with color-mix (dark-mode + AA); leave-community
  AlertDialog; community 404 + dead-chat-thread inline error honesty (composer
  hidden); R23 scroll-commit on city/category suggestions; mobile-sheet Communities
  guest access unified; MissionControl lazy-chunk (QA4-1); immutable
  Cache-Control for static branding (og.jpg 1-day); uploads GET direct-probe;
  CSP-matcher intent fix; 1.35MB dead imagery deleted; og.jpg re-exported
  1200×630; touch-target/sr-only-h2/text-xs micro-fixes; USD→formatPrice ×3;
  favicon→hero-fallback ×3. Mid-run suite failure diagnosed to kernel OOM
  (environmental — harness + Chromium + dev > 4GB), re-run 143/143. Independent
  adversarial reviewer (agent-514e2c69): PASS WITH WARNINGS, 0 blockers — every
  contrast ratio independently recomputed; cycle-1 fixes applied (stale
  leave-confirm dialog reset, /95→white contrast completion, og cache duration,
  redundant toast removed). Presence-emit removal reverted by lead (chat tests pin
  the contract — tested feature, not dead code). Gates post-cycle-1: verify EXIT=0
  (227 tracked files, lint 0 warnings), 143/143. Disclosed limits: Chromium-only
  engine coverage, dev-mode perf numbers, no production build. Deferred QA register
  in ROADMAP; next booking round renumbered R36→R37.

## 2026-11-19 (R35)

- **Round 35 — repository excellence (user mandate)**: audit → remediate → verify →
  independent review. (1) Four parallel read-only audit subagents (A-1 code quality,
  A-2 security, A-3 repo hygiene, A-4 QA/SRE) baselined at `ce9008e` (verify EXIT=0,
  138/138, dev 200). Findings: 0 P0; P1 ×2 (tracked runtime `upload/` PNGs 5.2MB despite
  the R25 ignore rule; uploads routes with zero test coverage); P2/P3 tails triaged.
  (2) Remediation (minimal-diff, lead-owned): messages offline-poll now shares
  loadActive's stale-response seq guard (F-1, the only UI-corruption-class finding);
  phantom `conversation:join` socket emits removed (server contract is `join:conv`);
  dead code purged (CategoryCard + CATEGORY_IMAGES + categoryImage, getSessionUserId —
  also closes A-2's latent tokenVersion-bypass export, scripts/db-repair.ts, shots/
  3.3MB); `getSecretKey()` now rejects placeholder secrets (mirrors preflight's
  [R5-D-1] blocklist — defense-in-depth for preflight-bypassing launches); moderation
  scans bounded (`take: 500` auto-cancel future bookings, `take: 200` admin suspend +
  demote listing scans, mirroring the jobs-tick bounding); the two hottest list queries
  retyped `Record<string, unknown>` → `Prisma.ExperienceWhereInput` /
  `Prisma.BookingWhereInput` (filter typos become compile errors); availability-route
  dual-meaning `[id]` param documented. Reviewed-accepted (documented trade-offs, kept):
  images `remotePatterns` wide-open allowlist (Round-4 product decision), chat
  reflecting-CORS behind the allowRequest same-origin gate, SameSite=Lax CSRF posture.
  (3) Tests (subagent 3-b, additions-only +270/-0): uploads host journey (real in-memory
  PNG → 201 + UUID URL + byte-exact GET round-trip with sniffed type/immutable/nosniff;
  guards 403 guest / 415 HTML-bytes / 413 over-size / 400 empty / 404 traversal), author
  post DELETE (403/404/replay), notification type-whitelist 422 negative pin, BUSINESS
  role journey (promote_host + isHostRole gates) — uploads-route coverage gap closed;
  tests/run.ts now tees failure output to `tests/.test-run.log` (the R33
  lost-failure-detail incident class). Suite 138 → 143. (4) Hygiene: `upload/` untracked
  (own commit; files remain on disk, ignored); 12 unused `@radix-ui/*` deps removed
  (0 imports each verified; bun.lock pure-deletion 0+/42−). (5) Independent adversarial
  reviewer (agent-dbdfb261, wrote none of the diff): **PASS WITH WARNINGS, zero
  blockers**; cycle-1 fixes applied (dead `cn` import → lint 0 warnings; demote_host
  scan bounded). (6) Verification: `bun run verify` EXIT=0 before + after (242 tracked
  files); suite 143/143 single clean run (api 123 · mission-control 12 · chat 8); lint
  0 warnings; browser QA desktop 1280 / tablet 768 / mobile 390 — guest login, thread
  load, message send, experience detail, footer pinned, zero h-scroll, zero page
  errors; live socket verified through the gateway. Deferred items recorded in the
  ROADMAP R35 audit register (retry-block primitive, orchestrator watchdog, tests tsc
  exemption, CI hardening TODOs, threadLoading cosmetic edge).
- **R35 follow-through (post-close, same day)**: handoff re-verification exposed a
  C-X1 gate-ordering defect — `bun run verify` exited 1 on a fresh-checkout-equivalent
  tree because `docs/PROGRESS.md` references `tests/.test-run.log` (gitignored `*.log`,
  generated only by `bun run test`) while the doc-path existence check did not consult
  gitignore (the gate header claims "respects .gitignore"). Root-cause fix in
  `scripts/check-conventions.ts`: an ignore match now exempts the existence check —
  the documented `db/` precedent generalized, fail-closed on any git error, and
  tracked-file references still must exist (no rule weakened; no ledger text reworded).
  Proof: with the generated log deleted, `bun run verify` EXIT=0 (conventions OK — 242
  tracked files); suite re-run 143/143; `mc reconcile` GREEN (H-66). Also: 15 stray
  644→755 file-mode flips (zero content diff) restored to 644.

## 2026-11-19 (R34)

- **Round 34 — documentation streamline (docs only; user mandate)**: audit → consolidate →
  streamline with content intact. (1) All doc file names verified ALL-CAPS (18 living +
  24 archive markdown files, zero lowercase exceptions). (2) The seven closed round ledgers
  R27–R33 archived byte-verbatim from `docs/PROGRESS.md` into `docs/archive/rounds/R27.md`…
  `R33.md` (7/7 extraction byte-diffs identical) — PROGRESS.md slimmed 79,946 → 17,220
  bytes / 1,157 → 225 lines, keeping protocol, status, work items, the R34 ledger, and the
  condensed closed-rounds index (now covering R13–R34). (3) Coordinated subagents: 5-b
  refreshed ROADMAP/TASKS (next booking round renumbered R34→R35, planned-R35→R36; ledger
  pointers re-pointed to the archive); 5-c ran an independent read-only reality audit —
  11/12 claims PASS, and its drift findings were all fixed: the route-count drift class
  recurred (39 → measured 41: `communities/suggest` R31 + `communities/[id]/members` R32)
  and was corrected in AGENTS.md/ARCHITECTURE.md/CONVENTIONS.md/EVIDENCE.md; seven
  secondary stale claims fixed (AGENTS "No CI" → dormant in-repo CI; README chat-service
  `.env` → root-`.env` loading; EVIDENCE api-test count 111→118 + R27 ledger pointers →
  archive; DECISIONS R17/R27 ledger pointers → archive; TASKS evidence cells → archive;
  PROGRESS file-count + size claims made exact). (4) Deterministic verification:
  `bun run verify` EXIT=0 before + after the surgery; living-docs reference scan clean
  (unresolved matches are historical records disclosed by ADR-004 or the git-ignored
  CONTEXT.md). Zero application code, schema, or UI changes.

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
