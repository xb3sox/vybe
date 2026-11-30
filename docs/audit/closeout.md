# Audit close-out (2026-11-30)

Issues #73, #74, #71, #27, #48, #81, #82, #17, #41 and #60, checked against `v2` at `40d8af1c`, plus the branch `feat/audit-closeout`.

Each acceptance point has one of these statuses:

- **done**: the point was already met before this branch. The evidence column gives the code and the test.
- **done now**: this branch adds it.
- **missing**: still open.
- **out of scope**: left out on purpose.

Paths are short:

- `T/` is `packages/api/src/test/`
- `M/` is `packages/api/src/modules/`
- `W/` is `apps/web/src/`

Test names are quoted.

## #73: snapshot session end and booking terms; never cascade-delete money history

| Point | Status | Evidence |
|---|---|---|
| `ends_at` stored on each slot | done | `packages/db/src/schema/experiences.ts:153`. Computed once at creation (`M/host/slots.ts:75`). T/host-slots "stores the Riyadh wall-clock time…" asserts the stored end. |
| Editing the listing's duration does not move a sold session (test) | done now | T/booking-snapshot "keeps the sold session's end, title, price and terms when the host edits the listing". It edits duration, price, title and policy after a sale, then checks the slot and the booking. |
| Price and terms snapshotted on the booking | done | `packages/db/src/schema/bookings.ts:48-61`: unit price, totals, `titleAr`/`titleEn`, `startsAt`/`endsAt`, `timezone`, `cancellationPolicy`. Covered by the same test as the row above. |
| Financial FKs RESTRICT; deleting a user or listing with payments is impossible at database level | done, test extended | Before this branch: T/foundation "cannot be erased by deleting its parents (ON DELETE RESTRICT)". Added: T/booking-snapshot "has no foreign key that cascades or nulls a money row away" (a catalogue check that all 12 money tables use only `r`/`a`) and "refuses deleting a host who has earnings, a refund and a payout". |
| Composite key ties booking slot to the same experience | done | `booking_slot_experience_fk` (`bookings.ts:83`). T/foundation "reject a slot that belongs to another experience". |
| Listings archived and accounts pseudonymised instead of deleted | done | `M/user/deletion.ts:240`. T/security-account-admin "needs the password, then anonymises the account in one go and keeps the history". |

No migration was needed. `pnpm db:generate` reports "No schema changes".

## #74: venue time zone and Gulf weekend

| Point | Status | Evidence |
|---|---|---|
| Each listing has an IANA zone used for input and display | **done now (bug fixed)** | The bug: host-created listings always got `Asia/Riyadh`, so 18:00 in Dubai, Abu Dhabi or Muscat was stored as 19:00 local. The zone now comes from the city on create, and on a real city change only (`M/experiences/cities.ts` `getCityTimeZone`, `M/host/listings.ts`). A change that would move the zone while the listing has upcoming sessions is refused with 409 `host:error.zoneChangeHasSessions`. That check runs under the listing lock, and slot creation share-locks the same row. Test: T/host-slots "never moves the zone under upcoming sessions, nor on a save that repeats the city". Scheduling (`M/host/slots.ts:58`), search day filters (`M/experiences/queries.ts:199`), emails and every web screen already read the listing's or booking's zone. |
| A host in another time zone schedules the intended local time (test) | done now | T/host-slots "schedules a Dubai venue in Dubai time, not Riyadh time" (18:00 Dubai becomes 14:00Z; a Doha draft gets `Asia/Qatar`). Also, before this branch: "stores the Riyadh wall-clock time, whatever zone the server runs in". |
| The weekend filter returns Fri and Sat | done, test added | `W/modules/experiences/lib/dates.ts` `getGulfWeekend`. The home "this weekend" rail and the host calendar both use Fri–Sat. Test: `W/modules/experiences/lib/test/dates.test.ts` "on a %s is the coming Friday and Saturday only" and "counts days in Riyadh time, not UTC". |

Still open:

- Existing listings in non-Saudi cities keep the zone they were saved with. Seed data already has the right zones. Nothing is backfilled, because a backfill would shift how those listings' existing sessions are shown.
- A legacy listing keeps its zone when a save repeats the city.
- The admin audit-log date filter uses Riyadh days (`M/moderation/audit-log.ts:14`). That is the admin's zone, not a venue's, so it is left as it is.

