# Security checklist (v2)

Every control from the old app's audit (`docs/audit/security.md`, `docs/audit/codex-code-security.md`,
`docs/audit/codex-v2-foundation.md`) and from the security hardening pass: where it lives, which test
proves it, and its status. Tests live in `packages/api/src/test/` unless a path is given.

Status: ✅ done and tested · 🟡 partial (see note) · ❌ open · 📝 owner decision

## Deployment requirements (production)

| Setting | Why |
| --- | --- |
| `TRUST_PROXY=vercel` (or `cloudflare`, or the header your proxy sets) | Without it (or when the header is missing / invalid) per-IP limits use ONE bounded shared bucket (10× the limit) and an error is logged once in production. Account / session limits still apply. The contact form then puts all signed-out senders in one hourly bucket. |
| `CSP_REPORT_ONLY` unset (or `true` for a short report-only rollout) | Enforcing CSP. |
| `PASSWORD_BREACH_CHECK` unset or `1` | Breached-password check (on by default in production; calls `api.pwnedpasswords.com` with a 5-char SHA-1 prefix). Fails closed (500) when the API is down. |
| Scheduler calls `/api/jobs/run-all` | Includes the `rate-limits` purge of idle windows. |

## Edge, headers and requests

| Control | Where | Test | Status |
| --- | --- | --- | --- |
| CSP with per-request nonce + `strict-dynamic`, no `unsafe-inline` scripts, `unsafe-eval` dev only | `apps/web/src/proxy.ts`, `apps/web/src/lib/csp.ts` | `apps/web/src/lib/test/csp.test.ts` › "allows scripts only by nonce + strict-dynamic in production", "only adds unsafe-eval in development", "creates a fresh, unguessable nonce per call" | ✅ |
| `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `object-src 'none'`, `font-src 'self'` | `lib/csp.ts` | csp.test › "locks framing, base, forms and plugins" | ✅ |
| `img-src` / `connect-src` only self (+ storage origin / PostHog only when configured) | `lib/csp.ts`, `proxy.ts` | csp.test › "never allows any https image or connect host by default", "adds the storage and analytics origins only when configured" | ✅ |
| Nonce reaches the inline theme scripts; pages render dynamically (nonces need it) | `[locale]/layout.tsx`, `global-not-found.tsx`, `modules/common/layout/base.tsx`, `lib/providers/theme.tsx` | Browser walk on a production build (below): no CSP violations | ✅ (manual artefact) |
| CSP report-only switch | `CSP_REPORT_ONLY` in `apps/web/env.config.ts` | — (env switch, read in `proxy.ts`) | 🟡 no automated test for the switch itself |
| CSP violation reports: `report-uri` + `report-to` (`Reporting-Endpoints` header) → `POST /api/csp-report`; both `application/csp-report` and `application/reports+json`; 16 KB body cap; in-memory limits (20/min per client, 300/min per instance; no database write per report); one sanitized log line per violation (directive, origin + path only, line/column; no query strings, samples, referrers or policies); no auth, nothing stored | `apps/web/src/lib/csp.ts`, `proxy.ts`, `packages/api/src/modules/csp/{router,report}.ts` | csp.test › "sends violation reports to the CSP report endpoint (report-uri and report-to)"; csp-report.test.ts (4 tests: both formats, sanitizing, 415/400/413, 429, no DB import) | ✅ |
| HSTS (production), nosniff, Referrer-Policy, X-Frame-Options DENY, Permissions-Policy, COOP, no `X-Powered-By` | `apps/web/src/lib/security-headers.ts`, `next.config.ts` | csp.test › "sends nosniff, referrer, frame and permissions policies everywhere", "sends HSTS in production only"; header check on a production build (below) | ✅ |
| CSRF: Origin check on cookie writes (Hono `csrf`), cron exemption only for cookie-less Bearer calls | `packages/api/src/index.ts` | security-rate-limit › "rejects a cross-origin form post (CSRF origin check, #69)" | ✅ |
| Better Auth origin + callbackURL / redirectTo checks on in every environment | `packages/auth/src/server.ts` (`disableOriginCheck: false`) | security-auth › "refuses a foreign callback URL (open redirect)" | ✅ |
| Open-redirect-safe `redirectTo` on auth pages | `toInternalPath` (`packages/shared/src/utils/url.ts`) used by login/register pages | `packages/shared/src/utils/test/url.test.ts` › toInternalPath (incl. tab, newline, backslash, leading-space cases) | ✅ |
| JSON body cap 1 MB → 413 (translated); uploads keep their streaming 5 MB cap. Own middleware (Hono's rebuilt Next requests with `new Request(request)` and answered 500 on every body-less or chunked mutation, e.g. the wishlist heart): no body → pass, declared `Content-Length` checked up front, streamed body counted to the cap and rebuilt from URL + init | `packages/api/src/body-limit.ts`, `packages/api/src/index.ts`, `modules/uploads/router.ts` | body-limit › "lets body-less PUT and DELETE through, also as a foreign (Next) request", "rejects a declared Content-Length over the cap with 413", "rejects an oversized streamed body without Content-Length with 413", "still lets the handler answer 400 for malformed JSON"; security-rate-limit › "rejects an oversized JSON body with 413 (not 500)"; host-hardening › "stops reading an oversized body that declares no length"; e2e guest journey saves a listing and finds it saved after a reload | ✅ |
| Malformed JSON → 400, never 500 | `validate()` + `onError` | security-rate-limit › "rejects malformed JSON with 400 (not 500)" | ✅ |
| No Caddy `XTransformPort` / open port-forward rule (#69) | v2 has no Caddyfile and no gateway config | `git grep XTransformPort` outside `docs/` is empty | ✅ (repo check) |

## Rate limiting (#68)

| Control | Where | Test | Status |
| --- | --- | --- | --- |
| Postgres fixed-window limiter (atomic upsert, works on serverless, shared by instances, survives restarts) | `packages/api/src/lib/rate-limit.ts` (Better Auth's `rate_limit` table, `rl:` keys) | security-rate-limit › "counts atomically under a burst and resets after the window", "survives a restart / a second instance (state lives in Postgres)" | ✅ |
| Subjects hashed (no raw IP/email in the table); idle windows purged by the jobs runner | `lib/rate-limit.ts`, `modules/jobs/runner.ts` (`rate-limits` job) | security-rate-limit › "stores hashed subjects only, and the jobs sweep removes idle windows" | ✅ |
| Trusted client IP from ONE header named by `TRUST_PROXY`; validated, IPv6 grouped by /64; spoofed `X-Forwarded-For` ignored | `packages/auth/src/lib/client-ip.ts` | `packages/auth/src/lib/test/client-ip.test.ts`; security-rate-limit › "ignores a spoofed X-Forwarded-For" | ✅ |
| Sign-in: per-IP bucket AND per-account (failures only) bucket, separate keys | `packages/api/src/rate-limits.ts` | security-rate-limit › "locks the attacked ACCOUNT only…", "locks the attacking IP only…" | ✅ |
| Sign-up per IP; reset + verification resend per IP and per email (same 429 for known/unknown); 2FA codes per IP and per pending sign-in; password checks per session | `rate-limits.ts` | security-rate-limit › "caps reset requests per email, with the same answer for known and unknown emails" | 🟡 sign-up / 2FA / password buckets have no dedicated test |
| Public catalogue reads per IP (300/min); writes per verified session (120/min) AND per IP (300/min); uploads per verified session (30/10 min) AND per IP (60/10 min); identities come from HMAC-verified Better Auth cookies (`lib/signed-cookie.ts`), never raw cookie values | `rate-limits.ts` | security-rate-limit › "ignores forged session cookies…", "uses one bounded shared bucket…", "puts requests without the trusted header in that shared bucket"; signed-cookie.test.ts; security-auth › "recognises a real Better Auth session cookie…" | ✅ |
| Server-rendered search (bypasses the API) per IP | `apps/web/src/modules/experiences/lib/data.ts` | — | 🟡 no test (shares the tested limiter) |
| Contact form 5/h per account or trusted IP | `packages/api/src/lib/contact.ts` (shared limiter), `apps/web/src/modules/pages/contact/actions.ts` (`getClientIp`) | contact-allowance.integration.test.ts | ✅ |
| Data export 3/day per account | `modules/user/router.ts` | security-account-admin › "returns only the caller's own data, after the password, three times a day" | ✅ |
| 429 with `Retry-After` and translated message | `rate-limits.ts` (`tooManyRequests`, `rateLimited`) | security-rate-limit › "answers 429 with Retry-After and a translated message" | ✅ |
| No double limiting: Better Auth's own limiter is off | `packages/auth/src/server.ts` (`rateLimit.enabled: false`) | covered by the sign-in tests (only our buckets answer 429) | ✅ |
| Exponential backoff after repeated failures (on top of the fixed per-IP and per-email windows), per email AND client source (trusted IP, or the shared fallback bucket): from the 10th consecutive failure the lock for that source grows 15 min → 30 min → 1 h … 24 h, so an attacker who knows an email locks only their own source, never the owner on another network; when a lock runs out exactly one trial is admitted (atomic compare-and-set; parallel requests stay locked); a success resets it; forgotten after 48 h quiet; same 429 for known and unknown emails | `packages/api/src/lib/sign-in-backoff.ts` (reuses the `rate_limit` table), `rate-limits.ts` | security-sign-in-backoff (6 tests: lock schedule, growth with identical answers for known/unknown emails, owner on another IP still signs in, one trial under a parallel burst, reset on success, 48 h memory) | ✅ backoff. 📝 CAPTCHA not built. The fixed per-email window (10 failures / 15 min, any IP) still lets anyone cool an account down for 15 min at a time — unchanged, owner decision |

## Authentication and sessions

| Control | Where | Test | Status |
| --- | --- | --- | --- |
| Cookies HttpOnly + SameSite=Lax; Secure + `__Secure-` prefix in production | Better Auth defaults + `useSecureCookies` | security-auth › "is HttpOnly and SameSite=Lax (Secure is added in production)" | 🟡 Secure flag only asserted by config (tests run on http) |
| Password change revokes every other session (client cannot opt out) | `server.ts` before-hook on `/change-password` | security-auth › "signs out every OTHER session on a password change…" | ✅ |
| Password reset revokes every session | `revokeSessionsOnPasswordReset` | security-auth › "signs out every session on a password reset" | ✅ |
| Sign-in from a browser still holding a revoked/expired session cookie works on the first try (the anonymous plugin's after-hook used to read the dead cookie and wipe the NEW session cookie); only the dead session TOKEN is dropped from the request, and only when no live session row matches (DB read), so revoked stays revoked and Better Auth still expires stale `session_data` chunks | `packages/auth/src/lib/dead-session-cookie.ts`, `server.ts` before-hook | security-dead-session-cookie (6 tests: email sign-in after "sign out other devices", stale multi-chunk cache expired, old token stays dead, password reset → sign-in, verify-email auto sign-in, TOTP sign-in) | ✅ email / reset / verify-email / 2FA. 🟡 social callback and passkey covered by the same path matcher, not tested end to end. 📝 The anonymous plugin's own `/sign-in/social` before-hook still sees the original cookie (Better Auth applies header overrides after all before-hooks); harmless while `/sign-in/anonymous` is refused (no anonymous users exist) — revisit if it is enabled |
| Enumeration-safe sign-in, reset, resend, sign-up | Better Auth + R67 register wire change | security-auth › "no account enumeration" (3 tests); foundation › "does not reveal whether an email is already registered" | ✅ |
| Password policy 8–128 chars | `emailAndPassword.minPasswordLength/maxPasswordLength` | security-auth › "rejects passwords shorter than 8 characters" | ✅ |
| Breached-password check (HIBP, k-anonymity), env switch, off in tests | `haveIBeenPwned` plugin, `PASSWORD_BREACH_CHECK` | security-breached-password (3 tests, API stubbed) | ✅ |
| Email verification required; money/social writes need a verified email | `requireEmailVerification`, `requireVerified` | foundation › "refuses sign-in until the email is verified"; bookings-checkout › "refuses unverified and banned users" | ✅ |
| Fresh DB session read on every guard (no 5-min cookie cache for access decisions) | `requireUser`, `apps/web/src/lib/auth/guards.ts` | admin-guards › "deny a demoted admin even while the cookie cache still says ADMIN" | ✅ |
| Session IP not taken from a spoofable header | `advanced.ipAddress` from `TRUST_PROXY` | — | 🟡 config only |
| Secret hygiene: `BETTER_AUTH_SECRET` required | `packages/auth/src/env.ts` | — | 🟡 required by env validation; no minimum length / placeholder blocklist like the old app |

## Admin (#70)

| Control | Where | Test | Status |
| --- | --- | --- | --- |
| Admin access needs two-factor enrolled AND a session that passed it (`session_mfa`, migration `0025_security_session_mfa`, written by the Better Auth after-hook for TOTP / backup code / passkey / trusted-device sign-ins); a session opened before enrolment is refused | `requireAdminSecurity`, `lib/admin-security.ts`, `packages/auth/src/lib/second-factor.ts` | security-account-admin › "refuses an admin without two-factor on every admin API"; security-admin-mfa › "keeps a session opened BEFORE enrolment out…" (real enable + TOTP flow) | ✅ |
| `/admin` pages redirect a non-enrolled admin to Account › Security (with a notice) | `requireAdmin` in `apps/web/src/lib/auth/guards.ts`, admin layout, security page | Browser walk (below) | ✅ (manual artefact) |
| Admin session cut after 12 h (absolute, however often refreshed) | `requireAdminSecurity`, `requireAdmin` | security-account-admin › "admits an enrolled admin, but ends an admin session after 12 hours" | ✅ |
| Re-auth (sign-in in the last 15 min) for role change, payout approval, IBAN reveal, admin account deletion | `requireRecentSignIn` | security-account-admin › "requires a recent sign-in for role grants, payout approval and IBAN reveal" | ✅ |
| Every admin mutation writes an audit row in the same transaction | `modules/moderation/audit.ts#writeAudit` | moderation-* tests (each mutation asserts one audit row); admin-guards › ban/unban/delete linked account | ✅ |
| Audit IP from the trusted header only | `getActor` (moderation + admin users) | — | 🟡 config only |
| Better Auth admin plugin: unaudited mutations refused; its reads (`/api/auth/admin/*`) behind the same ADMIN + second-factor session + 12 h gate | `DISABLED_PATH_PREFIXES` (`packages/auth/src/lib/disabled-paths.ts`), `modules/auth/router.ts` | admin-guards › "refuse the direct Better Auth ban and hard-delete paths"; security-admin-mfa (list-users 401 for a pre-enrolment session, 200 after TOTP; 401 signed out) | ✅ |
| Disabled kit sign-in endpoints (magic link, email OTP, anonymous) refused with 404: no session, no email, no user/verification row; the login page offers password only | `DISABLED_PATH_PREFIXES` (`packages/auth/src/lib/disabled-paths.ts`), `server.ts` before-hook | security-disabled-sign-in (5 endpoints; fails if a prefix is removed); e2e `auth.sign-in` › "login page offers no magic-link or email-OTP option" (in `test:e2e:journeys`) | ✅ |
| 2FA via social sign-in | Social sign-in does not pass a second factor, so it never gets a `session_mfa` row: an admin signing in with Google/Apple cannot open the admin area | security-admin-mfa (only TOTP-verified sessions pass) | ✅ |
| Trusted-device skip of TOTP | `trustDeviceMaxAge` 7 days | — | 🟡 shortened from 30 days; still skips TOTP on that device |
| Dev admin | Seeded admin must enrol: sign in, Account › Security › Two-factor › enable with any TOTP app (scan the QR), then `/admin` opens. Production is not weakened. | — | ✅ (documented) |

