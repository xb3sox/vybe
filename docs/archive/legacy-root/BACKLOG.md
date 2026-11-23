# BACKLOG — live task ledger

Statuses: Implemented · Identified · Blocked · Deferred · N/A. IDs reference `AUDIT-REPORT.md`.

## Implemented (verified by gates)

- [R5] Full audit fixes — security, RBAC, money, tests (see AUDIT-REPORT §2).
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

## Blocked


- Published domain 500 — platform edge re-registration; not an app defect.
- Register 409 enumeration — needs the email-verification product decision.

## Deferred (accepted, documented in README)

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
  R13; a clean re-run was fully green).
- [R13 nit] MessagesView thread-open jump can be consumed by a peer-typing flip that
  arrives before the first messages render (minor UX edge, not a correctness bug —
  independent review).
- [DS-5] Mobile bottom stacking contract (documentation note, kept): the experience booking
  bar assumes MobileTabBar h-14 with `pb-safe` INSIDE (footprint exactly 56px). If
  `viewportFit: "cover"` is ever added to the viewport meta, switch the bar to `bottom-14`
  (today's `calc(3.5rem+env)` would float). No viewportFit change shipped in R13.