## #71: uploads keep GPS data, have no owner and are never deleted

| Point | Status | Evidence |
|---|---|---|
| Test: the uploaded image has no EXIF | done | `M/uploads/image.ts` re-encodes the image, caps the pixel count and auto-rotates. Test: T/host-uploads "strips EXIF and GPS, re-encodes to WebP and records the owner". |
| Every object has an owner | done | `upload.owner_id` (FK cascade on the upload row; the object is removed through the deletion outbox). Tests: same test as above, plus "lets only the owner use or delete a photo, and removes the file". |
| Test: an unattached upload expires | done | `expirePendingUploads` (`M/uploads/service.ts:333`), run by the `uploads` cron job (`M/jobs/runner.ts:51`). Test: T/host-uploads "caps photos per listing and expires uploads nobody attached". |
| Account deletion removes the user's files | done | `M/user/deletion.ts:249` marks the uploads DELETED and queues the objects in `upload_object_deletion`. Tests: T/security-account-admin "…anonymises the account…" (asserts the photo is DELETED); T/security-avatar-cleanup. |

## #27: uploads on S3-style storage with image processing

| Point | Status | Evidence |
|---|---|---|
| Only image types accepted, verified by content | done | Magic-byte sniff in `M/uploads/image.ts`. Test: T/host-uploads "accepts real photos only, from verified hosts only" (415). |
| 5 MB cap enforced on the server | done | `M/uploads/limits.ts:2`. Test: T/host-uploads "enforces the 5 MB cap on the server". |
| Images served in modern formats with sizes | done | Stored as WebP with a 2000 px longest edge. `next/image` makes the sized variants (`W/modules/common/themed-image.tsx` `sizes`). The S3 driver has its own test file, T/storage-s3. |

Out of scope: community images. v2 has no community image upload, and `community.cover_image` is seed-only.

## #48: analytics events and error monitoring wiring

| Point | Status | Evidence |
|---|---|---|
| Events fire for search, view listing, start booking, pay, become host | done now | One typed event map in `W/lib/analytics/events.ts`. Events and where they fire:<ul><li>`search`: `search-view.tsx`</li><li>`listing_view`: `experience-view.tsx`</li><li>`checkout_start`: `checkout-view.tsx`</li><li>`payment_succeeded` and `payment_failed`: `return-status.tsx`. Each fires once per outcome, and an amend is its own `kind`.</li><li>`booking_cancelled`: `cancel-dialog.tsx`</li><li>`host_listing_submitted`: `listing-wizard.tsx`</li><li>`become_host`: `become-form.tsx`</li><li>`sign_up`: `register-form.tsx`</li></ul>They go through the existing provider (`@workspace/analytics-web`). |
| No tracking before consent | done now (events), done (SDK) | `trackEvent` returns early without the analytics opt-in. Events are handed to the telemetry runtime, which `telemetry.tsx` loads only after opt-in, so the SDK is not in the guest first-load bundle. Events from a cold load wait in a small bounded queue until the runtime connects. Consent is re-read right before each hand-over, and the runtime disconnects on withdrawal. PostHog captures only once it is ready and opted in, and a stale opt-in is cancelled. More tests: "keeps a cold-load event until the consented runtime is ready", "re-reads consent when sending…" and "stops at once when the runtime disconnects…". Test: `W/lib/test/analytics-events.test.ts` "sends nothing before the visitor opts in" and "sends nothing on the server (no document)". |
| No PII | done now | Each event's props are typed and filtered against an allow-list at runtime. There are no emails, names, free text or ids. Search sends `hasQuery`, never the query, and a city only if it is a canonical key (`W/modules/experiences/lib/search-event.ts`). PostHog page views send origin and path only, and a `before_send` hook strips the query and hash from every URL property (`stripUrlProperties` in `packages/shared`). Nobody is identified any more: `identify` used to send email and name, and now no user id of any kind reaches analytics or error monitoring. Tests: "sends the event after opt-in, with only the typed fields", `search-event.test.ts`, and the shared `url.test.ts` cases for `stripUrlQuery` and `stripUrlProperties`. |
| Errors captured; both are no-ops without keys | done | Monitoring is started by `telemetry-runtime.tsx` after consent. The providers are env-gated. |

Not verified: an event actually arriving in PostHog. There is no project key locally.

## #81: sharing and growth hooks

