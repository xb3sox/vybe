# Performance and Accessibility Audit (2026-11-29)

Target: http://localhost:3000 (Next.js 16 dev server, Turbopack). Branch `audit/2026-11-29`. No source was changed.

**Caveat: all numbers are DEV-MODE and pessimistic.** The dev server serves unminified, HMR-instrumented chunks (8.7 MB decoded JS on home), compiles routes on demand, and has no production image or HTTP cache. Treat the JS weights and LCP as upper bounds. Layout, request-count, a11y and code-structure findings do not depend on dev mode. Re-run against `next build && next start` before setting hard gates.

Tools: chrome-devtools MCP (`lighthouse_audit` returns Accessibility, Best Practices and SEO only, with no Performance category; performance came from `performance_start_trace`), axe-core 4.x from `node_modules`, Resource/LCP/Layout-shift PerformanceObservers, and source reading.

## 1. Metrics

| Metric | Value | Notes |
|---|---|---|
| Lighthouse a11y, home, mobile / desktop | 96 / 96 | one failure: color-contrast (6-7 nodes) |
| Lighthouse a11y, experience page, mobile / desktop | 96 / 91 | desktop adds aria-valid-attr-value and label-content-name-mismatch |
| Lighthouse Best Practices (all four runs) | 92 | `errors-in-console` and `inspector-issues` fail (CSP inline-script block, 404 images) |
| Lighthouse SEO (all four runs) | 100 | |
| Lighthouse "Agentic Browsing", experience, desktop | 49 | `agent-accessibility-tree` (the dangling aria-controls) and CLS 0.054 |
| LCP, home, desktop, no throttle (trace) | 6269 ms | TTFB 470 ms, render delay 5799 ms |
| LCP, home, mobile (390x844, 4x CPU, Fast 4G) | 4882 ms | TTFB 1282 ms, render delay 3600 ms |
| LCP in-page observer, home, desktop | 7988 ms | second cold load |
| LCP element | `<img>` of the first experience card ("Dunes at Dusk") | `loading="lazy"`, no fetchpriority, `_next/image?w=640` |
| CLS, home | 0.00 (both traces) | |
| CLS, experience page, Lighthouse desktop | 0.054 | below the 0.1 limit, but a real shift |
| TTFB (document) | 470 ms desktop, 1282 ms mobile-throttled | `force-dynamic` document, 14.9 KB transfer, 51.7 KB decoded |
| Document-to-load | DCL 945 ms, load 2839 ms | |
| JS on first load | 40 files, 1.36 MB transferred, 8.71 MB decoded | dev only; not a production figure |
| CSS | 3 files, 45.8 KB transferred, 323 KB decoded | |
| Fonts | Inter Variable + Space Grotesk Variable (self-hosted woff2, `display: swap`), 98.9 KB decoded | plus the Next dev overlay Geist font (dev only) |
| API calls on first load | 16 `/api/*` XHR entries, about 50 KB | see section 3 |
| Image requests | 14 `_next/image` + 8 raw `<img>` | 7 images return 404 from the optimizer (dead seed CDN URLs) |
| Image formats and sizes | JPEG source, 475px wide; displayed 260-395 px; `w=640` and `w=1080` variants fetched | one image is served at 1080, 1920 and 3840 widths (see P1-3) |
| DOM nodes, home | 1608 | |
| axe, wcag2a/aa/21aa/22aa/best-practice, guest, 8 hash routes | 0 serious on `/`, 1 critical on 7 routes | see section 4 |
| axe, signed-in guest (trips, wishlist, messages, profile, communities) | 1 critical each (aria-valid-attr-value); +1 moderate heading-order on communities | |
| axe, host dashboard (maya) | 1 critical, 1 serious (aria-progressbar-name) | |
| axe, admin | 0 on the guest-visible shell | admin content not exercised (needs admin login) |
| Polling | notifications 25 s, unread-messages 25 s (visibility-gated); chat 8 s (when connected) | |

Not measured: a real production build, INP (no real interaction trace), the experience-page performance trace, and the admin dashboard after login. N+1 queries were looked for with grep only (no `await` inside loops found in `src/app/api/**`); a full per-route Prisma query log was not captured.

## 2. Code-side causes

