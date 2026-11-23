# ROADMAP

VYBE — social experiences marketplace (Airbnb-Experiences model): **Discover · Connect · Book · Earn · Manage**.
Next.js 16 SPA over hash routes + REST APIs; Prisma/SQLite; shadcn/ui + Tailwind 4 design system
(tokens in `globals.css`, component rules in `.agents/skills/shadcn/SKILL.md`).

Status detail → `BACKLOG.md`; shipped history → `CHANGELOG.md`. Design QA baseline: light+dark,
desktop+mobile all browser-verified each round.

## Now

1. **R13 wave (this release)** — autonomous repair & verification wave under standing
   authorization: fresh discovery + two read-only specialist audits re-confirming R12;
   then security hardening (proxy 411 chunked-body guard, .env 0600, host role-gate
   alignment), the chat service emit-on-connect race fix with a new 8-test socket suite,
   UX correctness (ProfileView stats/listings error states, MessagesView thread-open
   jump), admin report target navigation (REVIEW/POST/EXPERIENCE), robots.ts metadata
   route, fully-eager hero collage, jobs/seed emoji sweep, true-PNG icon, dead
   dependency/component removal, avatar palette single-sourcing, docs route-count fix,
   [DS-2b] lint guard extension. Independently reviewed (see TASKS.md Phase 3).
2. **R12 wave (previous release)** — audit-driven production-readiness pass: four
   specialist audits (0 P0 security findings) remediated across marketing (hero CTAs,
   how-it-works, image category/city tiles, FAQ, honest stats, 18 generated brand
   assets), SEO (sitemap, JSON-LD, metadata template/canonical/OG/Twitter, icon set +
   manifest), security/reliability (headers, process shutdown, chat hardening, Report
   indexes, moderation retry), UX completeness (booking cancel affordance, loading
   skeletons, posts report/delete, community deep-links, post-register welcome +
   consent, mobile fix batch), copy governance (em/en dash purge, honest payout copy),
   perf (app-wide zustand selectorization) and dead-code removal. Independently
   reviewed (APPROVED).
3. **Owner decisions** needed to unlock the blocked items below.

## Next

- [R12-b remainder] USER-report target navigation — needs a public-profile surface
  (see BACKLOG).
- Register 409 enumeration — blocked on the email-verification product decision.
- Platform re-publish of `vybe.space-z.ai` — blocked on platform-side action (app ready;
  fresh-clone build verified end-to-end locally).
- Production build remains unverifiable in this sandbox (system constraint); the
  `bun run build`/`bun run start` contract is documented in README and was validated
  end-to-end in Round 8.

## Later (accepted trade-offs — revisit when scaling)

- Shared state store (rate limits, presence) before horizontal scaling.
- Postgres + FTS path (SQLite single-writer, LIKE scans).
- RTL/i18n tiers 2–3; real payments (Stripe), first-party image storage, SMTP, error tracking.
- Search UX: server-side facet counts + recent-searches persistence (Command search shipped
  without them deliberately — keep first-run simple).