| Point | Status | Evidence |
|---|---|---|
| WhatsApp share on listings with a localized message and preview | done | `W/modules/experiences/detail/experience-view.tsx` (a plain `wa.me` link). It now uses the tested `whatsAppShareUrl` helper. Test: `W/modules/experiences/lib/test/share.test.ts`. |
| WhatsApp share on bookings | done now | `W/modules/bookings/trip/trip-detail.tsx`: an "Invite friends" card on a confirmed trip with WhatsApp and share/copy link. It shares only the public listing URL, never the trip, the booking code or the guest. Checked in the browser in ar and en at 375 px. |
| Invite link lets a friend book the same slot | out of scope | Today the friend gets the listing URL and picks the session. A deep link that preselects the slot, and group booking with split payment, are for a later issue. |

## #82: Gulf trust features

| Point | Status | Evidence |
|---|---|---|
| Audience tags (women-only, families) shown as a badge | done | `AudienceTag` (`packages/shared/src/constants/marketplace.ts:47`). The badge appears on cards and on the detail page (`experience-item.tsx` `getAudienceBadge`). |
| Filters for audience tags | done | T/experiences "filter by city, category and audience". |
| Required acknowledgement at checkout | done now | The quote now returns `experience.audience` (`M/bookings/router.ts`). For WOMEN_ONLY and MEN_ONLY, checkout shows a required checkbox and Pay stays disabled until it is ticked (ar + en). The API also enforces it. Checkout sends `acknowledgedAudience`, and the API compares it with the listing's current restrictions inside the checkout transaction, before any seat is held. A missing or wrong value gets 409 `bookings:error.audienceNotAcknowledged`, and the page re-quotes. The value is not part of the price or of the idempotency fingerprint. Tests: T/bookings-checkout "tells checkout who the session is for (#82)" and "refuses a women-only booking the guest did not confirm, or confirmed for another restriction (#82)". In the browser, Pay was disabled until the box was ticked. |
| "Families only" | out of scope | `FAMILIES` means family-friendly ("مناسبة للعائلات"), so it asks nothing. A restrictive families-only tag is an owner decision. |
| Policy shown on the listing and at checkout | done | Listing `Policy` section; checkout `checkout.policy` line. |
| Cancellation policy chosen per listing | out of scope | Hosts cannot choose a policy: `M/host/listings.ts` drops `cancellationPolicy`. Every listing is FLEXIBLE, and the checkout wording matches FLEXIBLE only. |
| Verified-host badge settable only by an admin | out of scope | |

## #17: port the old API test suite

| Point | Status | Evidence |
|---|---|---|
| Harness runs with `pnpm test` | done | vitest plus `createTestDatabase()`: an isolated, migrated Postgres database per file. |
| Each old test translated or dropped with a written reason | done now | See the table below. Rules that had no v2 test now have one: T/old-suite-bookings, T/old-suite-auth, and one assertion added to T/moderation-reports-content. |
| A table maps old test to new test | done now | Below. |

### Old test to v2 test

The old suite is `main:tests/api.test.ts` (130 tests) and `main:tests/chat.test.ts` (8 tests). `tests/mission-control.test.ts` (12 tests) covers old internal tooling and is not ported.

Statuses in this table:

- **OK**: a v2 test covers the rule.
- **Partial**: a v2 test covers part of it; the note says what is left.
- **NEW**: added in this branch.
- **N/A**: the feature was removed or redesigned; the note gives the reason.
- **GAP**: the behaviour is missing in v2; see "Open gaps".

E2E specs are in `apps/web/e2e/specs/`.

**Health, config, security**

| Old test | v2 |
|---|---|
| health db up | Partial: `/api/status` exists (`packages/api/src/monitor.ts`) but has no test |
| security headers | `W/lib/test/csp.test.ts` (unit) |
| forged JWT | T/signed-cookie "rejects forged, re-signed and look-alike cookies" |
| admin anon 401 | T/moderation-access, T/security-admin-mfa |
| tampered cookie | T/signed-cookie; T/security-rate-limit "ignores forged session cookies" |
| robots.txt | Partial: `W/app/robots.ts` has no test |
| chunked POST without length | T/host-hardening "stops reading an oversized body…" (413) |

**Auth**