- Rendering model: `src/app/layout.tsx:21` sets `export const dynamic = "force-dynamic"` (needed for the per-request CSP nonce, see the comment at lines 9-20). The home route is a client SPA shell: `src/app/page.tsx` renders `VybeApp` and `MissionControlGate` and nothing server-rendered. All content appears only after hydration, then client fetches. That is why LCP is almost entirely "render delay" (3.6-5.8 s) and not TTFB.
- Code splitting is partly in place: `HostDashboard` (4538 lines), `AdminDashboard` (4486 lines) and `MessagesView` (1504 lines) are `next/dynamic` with `ssr:false` and skeletons (`VybeApp.tsx:36-100`). The remaining views are statically imported in `VybeApp.tsx:19-24` (`ExperienceView` 1313, `TripsView` 1052, `CommunitiesView` 1889, `ProfileView` 1472, `WishlistView`), plus `AuthModal` (827 lines), `BookingModal` (1170 lines), `LegalDialogs` and `HelpDialog` (`VybeApp.tsx:14-17`). Guests landing on `#/` ship all of them. The Network list confirms `AuthModal`, `BookingModal`, `views` and `framer-motion` and `yet-another-react-lightbox` load up front.
- Client waterfall on Discover: `DiscoverView.tsx:123` (`/api/meta`), `:228` and `:261` (two `/api/experiences` rail queries), `:278` (`/api/reviews/recent`), then the listing query (`/api/experiences?...page=1`). `Footer.tsx:40` fetches `/api/meta` again. Home showed `/api/meta` 4 times and the two rail queries twice. Part of that is React StrictMode double-invoking effects in dev (`reactStrictMode: true`), but the footer and discover duplicates are real.
- Images: `ExperienceCard.tsx:109` calls `VybeImage` without `priority`; `bits.tsx:193-262` forwards `priority` but no caller sets it on the first row, so the LCP image is `loading="lazy"`. `next.config.ts` `remotePatterns: [{protocol:"https", hostname:"**"}]` lets the optimizer fetch any host. Seed images come from `z-cdn.chatglm.cn`; 7 of 15 are dead or blocked, so each triggers an optimizer 404, then a second raw-URL request (`bits.tsx:237-248`, fallback stage) that browsers block (ORB). The source images are only 475px wide, so `w=1080+` variants upscale without benefit.
- Polling: `Navbar.tsx:82` and `Navbar.tsx:741` (25 s, skip when hidden); `MessagesView.tsx:557` (8 s while a conversation is open, not visibility-gated there). Admin dashboard uses a 30 s clock tick (`AdminDashboard.tsx:748`) and another interval at `:1122`.
- DB indexes: `prisma/schema.prisma` is well indexed for the listing paths (Experience: status+city, status+category, status+featured+popularity, status+rating, status+priceCents, status+createdAt; Availability: status+startAt; Booking: guest/host+status). Gaps worth checking: `Favorite` and `CommunityMembership` have composite uniques but no standalone `userId` index shown (line 256-263, 348-361); `Message` has `(conversationId, createdAt)` only, so unread counts per user may scan. No N+1 loops found by grep.
- CSP: the console shows "Executing inline script violates CSP ... nonce ... 'strict-dynamic'" on every load (hash `sha256-HugGj5oR...`). Most likely the Next dev overlay or the theme-provider inline script; not confirmed. It fails the Lighthouse `errors-in-console` audit in dev. Check in a production build.
- Reduced motion: handled. `MotionConfig` is used in `VybeApp.tsx` and `globals.css:381` and `:512` have `prefers-reduced-motion` blocks; cards use `motion-reduce:transition-none`.

## 3. Findings

### P0

**P0-1. LCP image is lazy-loaded and only discovered after a client fetch chain.** LCP element is the first card image with `loading="lazy"`, `fetchpriority` unset, 4.9-6.3 s in dev (render delay 3.6-5.8 s).
Evidence: `src/components/vybe/ExperienceCard.tsx:109` (no `priority`), `src/components/vybe/bits.tsx:193`, `src/app/page.tsx` (no server data), `DiscoverView.tsx:123-278`.
Fix: pass `priority` (and `fetchPriority="high"`) for the first row of cards or the hero image; add `<link rel="preload">` for it. Better: have `page.tsx` fetch the first rail server-side and pass it as props so the LCP image is in the initial HTML. Fire the Discover requests in parallel from one `Promise.all`, or one `/api/home` endpoint.