## Authorization and data exposure (carried from v2 feature work)

| Control | Where | Test | Status |
| --- | --- | --- | --- |
| Role checks (`requireRole`), admins cannot moderate admins / themselves | `middleware.ts`, moderation services | moderation-access, moderation-listings-users › "admins cannot be suspended through the ban route…" | ✅ |
| Object-level access: someone else's booking / listing / thread / post is 404 | feature services | bookings-lifecycle › "another user cannot read, cancel or amend someone else's booking"; host-listings › "answers 404 for another host's listing, session and booking"; messages-threads › "answers 404 for a stranger on every thread route…"; communities-posts › "lets only the author edit, and answers 404 to everyone else" | ✅ |
| Public serializers without private data | `lib/*` serializers | experiences › "keeps emails and account fields out of every payload"; engagement-reports-profile › "exposes no email, phone, role or account state" | ✅ |
| Same 404 for unknown, suspended and deleted accounts | profile service | engagement-reports-profile › "answers 404 for unknown, suspended and deleted accounts alike" | ✅ |
| Idempotent checkout, provider-confirmed payment only, signed webhooks | `modules/bookings`, `modules/payments` | bookings-checkout › "replays an idempotent retry…", "rejects forged and unsigned webhooks", "confirms from a verified webhook exactly once…" | ✅ |
| No card data on our servers (hosted checkout) | `packages/payments/src/providers/moyasar.ts` | `packages/payments/src/test/providers.test.ts` | ✅ |
| IBAN encrypted, masked label only, reveal audited and claimer-only | `modules/payouts`, `moderation/payout-reveal.ts` | host-account › "validates Saudi IBANs and only ever returns a masked label"; host-payouts › "freezes the IBAN on the request and reveals it only to the claimer, audited"; payout-crypto.test.ts | ✅ |
| Uploads: magic bytes, EXIF/GPS stripped, re-encoded, owner recorded, first-party keys only | `modules/uploads` | host-uploads › "strips EXIF and GPS, re-encodes to WebP and records the owner"; host-listings (remote `https://evil.example/x.png` image refused) | ✅ |
| S3 driver (production storage): presigned PUT binds content-type + content-length; get / missing → null / idempotent delete / avatar delete; S3 errors AND an unreachable bucket → translated 502 (was a raw `fetch failed` 500); generated keys only | `modules/uploads/storage.ts` + kit `@workspace/storage` | storage-s3.test.ts (7 tests, in-process fake S3 that verifies SigV4 presigned signatures and expiry) | ✅ |
| Image optimizer refuses foreign hosts; patched Next.js (#63) | `next.config.ts` (`remotePatterns: []`), next 16.4.6 | Production smoke: `/_next/image?url=https://example.com/a.png&w=64&q=75` → 400 (below); `pnpm audit:prod` | ✅ |
| Per-user API responses `Cache-Control: no-store` | `requireUser` | — | 🟡 set centrally, no dedicated test |
| Cron / jobs secret, fails closed | `modules/jobs/auth.ts` | jobs-auth.test.ts (4 tests); bookings-lifecycle › "is reachable only with the cron secret" | ✅ |
| Seed refuses production / non-`vybe*` / non-localhost (both seed steps: data and photos) | `packages/db/src/scripts/seed/guard.ts` (`@workspace/db/seed-guard`) | seed-guard.test.ts (7 tests: opt-in, production, missing URL, names, hosts, the CI override) | ✅ |

## Privacy (#51, PDPL basics)

| Control | Where | Test | Status |
| --- | --- | --- | --- |
| Checkout vs. deletion: checkout locks guest + host rows (FOR SHARE, id order) before the slot and refuses a deleted / suspended account; deletion locks the row FOR UPDATE | `modules/bookings/accounts.ts`, `checkout.ts` | security-deletion-races › "refuses a checkout for a deleted guest or on a deleted host's listing", "never leaves a live booking on a tombstoned host when both race" | ✅ |
| Account deletion = tombstone (no hard delete); re-auth (password, or a sign-in < 15 min for passwordless accounts) | `packages/api/src/modules/user/{deletion,reauth}.ts`, `POST /api/user/deletion` | security-account-admin › "needs the password, then anonymises the account in one go and keeps the history" | ✅ |
| Blocked with translated reasons while upcoming bookings (guest or host), pending payouts, a balance, or uncredited earnings (ended-but-not-completed or completed-but-not-credited hosted bookings) exist; admins must be demoted first | `getDeletionBlockers`, `GET /api/user/deletion` | security-account-admin › "is blocked, with reasons…"; security-deletion-races › "blocks while an ended booking is not completed or a completed one is not credited" | ✅ |
| One transaction: name/email/photo/bio/city cleared, host phone, IBAN, wishlist, blocks, notifications, queued mail, 2FA, passkeys, accounts and sessions removed; listings archived; their uploads queued through `upload_object_deletion` | `deletion.ts#tombstone` | same test (asserts each table) | ✅ |
| Booking, payment, payout and review rows kept (RESTRICT FKs); review author shown as the neutral label | schema + `publicName` / `authorDeletedAt` | same test (rows remain) | ✅ |
| Admin deletion from the user page, audited | `POST /api/moderation/users/:id/delete`, `modules/moderation/users/user-actions.tsx` | security-account-admin › "lets an admin delete a user from the user page, with an audit row" | ✅ |
| Data export (own profile, host profile, bookings as guest, bookings on own listings without guest details, reviews, messages sent, community posts and comments, wishlist), re-auth, 3/day | `modules/user/export.ts`, `POST /api/user/export`, Account › Download my data | security-account-admin › "returns only the caller's own data…"; security-deletion-races › "includes hosted bookings (no guest details)…" | ✅ |
| Bodies of messages the user sent stay in the other person's thread | — | — | 📝 kept for the recipient (their conversation history); decide whether to redact on deletion |
| Avatar object in storage | the current avatar key is queued in `upload_object_deletion` in the tombstone transaction and removed after commit (the sweep retries); a replaced or removed avatar is queued by the `user_avatar_replaced_trigger` (migration `0031_user_avatar_replaced`) in the same transaction as the change, so no old avatar is left when the account goes | security-deletion-races › "queues the current avatar object for removal"; security-avatar-cleanup › "queues the previous avatar when the user replaces or removes it, and the sweep deletes it", "leaves no old avatar behind when the account is deleted later" | ✅ |
| Payout destination snapshots of past payouts | `payout_destination_snapshot` | — | 📝 kept with the payout record (financial retention); decide retention period |
| Help / privacy copy points to Account settings | `help.json`, privacy policy MDX (ar + en), trust page | i18n parity check | ✅ |
| No analytics before consent | `vybe_consent` cookie (`apps/web/src/modules/pages/consent`, PR #94) | PR #94 tests | ✅ (PR #94) |

## Dependencies

| Control | Where | Test | Status |
| --- | --- | --- | --- |
| `pnpm audit --prod --audit-level high` in the gate and CI | root `package.json` (`audit:prod`), `.github/workflows/tests.yml` | the job itself | ✅ 0 high / 0 critical; 3 mobile-only highs ignored with reasons (`docs/security/advisories.md`) |

## Open items and owner decisions

- 📝 **Suspending a listing with upcoming CONFIRMED bookings** (`packages/api/src/modules/moderation/listings.ts`, the
  suspend decision): nothing cancels or refunds those bookings today. Not built in this pass — owner to decide the
  policy (auto-cancel + full refund, or keep and contact guests).
- 🟡 CAPTCHA for repeated sign-in failures not built (exponential backoff is, see Rate limiting).
- 🟡 A trusted device (7 days) skips the TOTP prompt and still counts as a second factor for the admin area.
- ❌ Realtime revocation: v2 messages are HTTP (no sockets), so the old socket-revocation finding does not apply; if a
  realtime channel is added it must re-check the session on every event.
- 🟡 Session cookie cache (5 min) means a revoked session can still *display* as signed in for up to 5 minutes; every
  access decision reads the database, so it cannot act.

## Browser walk (production build, `NODE_ENV=test pnpm --filter web start`, port 3202, 2026-11-29)

- Headers on `/`: CSP with a fresh nonce, `frame-ancestors 'none'`, nosniff, Referrer-Policy, X-Frame-Options DENY,
  Permissions-Policy, COOP; `/_next/image?url=https://example.com/a.png&w=64&q=75` → **400**.
- Pages walked with zero CSP violations in the console: home (ar + en), search, listing detail, checkout (guest count
  changes = client JS runs), messages, host listing wizard, account settings (ar + en), admin overview, admin user page.
  Every inline script carried the nonce (77/77); the theme script ran.
- Found and fixed during the walk: `upgrade-insecure-requests` broke every client fetch on a local http build; it is now
  sent only when `NEXT_PUBLIC_URL` is https.
- Admin 2FA: the seeded admin got 403 `adminTwoFactorRequired` from the API and `/admin` redirected to Account ›
  Security with the notice; after enrolling TOTP (QR + code + recovery codes) `/admin` opened.
- Deletion: admin deleted a seeded member from the user page (tombstone shown, `user.delete` audit row); a member
  deleted their own account in Arabic (password dialog → signed out → old credentials refused with 401). The guest with
  an upcoming booking saw the translated blocker instead of the button. Export: wrong password → 403 translated,
  right password → JSON attachment with the guest's own data.