| Old test | v2 |
|---|---|
| register → session | T/foundation sign-up; guest-journey e2e |
| register ignores role / role escalation | **NEW** T/old-suite-auth "refuses role, verification and admin flags sent by the client" |
| weak password | T/security-auth "rejects passwords shorter than 8"; T/security-breached-password |
| duplicate email → same 201 | T/foundation; T/security-auth |
| login 401/200 | T/security-auth; auth.sign-in e2e |
| guest → admin 403 | T/moderation-access |
| logout revokes server-side | **NEW** T/old-suite-auth "revokes the session on the server, not just in the browser" |
| list params sanitised | T/experiences "rejects invalid input %s with 422" |
| pagination | T/experiences "pages without overlap…" |

**Password reset and verification**

| Old test | v2 |
|---|---|
| full reset | **NEW** T/old-suite-auth "retires the old password, accepts the new one and uses each link once"; T/security-auth "signs out every session on a password reset" |
| forgot-password enumeration-safe | T/security-auth; T/security-rate-limit |
| suspended account gets no reset | **NEW** T/old-suite-auth "does not let a suspended account back in, even after a reset". The reset email is still sent, but sign-in stays refused. |
| verify URL → session | T/foundation "refuses sign-in until the email is verified"; guest-journey e2e |
| forged/malformed verify token | **NEW** T/old-suite-auth "rejects a forged or malformed verification token" |
| resend is session-gated | N/A: redesigned as public and enumeration-safe (T/security-auth) |
| welcomeDone flag | N/A: replaced by a deduped welcome email (T/jobs-outbox "queues once per dedupe key") |

**Discovery**

| Old test | v2 |
|---|---|
| public list | T/experiences "lists approved, unlocked listings and nothing else" |
| filters, sort, search | T/experiences "filters", "search", "sorting and pagination" |
| pending hidden | T/experiences "answers 404 for hidden-pending…" |
| 404 detail | T/experiences; T/experiences-detail |
| `/api/meta` | N/A: replaced by facets (T/experiences "counts only public listings in the facets") |

**Booking money path**

| Old test | v2 |
|---|---|
| book: maths, seats | T/bookings-checkout "holds seats…", "is computed on the server…" |
| integer money | T/foundation; `packages/payments` pricing.test.ts |
| refund rounding | pricing.test.ts "rounds an odd half up" |
| payout sub-cent | T/host-payouts (integer by schema) |
| two keys → one booking | T/bookings-checkout "double submit with two keys…" |
| same slot, new key → 409 | T/review-constraints "reject a second live … booking" |
| same key, other body → 409 | T/bookings-checkout "replays an idempotent retry and rejects a reused key…" |
| invalid guest counts | **NEW** T/old-suite-bookings "refuses zero guests, fewer than the listing minimum and more than the seats left" |
| host can't book own | T/bookings-checkout "refuses the host's own listing…" |
| minGuests | **NEW** (same test as invalid guest counts) |
| guest cancel >24h | T/bookings-lifecycle "refunds in full at exactly 24h…" |
| host cancel full refund | T/host-account; T/jobs-hooks |
| oversell race | T/bookings-checkout "never oversells…"; T/foundation seats |
| booking 429 | Partial: global write limiter (T/security-rate-limit) |
| cross-user idempotency key | **NEW** T/old-suite-bookings "are scoped to the caller…" |
| partial refund <24h | T/bookings-lifecycle "refunds half of (total − fee)…" |
| stranger cancel 403 | T/bookings-lifecycle "another user cannot read, cancel or amend…" |
| double cancel 409 | **NEW** T/old-suite-bookings "refuses a second cancellation of the same booking and refunds once" |
| cancel after start (host) | **NEW** T/old-suite-bookings "refuses a host cancelling one booking once the session has started"; guest side in T/bookings-lifecycle |
| booking notifications | **NEW** T/old-suite-bookings "writes in-app notices: paid → guest and host, guest cancel → both again" |

**Reviews, host, admin**