**P0-2. Invalid ARIA reference on every route: `aria-controls` points at an element that does not exist (axe critical).**
Evidence: `input#radix-_r_1m_[role=combobox]` with `aria-controls="radix-_r_1k_"` and `aria-expanded="true"`, present on all 8 routes, signed in and out (also host: `#radix-_r_2_`). On trips: also `#radix-_r_1p_-trigger-upcoming` controlling a non-mounted tab panel. Source: `Navbar.tsx:15` imports `Command`/`CommandInput`; the search palette is rendered with the list unmounted while `aria-expanded` is true.
Fix: mount `CommandList` whenever the combobox input is rendered, or render the input only while the popover is open and set `aria-expanded` from real state. For Radix Tabs, use `forceMount` on inactive `TabsContent` or accept and add `aria-controls` only when the panel exists. This is also what drops Lighthouse "Agentic Browsing" to 49.

### P1

**P1-1. Brand `--primary` white-on-flame fails AA for normal text.** `#ffffff` on `#ff5a30` = 3.11:1 (needs 4.5:1; passes only for large or bold 18.66px+ text). `globals.css:95-96` sets `--primary: #ff5a30` with `--primary-foreground: #ffffff`, so every default `Button` (text-sm) and `bg-flame-gradient ... text-white` badge (`bits.tsx:119`, 11px) is below AA. Dark text on flame is 6.11:1.
Fix: set `--primary-foreground` to `#131009` (6.11:1) or darken the fill to `--flame-deep #b92c07` for text-bearing surfaces; keep `#ff5a30` for icons and decoration.

**P1-2. Category chips fail contrast (axe serious; 6-7 nodes per page).** Adventure `#1f7a56` on `#e6eee5` = 4.45:1 and Wellness `#0e7c62` on `#e6f2e8` = 4.47:1, both 11px normal weight (`bits.tsx:81`, `:105`, `:395` color-mix 10% tint).
Fix: darken `--cat-adventure-strong` to about `#1b7050` and `--cat-wellness-strong` to about `#0b7058` (or reduce the tint to 6%). Verify all 8 `-strong` tokens against their tinted backgrounds, and in dark mode.

**P1-3. Brand-color contrast on page backgrounds.** Flame `#ff5a30` on `#faf6f0` = 2.89:1 (fails 4.5:1 text and 3:1 non-text); volt `#d6f94c` on `#faf6f0` = 1.11:1 (invisible; unusable as text, border, focus ring or icon on light). On dark `#131009`: flame 6.11:1, volt 15.84:1 (both pass). 12 `text-flame` usages exist (`grep text-flame`).
Fix: on light use `--flame-deep #b92c07` for text and links; never use volt as a foreground or focus color on light surfaces; ensure focus rings reach 3:1 on both themes.

**P1-4. Heavy initial JS for guests and no per-route budget.** All main views, `AuthModal`, `BookingModal`, `framer-motion` and the lightbox are in the entry graph (`VybeApp.tsx:14-24`; 40 chunks in dev).
Fix: `next/dynamic` for `AuthModal`, `BookingModal`, `LegalDialogs`, `HelpDialog` (load on open) and for `ExperienceView`, `TripsView`, `CommunitiesView`, `ProfileView`, `WishlistView` (route-gated); lazy-load `yet-another-react-lightbox` on first photo click. Measure real sizes with `next build` plus `@next/bundle-analyzer`.

**P1-5. Image pipeline wastes requests on dead and tiny sources.** 7 of 15 seed images 404 through `_next/image`, then a raw retry also fails (ORB). One image is requested at w=640, 1080, 1920 and 3840 although its source is 475px (it is the lightbox/hero path with no `sizes` cap), and `remotePatterns` allows any https host (`next.config.ts`).
Fix: replace the dead seed URLs with first-party `/img/*` (already immutable-cached in `next.config.ts`); set `images.deviceSizes` and `imageSizes` lower; add a size ceiling for lightbox slides; stop the second (raw) retry when the optimizer status is 404 (`bits.tsx:237-248`); add `formats: ["image/avif","image/webp"]`; reconsider `hostname: "**"` (cost and SSRF-adjacent exposure) by moving uploads to first-party storage as the existing comment plans.

**P1-6. Duplicate and chained API calls on first load.** `/api/meta` is requested by `DiscoverView.tsx:123` and `Footer.tsx:40` (4 requests observed in dev); the two rail `/api/experiences` queries (`:228`, `:261`) differ only by `limit` (10 vs 8) with the same sort and date window.
Fix: one shared client cache (SWR or a store-level `meta` slice) or a single server-fetched payload; derive both rails from one query.

**P1-7. Form control and landmark naming issues on the experience page.** `button[aria-label="Show all 4 photos"]` has visible text "+1 more" that is not part of its accessible name (WCAG 2.5.3 label-in-name, `ExperienceView.tsx:674`).
Fix: `aria-label` should begin with the visible text, for example "+1 more, show all 4 photos".

