# PROJECT — product vision, users, and requirements

What VYBE is FOR (product facts). How it is BUILT: `docs/ARCHITECTURE.md` · run: `README.md`
· priorities: `docs/ROADMAP.md` · verified progress: `docs/PROGRESS.md`.

## Vision

**VYBE — Never bored again.** A social experiences marketplace (Airbnb-Experiences model):
discover unforgettable experiences, book them with real-time slot availability, meet people
who get you, and earn by hosting your own. Communities and messaging turn one-off bookings
into a recurring social loop. Positioning: premium, editorial, human — not a classifieds grid.

## Users and roles

| Role | Goals | Primary surfaces |
| --- | --- | --- |
| Guest | discover, book, pay, review, wish-list, chat, join communities | Discover view, experience page, booking flow, trips, wishlist, messages |
| Host | list experiences, manage availability slots, track payouts, message guests | host dashboard, create-experience flow, payouts |
| Admin | moderate experiences/posts/reviews, resolve reports, manage payouts and users | admin dashboard |

Roles are enforced server-side (`requireUser` / `requireRole(...)`) — the UI hides, the API
is the authority. Demo accounts (dev-only) are listed in `README.md`.

## Functional scope (verified — shipped and gated)

- Discover: hero search, category/city rails, experience cards, map section, real social
  proof via `/api/reviews/recent` (zero-value stats hide — no fabricated numbers).
- Booking: real-time slot availability, idempotent checkout, integer-cents money, refunds.
- Communities: create/join, posts, moderation, icon-key system (no emoji in runtime data).
- Messaging: 1:1 threads + socket.io real-time chat (:3003 mini-service), unread badges.
- Payouts: host earnings ledger, admin payout management (simulated in-app ledger).
- Trust & safety: reports (experience/post/review/user), admin moderation queue, PII-free
  public serializers.
- Platform: SEO (sitemap/JSON-LD/metadata), PWA manifest, dark mode first-class, responsive
  desktop+mobile, reduced-motion support.

## Requirements and their sources

- Mandates and acceptance criteria per round: `docs/archive/rounds/` (e.g.
  `R17.md`).
- Engineering rules that bound every requirement: `docs/CONSTITUTION.md`.
- Open product decisions are NOT invented — unresolved items stay visible as BLOCKED work
  items (`docs/PROGRESS.md`) or ROADMAP open-items notes with owners/reasons.

## Non-goals (current, deliberate)

- Real payments (Stripe), first-party image storage, SMTP/email verification, production
  telemetry, horizontal-scale state (Redis), Postgres migration — accepted trade-offs with
  triggers, recorded in `docs/ARCHITECTURE.md` and `docs/ROADMAP.md` (Later).
- No LLM/agent features ship in the product today (prompt-injection controls marked N/A,
  constitution §5 — revisit if AI features land).