| Old test | v2 |
|---|---|
| auto-complete job | T/jobs-scheduled; T/host-payouts |
| review rules | T/reviews |
| listing state machine | T/host-listings "moves DRAFT → PENDING → APPROVED…" |
| cross-host edit | T/host-listings (404) |
| past slots; booked slot delete | T/host-slots. Slot delete is N/A: v2 cancels slots instead. |
| host gating | T/host-listings "keeps guests, unverified hosts and strangers out" |
| payouts | T/host-payouts; T/moderation-payouts |
| suspend: user locked out | T/admin-guards "ban: suspends, revokes every session…" |
| suspend: listings paused | **NEW** T/host-suspension "hides their live listings everywhere and refuses checkout; existing bookings are kept", "unsuspending restores only the listings the suspension paused" (A1, closed in `fix/host-suspension-rules`) |
| overview counts | T/moderation-access |
| reports | T/engagement-reports-profile; T/moderation-reports-content |
| report resolve notifies reporter | **NEW** assertion in T/moderation-reports-content "dismiss: closes the report…" |
| demote: access revoked | T/moderation-listings-users "guest to host and back…" |
| demote: listings paused | **NEW** T/host-suspension "pauses their live listings (checkout refused), and re-promotion restores only those" (A2) |
| reject: locked | T/moderation-listings-users; T/host-listings "never lifts an admin lock" |
| reject: booked guests auto-cancelled | **GAP A4** (still open, owner decision) |
| approve with host suspended | **NEW** T/host-suspension-approval "refuses to approve, or restore into live, a listing of a suspended or demoted host" (A3) |
| feature/unfeature | N/A: no admin setter, `featured` is seed-only |
| admin pause/approve lock | T/moderation-listings-users "suspend then restore…" |
| reject → suspend → activate (no resurrection) | **NEW** T/host-suspension "unsuspending restores only…" (rejected, host-paused and admin-locked listings stay as they were) and "ban → demote → unban keeps the listings hidden…" |
| demote blocks becomeHost | T/host-account; T/moderation-listings-users |
| admin delete post/review | T/moderation-reports-content (hide, recount) |

**Messages, communities, notifications**

| Old test | v2 |
|---|---|
| thread dedupe, clientId, IDOR, unread | T/messages-threads; T/messages-send |
| cursor pagination | T/messages-history |
| 31st message 429 | T/messages-send "limits each sender to 30 a minute…" |
| DM notify with deep link | T/messages-history |
| communities join/leave/likes/posts | T/communities-membership; T/communities-posts |
| `/communities/suggest` | N/A: removed |
| community create duplicate name | Changed: a clashing name gets its own slug (T/communities-membership) |
| member list | Changed: members only (T/communities-membership) |
| new-post notify + mute | N/A: no new-post fan-out in v2 |
| favourites | T/engagement-wishlist-notifications |
| notifications mark read / all | T/engagement-wishlist-notifications |
| PATCH by type / BOGUS type | N/A: no mark-by-type endpoint |
| recommendations | N/A: a sort now (T/experiences "puts featured and popular listings first…") |
| reminders | T/jobs-scheduled (single 24h window; the 2h window is gone) |
| recent reviews feed | N/A: no `/reviews/recent` route |

**Profile, uploads, CSP, limits**

| Old test | v2 |
|---|---|
| public profile, PII-free | T/engagement-reports-profile |
| uploads, guardrails | T/host-uploads |
| post delete by author | T/communities-posts |
| BUSINESS role | N/A: `accountType` now |
| CSP nonce | `W/lib/test/csp.test.ts` |
| JSON API has no CSP | Partial: proxy matcher excludes `/api`, no test |
| 13 rapid logins → 429 | T/security-rate-limit; T/security-sign-in-backoff |
| Retry-After on every 429 | Partial: tested on sign-in only |
| self-paused listing visible to holder | N/A: holders use `GET /bookings/:id` (T/bookings-lifecycle) |
| bookings list page / filter | N/A: `listTrips` takes no paging or filter |

**chat.test.ts (8)**

v2 has no socket layer; messaging is HTTP with polling.

- Send, length cap, rate limit and notification badge are covered in T/messages-send and T/messages-history.
- Presence, rooms, connect/auth-error and emit-on-connect are N/A.

### Open gaps

These are behaviour differences from the old app, not just missing tests. Each one needs an owner decision first.