### P2

**P2-1. Heading order skips on Communities, Trips, Wishlist, Messages and Host (axe moderate).** `article ... h3` and `div:nth-child(1) > h3` appear before any `h2`. Fix: use `h2` for card and section titles or add the missing parent heading.

**P2-2. Host dashboard progress bar has no accessible name (axe serious).** `HostDashboard.tsx:972` renders `<Progress value={progress} .../>` without `aria-label`. Fix: pass `aria-label` (for example "Listing completeness") or `aria-labelledby`.

**P2-3. CLS 0.054 on the experience page (Lighthouse desktop).** Likely the gallery or booking widget swapping in after data. Fix: reserve dimensions with `aspect-ratio` skeletons matching the loaded layout (the same approach already applied to the dashboard skeletons, R37).

**P2-4. Sub-12px text everywhere.** 89 occurrences of `text-[9px]/[10px]/[11px]`. Not an AA failure by itself (no minimum size in 1.4.x), but it magnifies every contrast failure and fails 1.4.4 comfort at 200% zoom on mobile. Fix: raise the floor to 12px for body-bearing chips.

**P2-5. Chat polling every 8 s without visibility gating.** `MessagesView.tsx:557`. Navbar polls skip when `document.hidden`; this one does not. Fix: add the same guard and a visibilitychange catch-up; prefer the socket when connected.

**P2-6. CSP console error and 404 noise lowers Best Practices to 92.** Fix the cause in a production build; confirm it disappears; replace dead image URLs (P1-5).

**P2-7. Possible index gaps.** Check `EXPLAIN` for the unread-message count query (Message has only `(conversationId, createdAt)`) and per-user `Favorite` listing. Add `@@index([userId, createdAt])` on `Favorite` if the wishlist query sorts by recency.

### What was verified as OK

- Auth modal: opens with focus moved into the first input, `role=dialog` with `aria-labelledby`, Escape closes it, and focus returns to the opener. A one-step Tab from the first field went to a button reported as outside the dialog; this may be a measurement artifact (a second "Sign in" button), so a full Tab-cycle through all 12 controls is still to be walked by hand.
- Landmarks present: `header`, `nav` ("Main navigation", "Mobile navigation"), `main` (aria-label updates per view), `footer`; `lang="en"`; one `h1` on Discover; a skip-link-like element is present.
- Reduced-motion media queries and `motion-reduce:` utilities exist.
- Image alt text is present on cards (alt equals the title); failed images expose "photo unavailable".
- Booking flow: not fully keyboard-walked end to end in this pass (no available slot was driven to payment). `BookingModal.tsx` (1170 lines) and `BookingWidget.tsx` need a manual pass for focus order, error announcement (`aria-live`), and date-picker keyboard support.

## 4. Budgets for v2

| Area | Budget |
|---|---|
| LCP, home, mobile (Slow 4G, 4x CPU, production build) | <= 2.5 s p75 (stretch 2.0 s) |
| LCP element | server-rendered `<img>` with `fetchpriority="high"`, not lazy |
| CLS, all routes | <= 0.05 (hard fail > 0.1) |
| INP | <= 200 ms p75 (stretch 150 ms); no long task > 100 ms during filter and booking interactions |
| TBT, home, mobile | <= 200 ms |
| JS, home route (gzip, first load) | <= 170 KB |
| JS, experience route | <= 220 KB (lightbox and booking lazy) |
| JS, trips, wishlist, communities, profile | <= 200 KB each; messages <= 240 KB (socket.io lazy) |
| JS, host and admin dashboards | <= 350 KB each, loaded only for those roles |
| Total transferred, home | <= 1.2 MB including images above the fold |
| API calls on first load, home | <= 4 (meta, home rails, reviews, session) with no duplicates |
| Images | AVIF/WebP, no upscaling beyond source width, zero 404s |
| Lighthouse (production build) | Performance >= 90 mobile / >= 95 desktop; Accessibility >= 98 (100 target); Best Practices >= 95; SEO 100 |
| axe (WCAG 2.2 AA + best-practice) | zero critical, zero serious, zero moderate on all 8 routes in guest, host and admin sessions |
| Contrast | all text >= 4.5:1, UI and focus >= 3:1 in both themes; volt never used on light backgrounds |
| Focus | every dialog traps, restores and labels focus; full keyboard walk of auth and booking is a CI e2e check |
| CI gate | add Lighthouse CI plus an axe Playwright pass to `bun run test`; fail on budget regression |