- **A1. Closed** (`fix/host-suspension-rules`). Suspending a host (ban route or report action) pauses their live listings in the same transaction (`status = PAUSED`, `paused_by_suspension = true`), so they leave search, the listing page (404), rails, similar listings, the sitemap, community experience tabs and wishlist cards, and checkout refuses them. Unsuspending restores only the listings with that flag. Listings the host paused, or an admin rejected, paused or archived, are not touched. The rule is one helper, `syncHostListings` (`packages/db/src/utils/host-listings.ts`). It reads the account's current state, so ban → demote → unban restores nothing. The audit row records `listingsPaused` / `listingsRestored`. A timed ban that Better Auth lifts on the next sign-in is re-synced by a `user.update.after` hook (`packages/auth/src/hooks/user/update.ts`, audited as `user.listings.sync`). If that hook fails, the `sweep` job re-applies the rule (`M/moderation/host-listings-reconcile.ts`, at most 50 hosts per run). An admin can also put a listing on hold (suspend decision or report removal) while the host is suspended. That clears the suspension flag, so unban keeps the listing paused. Migration `0032_host_suspension_backfill` pauses and flags the live listings of hosts who were already suspended, deleted or demoted before this rule existed, so a later unban or re-promotion restores them. Deploy order for 0032 (web first): `docs/operations/deploy.md`. Tests: T/host-suspension, T/host-suspension-approval, T/host-suspension-races (concurrent ban/ban and demote/suspend never deadlock).
- **A2. Closed.** Demoting a host (or an admin) to guest pauses the same way. Re-promotion, by an admin or by an ex-admin's own "become a host", restores only those listings.
- **A3. Closed.** Approving a pending listing, or restoring an admin-paused one into live, is refused with a translated 409 `moderation:error.hostInactive` (ar + en) when the host is suspended, deleted or no longer a host. The host row is locked first, so an approval and a suspension cannot interleave. A suspended host also cannot resume a listing they paused themselves.
- **Bookings on paused listings (current behaviour, pending A4).** Existing confirmed bookings are left as they are. The guest keeps the trip and can still open it, and the host-side booking views do not change. No booking is cancelled or refunded. A payment hold made before the suspension or demotion that is paid afterwards still confirms. The guest gets a normal booking for a session that still takes place, and the test pins this. Checkout already locks the guest and host rows and refuses a suspended account (`M/bookings/accounts.ts`). A demoted host is not refused there, but the pause commits under the host row lock that checkout waits for, so a checkout either commits first (the booking stays, as above) or finds the listing paused.
- **A4. Open (owner decision).** Rejecting or suspending a listing, or suspending or demoting its host, does not cancel or refund its existing bookings. This touches money, so it was deliberately left out.
- Low priority, untested:
  - the `/api/status` DB probe
  - `robots.txt`
  - Retry-After on the generic write limiter
  - no CSP on `/api`

## #41: design polish (not implemented)

Concrete remaining items:

1. **Checkout on mobile.** At 375 px the Pay button is still below the first viewport: the price summary is stacked first (`checkout-view.tsx`, `order-1`/`order-2`). This is the follow-up P2 from the issue. City names in checkout are now localised (`getCityLabel`), which closes the other half of that P2.
2. **Screenshot set.** Every screen at 390 and 1440 px, light and dark, ar and en, should be stored in `docs/audit/screens/`. Only the audit captures are there now.
3. **The Arabic mobile journey capture.** The issue asks for Discover → checkout → fake payment → receipt → Trips, with totals consistent (150 + 18 = 168 SAR, VAT included).
4. **UX audit P0/P1 items.** Each needs re-checking against v2 and closing or carrying over. The list in `docs/audit/ux-ui.md` is P0-1…P0-5 and P1-1…P1-13: photos, positioning, hero, checkout fold, payment methods, trust badges, host faces, map, Discover rhythm, accents, nav, disabled-looking buttons, auth, onboarding modal, safe area, fixed bars, slot picker, RTL. They were not re-verified here.

## #60: monitoring, alerts, backups, restore drill (not implemented; needs accounts)

Concrete remaining items:

1. **Error monitoring.** Create the production Sentry (or PostHog) project, set `NEXT_PUBLIC_SENTRY_DSN` (or the PostHog key) in the host, force an error, and confirm the alert reaches the owner. The code path is ready: `telemetry-runtime.tsx` after consent, and the server-side `captureException`.
2. **Uptime alert.** Point an uptime monitor at `/api/status` (DB probe in `packages/api/src/monitor.ts`) with an alert to the owner.
3. **Backups.** Turn on daily automated backups with point-in-time recovery on the production Postgres provider, and set a retention period.
4. **Restore drill.** Restore the latest backup into a scratch database, run `pnpm db:status` and a smoke test against it, and record the date, duration and result in `docs/operations/`.
5. **Job alerts.** Alert on failed cron jobs (`job_run` results, `docs/operations/jobs.md`).
