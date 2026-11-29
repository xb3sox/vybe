# Copy + SEO + Marketing audit

Date: 2026-11-29 · Branch `audit/2026-11-29` · Scope: today's English-only SPA, with output aimed at the v2 server-rendered rebuild.
Method: source read (layout, sitemap, robots, marketing/*, Auth/Booking/Help/Legal/Footer/Navbar, views, mailer, reminders) plus live `curl` of `http://localhost:3000/`, `/sitemap.xml`, `/robots.txt`. Lighthouse / CWV were NOT run (dev server, Turbopack), so page-speed notes are signals only. Competitor claims are positioning judgments from general knowledge, not fresh research. No source changed.

## 1. Verdict

**Not launchable as a marketing site; strong raw material.** The copy is clean, honest and consistently human (no fabricated stats, real fee math from constants, good empty states). But there is effectively **one indexable URL**, **no Arabic/RTL**, **no email beyond verification**, **no analytics**, **no public trust/help/legal/host pages**, and the value proposition is generic ("experiences") rather than Gulf-specific and social-specific, which is the only real wedge against Airbnb Experiences, GetYourGuide, Webook and Platinumlist. The best asset is the social loop (small groups, communities, chat); the copy barely sells it.

Scores (1-5): Copy quality 3.5 · Voice consistency 3 · Trust copy 2.5 · SEO 1 · Marketing readiness 1.5 · Gulf/Arabic fit 1.

## 2. Findings

### P0 (blocks growth or damages trust)

**P0-1. Nothing below the homepage is crawlable; the sitemap lists URLs Google treats as one page.**
Evidence: `src/app/sitemap.ts` emits `/#/discover`, `/#/communities`, `/#/experience/{id}`; fragments are stripped by Google, so every entry canonicalises to `/`. `layout.tsx` hardcodes `alternates: { canonical: "/" }`. Live HTML of `/` has a `<title>` and JSON-LD but **zero `<h1>`** and none of the hero text (the whole UI is client-rendered; `grep "<h1"` returns 0). `document.title` is set client-side only (`ExperienceView.tsx:322`, `VybeApp.tsx:257`). Social crawlers (WhatsApp, X, iMessage) do not run JS, so every shared experience link previews the generic homepage card (`ExperienceView.tsx:586` copies `/#/experience/{id}`).
Fix: v2 real paths `/[locale]/experiences/[slug]` etc. (section 4b), server-rendered per-page `<title>`, `<h1>`, meta, canonical, OG, JSON-LD. Until then drop the `#/` entries from the sitemap (they are noise) and say so in the launch checklist.

**P0-2. Gulf-first and Arabic are absent from product, metadata and fonts.**
Evidence: `layout.tsx` `<html lang="en" dir="ltr">`; no `hreflang`, no locale routing; fonts are Latin-subset only (`layout.tsx` comment: "latin-subset variable woff2") so Arabic would fall back to a system font; `constants.ts` `CITIES` leads with Dubai, Riyadh, Jeddah then Lisbon, Barcelona, Tokyo, Bali, Marrakech, Mexico City, New York, which reads as "global", not "Saudi + Gulf first"; copy is idiom-heavy ("vibey", "This vibe doesn't exist", "wandered off", "glitched") and will not translate.
Fix: ship `/ar` and `/en` from day one, `dir` by locale, Arabic display + body font (IBM Plex Sans Arabic or Noto Kufi/Naskh), logical CSS properties (already partly used: `ms-auto`, `rtl:rotate-180`), a translatable copy source (section 4a), Gulf cities only in launch nav (Riyadh, Jeddah, Dubai, Abu Dhabi, Doha, Al Khobar/Dammam, AlUla; hide the rest).

**P0-3. Money and trust copy contradicts itself and the Gulf buyer.**
Evidence:
- `SocialProof.tsx:74`: "Prices are listed in SAR ... and charged in USD, whatever city the experience is in." A Saudi guest seeing SAR then being charged USD is a conversion and card-decline risk; `HostFees.tsx:93,122` also talk in USD ("withdrawable from $10 (USD)", "Illustrative: for every $100").
- `BookingModal.tsx:~824`: "Secured by VYBE Pay" with a raw card form, while `PROJECT.md` lists real payments as a non-goal (simulated ledger). The sandbox clause is dev-only, so a production build would show a lock icon and "Secured" over a payment that is not real.
- No Mada, Apple Pay, STC Pay, Tabby/Tamara mentioned anywhere; these are the Saudi checkout defaults (Webook and Platinumlist both lead with them).
- `HostFees.tsx:88` host panel chip "Free cancellation up to 24 hours before start" is the GUEST policy shown inside the HOST pitch; a host reads it as "I can cancel free".
- Fee model is ambiguous: guest FAQ "12% service fee added at checkout" (`SocialProof.tsx:54`) vs host "Keep 88% of every booking" (`HostFees.tsx:102`) with `hostShareCents(sumTotalCents)` in `constants.ts:108` apparently applied to the total. State plainly whether the host's 12% is the same fee the guest pays or a second commission; if it is both, that is a 24% take rate and the "88%" headline is misleading.
Fix: single-currency checkout in SAR (and AED/QAR later) with local methods; never display "Secured" or a lock until a real PSP is live; rewrite the fee story as one table (section 3 rewrites); remove the cancellation chip from the host panel.

**P0-4. Transactional email does not exist.**
Evidence: `src/lib/mailer.ts` has exactly one template (`buildVerificationEmail`) and `sendMail` only `console.log`s ("no real transport is wired"). No booking confirmation, receipt, cancellation/refund, host new-booking, payout, password-reset email (reset is in-UI only). Reminders (`reminders.ts`) exist only as in-app bell rows. Gulf users live in WhatsApp and email; a booking with no confirmation message is a support-ticket generator and kills repeat bookings.
Fix: ship a real transport plus the 9 templates in section 3, with WhatsApp (template messages) for confirmation and 2h reminder as the Gulf-native channel.

**P0-5. Zero analytics, zero attribution.**
Evidence: repo-wide grep for gtag/analytics/posthog/plausible/track( returns nothing. There is no funnel (search to view to reserve to pay), no host funnel, no UTM capture, no consent banner. You cannot run paid or influencer acquisition blind.
Fix: instrument the event list in section 5 before any spend; capture UTM + referrer + locale on first touch; PDPL-compliant consent.

### P1 (hurts conversion/SEO materially)

**P1-1. Hero says a catchy thing but not what Vybe is, and conflicts with the title tag.**
`HeroSection.tsx:29` "Your city. Your people. Tonight." + `:32` "Book small-group experiences led by locals — then keep the crew going in communities." vs `layout.tsx:51` title "VYBE: Never bored again" and PROJECT.md tagline. Two taglines, neither names a place or a category. "Tonight" over-promises (many listings are days out; `DiscoverView` has "This weekend").
Rewrite: H1 "Small-group experiences in Riyadh, Jeddah and Dubai, led by locals" (SEO H1) with the tagline as the visual line above it; sub "Book a spot, meet your people, keep the crew going. From 2 guests, free cancellation up to 24 hours."

**P1-2. Weekend is wrong for the region.** `DiscoverView.tsx:518,547` "This weekend / What's on between Friday and Sunday". KSA/UAE weekends are Friday-Saturday (UAE: Sat-Sun for govt, Fri half-day; KSA Fri-Sat). Rewrite: "This weekend" with locale-driven range, sub "Fri and Sat in Riyadh" / "Sat and Sun in Dubai", or "Friday to Saturday".

**P1-3. Reminder times are rendered in UTC.** `time-format.ts:7` `formatSlotTimeUTC` used in `reminders.ts` body: a Riyadh guest (UTC+3) with a 19:00 booking gets a notification built from the UTC date string and, notably, no clock time at all (weekday, month, day only). Rewrite: always show local time + zone label: "Tonight 8:00 PM (Riyadh)". Same bug class in `BookingModal` ("your booked date" fallback).

**P1-4. Structured data is minimal and mis-typed.** `layout.tsx:104-120`: Organization (logo is `/og.jpg`, a 1200x630 social card, not a logo), WebSite with no `SearchAction`, no `sameAs`, no `contactPoint`, no `areaServed`. No `Product/Offer`, `Event`, `AggregateRating`, `BreadcrumbList`, `FAQPage` (the FAQ is real, see `SocialProof.tsx:49-79`). Fix in section 4b JSON-LD column.

**P1-5. Host acquisition funnel is buried and gated.**
Hero host link was removed (R45); the host band is the last section; every "Become a host" demands sign-in (`DiscoverView.tsx:591`, `Footer`, `Navbar:501`), then Profile toggle, then Host dashboard, then create form, then approval queue (FAQ `SocialProof.tsx:78`). That is 6 steps before a host sees a price or an earnings estimate. No host page URL, no earnings calculator, no photos/quotes of real hosts, no "what gets approved" criteria, no approval SLA.
Fix: public `/[locale]/host` landing (own SEO page) with calculator, steps, approval criteria and SLA ("we review within 48 hours"), CTA "Start your listing" that creates the account inline and opens the create form.

**P1-6. No social/referral mechanics for a social product.** Only hook: `ExperienceView.tsx:586` copy-link toast "Link copied to clipboard". No Web Share API, no WhatsApp share, no "invite friends to this booking", no split-pay, no referral credit, no post-booking "bring a friend" CTA (the success screen was deliberately dieted, `BookingModal.tsx` P1-a/R44, which removed the community cross-sell too). The group invite loop is the product's differentiator and is not in the funnel.

**P1-7. Social proof is honest but empty at launch.** `SocialProof.tsx` hides when there are no reviews (good, no fakes). But there are no host credentials ("verified host", ID check), no counts ("1,200 guests hosted"), no press, no "approved by VYBE team" badge, and the section is titled "Loved out there" (cute, vague). Plan a seeded-quality programme (verified hosts, host-intro video, first-50-bookings review prompts) rather than fake numbers; keep the zero-hides rule.

**P1-8. Legal and help are modal dialogs, not pages; entity details missing.** `LegalDialogs.tsx` (Terms/Privacy as dialogs), `HelpDialog.tsx`, `Footer.tsx:136-137`. Not linkable, not indexable, not citeable by payment providers/app stores. No company legal name, CR/commercial registration, VAT number, no PDPL/Saudi data-protection language (grep for PDPL/VAT/Saudi/governing law returns nothing), contact is `support@vybe.io` copy-to-clipboard only. Saudi payment onboarding and Apple/Google store reviews require these.

**P1-9. Error copy blames the user and is thin.** `TripsView.tsx:348`, `WishlistView.tsx:150`, `MessagesView.tsx:948`: "Check your connection and try again." shown for server errors too. `BookingModal.tsx:607` "Couldn't load checkout" has no reason/next step. `error.tsx`: "An unexpected error interrupted the vibe." in a payment-adjacent context reads flippant.

**P1-10. Page-speed signals.** `layout.tsx` `export const dynamic = "force-dynamic"` (every page rendered per request for the CSP nonce; no CDN caching); `/` is 51 KB HTML with ~12 async script chunks in dev; TTFB 0.8 s on localhost dev. Hero images use `next/image` with `priority` on the experience page (good) but the homepage content is JS-rendered, so LCP is gated on hydration + API fetch. v2: server-render hero + first rail, static-ish with a hashed-CSP or edge nonce strategy, `Cache-Control: s-maxage` on public pages.

### P2 (polish and consistency)

- **Naming drift:** "Join VYBE" (title) vs "Create account" (button, `AuthModal.tsx:751`) vs "Create an account" (link, `:768`); "Sign in" / "Log in" never mixed (good); "Trips" vs "My trips" (`TripsView.tsx:319`) vs "bookings" (`Sign in to see your bookings`). Pick: Sign in, Create account, Trips, Wishlist.
- **Slang/jargon:** "vibe/vibey/vibes" appears in 404 ("This vibe doesn't exist"), empty state ("No vibes match that", `DiscoverView.tsx:416`), "More vibey experiences" (`ExperienceView.tsx:1176`), categories "City Vibes". Fun in English, empty in Arabic. Use sparingly as brand, never in functional states.
- **"Securing your spots…"** (`BookingModal.tsx:961`) implies a payment/hold, fine, but "Cancel payment" next to it is alarming; use "Confirming your booking…" + "Stop".
- **Booking success:** "Booking confirmed!" + "your booked date" fallback; add "Confirmation sent to {email}" only once email exists (P0-4).
- **Auth anti-enumeration line** (`AuthModal.tsx:516`) "If {email} is new, we sent a verification link." is correct security-wise but reads cold; see rewrite.
- **Placeholder "Alex Rivera"** (`AuthModal.tsx:620`) should be locale-aware (Arabic: "سارة العتيبي"); password placeholder "•••••••" is not a hint.
- **Alt text:** card `alt={exp.title}` (`ExperienceCard.tsx:111`) is fine; gallery `"{title}, photo N"` (`ExperienceView.tsx:624-683`) is weak: add host-written captions ("Rooftop terrace at sunset"). Map-section sub "Every pin is a real, bookable experience." is a strong claim; keep only if enforced.
- **Meta:** `keywords` meta (`layout.tsx:56`) is ignored by Google, remove; `description` differs from OG description (add the "Book, connect, and earn" tail to neither or both); `title` pattern "VYBE: Never bored again" uses a colon, other pages use "X | VYBE" and in-app "X · VYBE" (three separators); standardise on " | ".
- **Manifest** lacks `lang`, `dir`, `categories`, `shortcuts`; icon is one 512 file marked both any and maskable (maskable needs safe-zone padding).
- **Robots:** `Disallow: /api` fine; v2 also disallow `/*/account`, `/*/checkout`, `/*/messages`, `/*/trips`, and `?utm=`/`?q=` parameter URLs.
- **404:** hash routes never 404 (unknown hash falls through to discover = soft 404 by design, see sitemap comment); v2 needs real 404/410 for removed experiences.
- **Cookie/consent banner** absent; needed with analytics (P0-5).
- **Dev-only strings** are correctly gated by `NODE_ENV` ("Autofill test card", "Demo accounts, one tap"); keep the convention gate for them in v2.

## 3. Copy: weak lines and rewrites

Rewrites are English; Arabic lines are provided for the highest-value strings only and must go through a native Gulf-Arabic copy review (Saudi Najdi/Hejazi-friendly Modern Standard, not literal translation).

| File:line | Current | Problem | Rewrite (EN) | Rewrite (AR, draft) |
|---|---|---|---|---|
| `layout.tsx:51` | VYBE: Never bored again | No keyword, no place, colon pattern | Things to do in Riyadh, Jeddah & Dubai \| VYBE | أنشطة وتجارب في الرياض وجدة ودبي \| VYBE |
| `layout.tsx:52-53` | Discover unforgettable experiences, meet people who get you, and make every city feel like home. Book, connect, and earn on VYBE. | "unforgettable" is filler; no proof; three jobs in one line | Book small-group experiences led by locals in Saudi Arabia and the Gulf. Free cancellation up to 24 hours. Meet people, join communities, or host your own. | احجز تجارب جماعية صغيرة مع مضيفين محليين في السعودية والخليج. إلغاء مجاني قبل ٢٤ ساعة. |
| `HeroSection.tsx:29` | Your city. Your people. Tonight. | Pretty but says nothing about what/where; "Tonight" over-promises | H1: Small-group experiences, led by locals. Visual line: Never bored again. | تجارب بمجموعات صغيرة، مع أهل المدينة |
| `HeroSection.tsx:32` | Book small-group experiences led by locals — then keep the crew going in communities. | Good idea, buried ("communities" unexplained) | Book a spot with people who share your interests. Keep the group going in chat afterwards. | |
| `DiscoverView.tsx:416-417` | No vibes match that / Try a different city, widen your price range, or clear filters. The fun is out there. | Slang title; "the fun is out there" is filler | No experiences match your filters / Try another date or city, or clear filters. [Clear filters] [Notify me when something opens up] | لا توجد تجارب مطابقة / جرّب تاريخاً أو مدينة أخرى أو امسح الفلاتر |
| `DiscoverView.tsx:547` | This weekend / What's on between Friday and Sunday | Wrong weekend for KSA | This weekend / Friday and Saturday in {city} | نهاية الأسبوع / الجمعة والسبت في {city} |
| `DiscoverView.tsx:489` | What's happening today? | Fine, but should be city-aware | Today in {city} | اليوم في {city} |
| `SocialProof.tsx:74` | Prices are listed in SAR — converted at the official 3.75 peg — and charged in USD, whatever city... | Reads as a warning; USD charge is a blocker | Prices are in {SAR}. You pay in {SAR}; your bank may add its own foreign-currency fee if your card is not issued locally. | الأسعار بالريال السعودي وتدفع بالريال. |
| `SocialProof.tsx:54` | Bookings carry a 12% service fee added at checkout. | Hides what the fee buys | A 12% service fee covers payments, support and host vetting. It is shown on its own line before you pay. | |
| `SocialProof.tsx:58` | Hosts keep 88% of every booking. | Ambiguous base (see P0-3) | Hosts keep 88% of the booking total. VYBE's 12% is the only fee; guests are not charged a second one. (Only if true.) | |
| `HostFees.tsx:66` | Host your own experience, set your price, meet new people. VYBE handles payments, scheduling, and the boring stuff. | Fine; "boring stuff" vague | You set the price, group size and schedule. We handle payments, bookings and guest messages, and pay you out weekly to your bank account. (only if true) | |
| `HostFees.tsx:88` | Free cancellation up to 24 hours before start | Guest policy in host pitch | Free to list. Pay only when you get booked. | مجاني للإدراج، وتدفع فقط عند الحجز |
| `HostFees.tsx:93` | withdrawable from $10 (USD) | Currency + threshold unclear | Withdraw any time your balance reaches 40 SAR. | |
| `BookingModal.tsx:~824` | Secured by VYBE Pay | Unearned claim until a real PSP | (hide) then: Payments by {PSP}. Your card details never touch VYBE servers. | |
| `BookingModal.tsx:961` | Securing your spots… / Cancel payment | Alarming pair | Confirming your booking… / Stop | جارٍ تأكيد حجزك… |
| `BookingModal.tsx:607` | Couldn't load checkout | No cause or action | We couldn't open checkout. Your card was not charged. [Try again] [Contact support] | |
| `BookingModal.tsx:707` | That time just sold out — we picked the next one below. Double-check before paying. | Good; keep. Add the new time in bold. | | |
| `BookingModal.tsx:989` | Booking confirmed! | Fine | You're booked, {firstName}. We've emailed your confirmation. | تم تأكيد حجزك |
| `AuthModal.tsx:351,751,768` | Join VYBE / Create account / Create an account | Three labels | Create your account (title, button, link) | إنشاء حساب |
| `AuthModal.tsx:359` | Sign in to book experiences and meet people. | OK | Sign in to book, save and message hosts. | |
| `AuthModal.tsx:516` | If {email} is new, we sent a verification link. It expires in 24 hours and works once. Already have an account? Sign in. | Correct but cold | We've sent a link to {email} if it's not registered yet. It works once and expires in 24 hours. Already with us? Sign in. | |
| `AuthModal.tsx:620` | placeholder "Alex Rivera" | Not locale aware | Locale placeholder | سارة العتيبي |
| `AuthModal.tsx:~433` | Find tonight's picks | Good verb, keep; "tonight" again | Show me what's on | |
| `TripsView.tsx:309` | Your trips, all in one place | Generic | Your bookings and tickets live here | |
| `TripsView.tsx:348` etc. | Check your connection and try again. | Blames user | We couldn't load this. Try again, or contact support if it keeps happening. | |
| `not-found.tsx:20` | This vibe doesn't exist / The page you are looking for wandered off. | Slang | We can't find that page / It may have moved. Browse experiences or go home. | لم نجد هذه الصفحة |
| `error.tsx:30` | Something glitched on our side / An unexpected error interrupted the vibe. | Flippant | Something went wrong on our end. Nothing was charged. Try again. | حدث خطأ من جهتنا |
| `reminders.ts:15` | Your experience starts soon / "{title}" (Sat, Jun 12) — review your meeting point and what to bring. | No clock time, UTC, generic title | {title} starts in 2 hours (8:00 PM, Riyadh). Meeting point: {place}. Tap for directions. | |
| `community-notifications.ts:62` | New post in {community} | OK | {author} posted in {community}: "{preview}" | |
| `mailer.ts:30` | Welcome to VYBE. Confirm your email address by opening this link... | Plain, no brand, no CTA button, no AR | Subject: Confirm your email to start booking / Hi {name}, one tap to confirm: [Confirm email]. Link works once, expires in 24 hours. Didn't sign up? Ignore this email. | |
| `Footer.tsx:~96` | Small-group experiences hosted by locals. Book a spot for tonight, meet your people, and see your city from a new angle. | Good voice, keep; "angle" cliche | Small-group experiences hosted by locals. Book a spot, meet your people, see your city differently. | |
| `ProfileView.tsx:1069-1102` | Become a host / Setting you up… | Good; add what happens next | Start hosting / We'll review your first listing within 48 hours. | |
| `HostDashboard.tsx:3826` | Paint the picture: the meeting moment, the route, the food, the people, why it ends too soon… | Strong; keep | | |
| `HostDashboard.tsx:2423` | Bank account, IBAN, or PayPal email. | PayPal is not a Saudi payout rail | IBAN (SA...). Payouts arrive in 2 to 3 business days. | |

### Strengths to keep (do not "fix")
- Honesty rules: stats hide when zero; fees computed from constants; refund policy in plain English (`constants.ts:80-85`); FAQ answers are concrete (`SocialProof.tsx:49-79`).
- Host headline "You know something the city wants to learn." (`HostFees.tsx:62`) is the best line in the product.
- Validation hints are specific and human ("name it like a friend would describe it", `HostDashboard.tsx:3696`).
- "Sign in to {reason}" auth-gating pattern tells users why, not just that they must sign in.
- Empty states always offer a next step (`WishlistView.tsx:161`, `MessagesView.tsx:962`).

## 4. Marketing readiness

### Value proposition and positioning

Current: "Never bored again" + "small-group experiences led by locals + communities." Good core, unsayable differentiation.

| Competitor | Their strength | Their weakness (Vybe's opening) |
|---|---|---|
| Airbnb Experiences | Brand trust, quality bar, reviews | Thin Gulf inventory, USD-minded, tourist-oriented, no ongoing community |
| GetYourGuide | SEO dominance, instant confirm, tourist demand | Tourist-only (not locals' weeknights), large-group tours, no social layer |
| Webook | Saudi events/ticketing, Mada/STC Pay, local trust, Arabic | Ticketing (concerts, matches), not small hosted experiences, no host marketplace for individuals |
| Platinumlist | Gulf events & nightlife, Arabic/English | Event ticketing, no small-group social loop |

**Recommended positioning (one sentence):** *"VYBE is where people in Saudi Arabia and the Gulf book small-group experiences with locals and keep the friendships going."* The wedge is residents, not tourists, repeat social use, and individual hosts (including women-led and family-friendly categories, a real gap in KSA). Say "for residents and visitors", "small groups", "meet people", "host your own". Do NOT claim "Airbnb of the Gulf" in copy.

Proof points to earn before claiming: verified-host check, instant confirmation, free cancellation (already true), group size cap (already in product), ratings only from completed bookings (already true: this is a legitimate, differentiating trust claim; say it).

### Guest acquisition funnel (today vs needed)

| Stage | Today | Needed |
|---|---|---|
| Discover | Organic only via `/` | City + category landing pages (section 4b), Arabic, SERP-ready experience pages |
| Land | Generic hero | Intent-matched hero per landing, price + date visible |
| Consider | Card + experience page | Real photos, host intro, "who goes" (anonymised attendee count/first names), spots left |
| Book | 3-step modal, card form | Mada/Apple Pay/STC Pay, guest checkout option, WhatsApp confirmation |
| Retain | In-app bell, communities | WhatsApp/email reminders, post-experience review ask + "book again with this crew" |
| Refer | Copy-link only | Invite-a-friend with credit, split pay, group booking link |

### Host acquisition funnel
Public `/host` page, earnings calculator (price x group x slots/month), steps, approval criteria and SLA, safety/insurance statement, host stories, WhatsApp support. Admin-side: outreach list by category (cooking, desert, diving, art, fitness, women-only), first-10-hosts concierge onboarding.

### Referral and sharing hooks (build list)
1. Web Share API + WhatsApp deep share on every experience and booking confirmation, with a per-experience OG image (server-rendered).
2. "Bring a friend": invite link on the success screen that pre-selects the same slot; guests share a split-pay link.
3. Referral credit (give/get, e.g. 30 SAR each) tied to first completed booking.
4. Host share kit: QR poster and Instagram/Snap story templates with their booking link.
5. Community invite links that preview the community (public SSR page).

### Missing public pages
About, How it works, Become a host, Trust & safety, Help centre (FAQ + contact), Legal (Terms, Privacy, Cancellation & refund policy, Host terms, Community guidelines), city pages, category pages, city x category pages, experience pages, host profile pages, communities index + community pages, blog/guides (later), 404/410/500 pages. See the page map.

## 5. Build-ready sections for v2

### (a) Voice and tone guide

**Voice in three words:** Local. Warm. Plain.
We sound like a friend from the city who knows the best thing on tonight, not a travel brochure and not a startup.

**Principles**
1. **Say the thing.** Lead with the concrete: what, where, when, how much.
2. **Warm, not wacky.** One light touch per screen at most. Never in errors, payments, safety, refunds, legal.
3. **Be honest about money and risk.** Total price before payment, fee named and explained, refund rules in one sentence.
4. **Respect the reader's time and culture.** Short sentences, Gulf calendar (Fri-Sat weekend), local time, SAR first, no alcohol or dating cues, family-friendly by default, no slang that does not translate.
5. **Write once for two languages.** Copy must work translated: no idioms, puns, or wordplay in functional UI; keep brand wordplay in marketing headlines, with a bespoke Arabic line, not a translation.

**Rules**
- Sentence case everywhere. No ALL CAPS except tiny eyebrows. No exclamation marks except confirmation moments (max one).
- Verbs on buttons: Book, Reserve, Save, Message host, Start hosting. Not Submit, OK, Proceed.
- Errors: what happened, what it means for the user's money/data, what to do. Never blame the user.
- Numbers: SAR with Western digits in EN, locale digits in AR (decide once; Gulf web commonly uses Western digits, default to that). Local time with city name.
- Names: product "VYBE" (brand), a booking is a "booking" (not "reservation" except the Reserve button), an experience is an "experience", a person who runs it is a "host", a person who books is a "guest". "Trips" tab = guest's bookings.
- Banned in functional UI: vibe/vibey, glitch, oops, awesome, epic, unforgettable, amazing, "the fun is out there".

**Do / Don't**

| Context | Don't | Do |
|---|---|---|
| Empty search | No vibes match that | No experiences match your filters. Try another date or city. |
| Error (payment) | Something glitched. Try again! | We couldn't take your payment. You were not charged. Try again or use another card. |
| Error (load) | Check your connection | We couldn't load this. Try again in a moment. |
| Success | Booking confirmed!!! | You're booked. We've emailed your confirmation. |
| Fees | Service fee applies | 12% service fee, shown before you pay. |
| Refund | Terms apply | Cancel up to 24 hours before for a full refund. |
| Host pitch | Monetize your passion! | You set the price and the schedule. We handle payments and bookings. |
| Reminder | Your experience starts soon | Sunset desert walk starts at 5:30 PM today (Riyadh). Meet at {place}. |
| Auth gate | Please login to continue | Sign in to save this experience. |
| Safety | We take safety very seriously | Every host is ID-verified. Every review comes from a completed booking. |

**Arabic**
Write natively, not literally. Modern Standard with warm Gulf-friendly register, no dialect slang in UI. Use "احجز" (book), "مضيف" (host), "تجربة/تجارب" (experience), "مجموعات صغيرة" (small groups). Mirror layout (RTL), keep numerals and prices LTR-isolated with `<bdi>`/`dir="auto"` where mixed, and never concatenate sentence fragments (use ICU message formats with named variables).

### (b) Page map for v2

Locales: `ar` (default for KSA IP), `en`. All routes under `/[locale]/...`; `hreflang` pairs for every page + `x-default`; canonical self-referential per locale; sitemap split by type with locale alternates; slug is a stable ASCII slug + id suffix; Arabic page titles use Arabic keyword, URLs stay ASCII.

Template variables: `{city}` `{category}` `{title}` `{price}` `{host}` `{n}` `{rating}`.
Title length target 50-60 chars, meta 140-155.

| # | URL pattern | Purpose | Primary keyword EN | Primary keyword AR | Title template | Meta description template | Index? / JSON-LD |
|---|---|---|---|---|---|---|---|
| 1 | `/[locale]` | Home: brand + city/category entry + search | things to do in saudi arabia | أنشطة في السعودية | `Things to do in Saudi Arabia & the Gulf \| VYBE` / `أنشطة وتجارب في السعودية والخليج \| VYBE` | `Book small-group experiences led by locals in {top3cities}. Free cancellation up to 24 hours. Meet people, join communities, or host your own.` | Index. Organization, WebSite+SearchAction |
| 2 | `/[locale]/experiences` | All experiences, filters in query | experiences saudi arabia | تجارب في السعودية | `All experiences \| VYBE` | `Browse {n} small-group experiences across the Gulf. Filter by city, date, price and category.` | Index (unfiltered) only; filtered = noindex,canonical to this. ItemList |
| 3 | `/[locale]/[city]` (riyadh, jeddah, dubai...) | City hub (the main SEO workhorse) | things to do in {city} | أنشطة في {city} | `{n}+ things to do in {city} \| VYBE` | `Small-group experiences in {city}: {topCategories}. From {minPrice}. Free cancellation, led by local hosts.` | Index. ItemList, BreadcrumbList, FAQPage (city FAQ) |
| 4 | `/[locale]/[city]/[category]` | City x category hub | {category} in {city} (e.g. cooking classes in riyadh) | {category} في {city} | `{Category} in {city}: {n} experiences \| VYBE` | `Book {category} experiences in {city} with local hosts. Small groups, from {minPrice}, free cancellation up to 24 hours.` | Index when n>=3. ItemList, BreadcrumbList |
| 5 | `/[locale]/categories` | Category index | experience categories | فئات التجارب | `Experience categories \| VYBE` | `Food, arts, adventure, wellness, nightlife-free social, music and learning: pick a category and a city.` | Index. ItemList |
| 6 | `/[locale]/categories/[category]` | Category across all cities | {category} experiences gulf | {category} في الخليج | `{Category} experiences in Saudi Arabia & the Gulf \| VYBE` | `Discover {category} experiences hosted by locals in {cities}. Small groups, free cancellation.` | Index. ItemList |
| 7 | `/[locale]/experiences/[slug]-[id]` | Experience detail: the money page | {title} {city} | {title} {city} | `{title} in {city} \| from {price} \| VYBE` | `{oneLine} {duration}, up to {maxGuests} guests, hosted by {host} in {city}. From {price} per person. Free cancellation up to 24 hours.` | Index. Product+Offer (or Event per date) + AggregateRating (only if reviews) + BreadcrumbList + VideoObject if any. Per-page OG image. 410 when removed |
| 8 | `/[locale]/hosts/[slug]-[id]` | Host public profile | {host} experiences {city} | تجارب {host} | `{host}: {n} experiences in {city} \| VYBE` | `{host} hosts {categories} in {city}. {rating} from {reviewCount} reviews. See upcoming dates.` | Index (if >=1 live experience). Person/Organization + ItemList |
| 9 | `/[locale]/communities` | Community index | communities social groups {city} | مجتمعات وجروبات | `Communities: meet people who share your interests \| VYBE` | `Join public communities around food, hiking, art and more in {cities}. Chat, plan meetups, book together.` | Index. ItemList |
| 10 | `/[locale]/communities/[slug]-[id]` | Community page (public preview, join to post) | {community name} | {community name} | `{name}: {city} community \| VYBE` | `{n} members. {description first line}. Join to chat and see upcoming experiences.` | Index preview only; posts behind login. Organization (Group) |
| 11 | `/[locale]/host` | Become a host landing (host acquisition) | become a host / host experiences saudi | كن مضيفاً / استضف تجربة | `Host experiences and earn in {country} \| VYBE` | `List your experience free, set your price and schedule, and get paid to your bank account. You keep {hostShare}%.` | Index. FAQPage, HowTo |
| 12 | `/[locale]/host/guide` | Host guidelines and what gets approved | how to host experience | دليل المضيف | `Host guide: get your experience approved \| VYBE` | `Photo, pricing, safety and group-size standards for VYBE hosts, and how long approval takes.` | Index. Article |
| 13 | `/[locale]/how-it-works` | Guest explainer | how vybe works | كيف يعمل VYBE | `How VYBE works: book, meet, repeat \| VYBE` | `Pick an experience, book a spot in two minutes, meet your group, and keep in touch in communities.` | Index. HowTo |
| 14 | `/[locale]/about` | Brand story, team, mission | about vybe | عن VYBE | `About VYBE \| VYBE` | `VYBE connects people in Saudi Arabia and the Gulf through small-group experiences led by locals. Meet the team.` | Index. Organization, AboutPage |
| 15 | `/[locale]/trust-safety` | Trust and safety | safe experiences | الأمان والثقة | `Trust & safety \| VYBE` | `How we verify hosts, hold payments, moderate reviews and handle reports. Reviews come only from completed bookings.` | Index. WebPage |
| 16 | `/[locale]/help` | Help centre index + search | vybe help | مركز المساعدة | `Help centre \| VYBE` | `Answers on booking, payments, refunds, hosting and your account. Contact support in Arabic or English.` | Index. FAQPage |
| 17 | `/[locale]/help/[topic]` | Help articles (booking, payments, refunds, hosting, account) | cancel booking vybe | إلغاء الحجز | `{Article title} \| VYBE Help` | `{first sentence of article}` | Index. FAQPage/Article |
| 18 | `/[locale]/contact` | Support contact (email, WhatsApp, form) | contact vybe | تواصل معنا | `Contact VYBE support \| VYBE` | `Reach our team by WhatsApp or email. We reply within one business day, in Arabic or English.` | Index. ContactPage, Organization.contactPoint |
| 19 | `/[locale]/legal/terms` | Terms of service | | | `Terms of service \| VYBE` | `The terms for booking and hosting on VYBE.` | Index. WebPage (include entity, CR, VAT, governing law) |
| 20 | `/[locale]/legal/privacy` | Privacy policy (PDPL) | | | `Privacy policy \| VYBE` | `How VYBE collects, uses and protects your data under Saudi PDPL.` | Index |
| 21 | `/[locale]/legal/cancellation` | Cancellation and refund policy | cancellation policy | سياسة الإلغاء | `Cancellation & refund policy \| VYBE` | `Full refund up to 24 hours before start, 50% within 24 hours, none after the experience begins.` | Index |
| 22 | `/[locale]/legal/host-terms` | Host agreement, fees, payouts | | | `Host terms and fees \| VYBE` | `Host responsibilities, the {fee}% service fee, payout schedule and cancellation rules.` | Index |
| 23 | `/[locale]/legal/community-guidelines` | Conduct rules | | | `Community guidelines \| VYBE` | `What is and is not allowed in VYBE communities, chats and reviews.` | Index |
| 24 | `/[locale]/guides/[slug]` | Editorial content (later): "best things to do in Riyadh this weekend" etc. | seasonal/long-tail | | `{Guide title} \| VYBE` | `{summary}` | Index. Article |
| 25 | `/[locale]/search?q=` | Search results | n/a | n/a | `Results for "{q}" \| VYBE` | n/a | noindex,follow |
| 26 | `/[locale]/checkout/[experienceId]` | Booking flow | n/a | n/a | `Checkout \| VYBE` | n/a | noindex, disallow in robots |
| 27 | `/[locale]/account/...` (`trips`, `wishlist`, `messages`, `settings`, `host/dashboard`, `host/new`) | Authenticated app | n/a | n/a | `{Section} \| VYBE` | n/a | noindex, disallow |
| 28 | `/[locale]/login` `/signup` `/reset` `/verify` | Auth pages (real URLs, not modal-only, so emails/ads can deep-link) | n/a | n/a | `Sign in \| VYBE` | n/a | noindex |
| 29 | `/[locale]/invite/[code]` | Referral landing, preset credit | n/a | n/a | `{inviter} invited you to VYBE` | `Join {inviter} on VYBE and get {credit} off your first booking.` | noindex; custom OG image |
| 30 | `/sitemap.xml`, `/[type]-sitemap.xml`, `/robots.txt`, `/manifest.webmanifest`, `/llms.txt` (optional) | Machine surfaces | | | | | Sitemap index split by type + locale with `xhtml:link` alternates and real `lastmod` |
| 31 | `/[locale]/404`, `/410`, `/500` (error pages) | Recoverable errors | | | `Page not found \| VYBE` | n/a | noindex; HTTP statuses must be real 404/410/500 |

SEO technical requirements for v2: server-rendered HTML with one `<h1>` per page and a logical heading outline; per-page canonical + hreflang; Open Graph per experience with a generated 1200x630 image (title, city, price, photo); `lang`/`dir` by locale; image `alt` from host-written captions; `next/image` with sizes and AVIF; LCP image preloaded; cacheable public pages (`s-maxage`, ISR/on-demand revalidation) so the CSP strategy cannot force every route dynamic; Core Web Vitals budget LCP < 2.5 s on 4G mid-tier Android (largest Saudi device segment), INP < 200 ms, CLS < 0.1; redirects from old hash URLs are impossible server-side, so ship a tiny client redirect on `/` that maps `#/experience/{id}` to the new path for existing shared links.

### (c) Analytics event list

Conventions: `snake_case`, past-tense verb, properties flat. Global properties on every event: `locale`, `device` (mobile/desktop), `session_id`, `anon_id`, `user_id` (if signed in), `role` (guest/host/admin), `city_context`, `utm_source`, `utm_medium`, `utm_campaign`, `referrer`, `page_path`. Consent: marketing/analytics events fire only after consent (PDPL); server-side events (`booking_completed`, `payout_*`) fire from the backend regardless as first-party operational data.

| Event | When | Properties |
|---|---|---|
| `page_viewed` | Every route load (SSR + client nav) | `page_type` (home/city/category/experience/host/help/legal/...), `city`, `category`, `experience_id` |
| `locale_switched` | User changes language | `from`, `to` |
| `city_selected` | City picked in selector or via landing | `city`, `source` (nav/hero/landing/geo) |
| `search_submitted` | Search form submitted | `query`, `city`, `date`, `guests`, `results_count` |
| `filter_applied` | Any filter change | `filter` (category/price/date/duration/rating), `value`, `results_count` |
| `search_no_results` | Zero results rendered | `query`, `city`, `filters` |
| `experience_card_clicked` | Card opened from a list | `experience_id`, `list_name` (rail/grid/search/city/similar), `position`, `price`, `category` |
| `experience_viewed` | Experience page loaded (visible > 1 s) | `experience_id`, `host_id`, `city`, `category`, `price_sar`, `spots_left`, `rating`, `review_count` |
| `gallery_opened` | Lightbox opened | `experience_id`, `photo_index` |
| `wishlist_toggled` | Save/unsave | `experience_id`, `action` (add/remove), `source` |
| `share_clicked` | Share button | `experience_id`, `channel` (whatsapp/copy/native/x/snap), `source` |
| `slot_selected` | Date/time chosen | `experience_id`, `slot_id`, `days_ahead`, `guests` |
| `reserve_clicked` | Reserve CTA | `experience_id`, `slot_id`, `guests`, `total_sar`, `signed_in` |
| `auth_prompt_shown` | Sign-in gate shown | `reason` (book/save/message/host), `view` |
| `signup_started` / `signup_completed` | Form opened / account created | `method`, `reason`, `referral_code` |
| `email_verification_sent` / `email_verified` | Send / click | `delay_seconds` (verified) |
| `login_completed` | Sign-in | `method` |
| `onboarding_interests_saved` / `onboarding_skipped` | Welcome step | `interests_count`, `city` |
| `checkout_started` | Payment step opens | `experience_id`, `guests`, `subtotal_sar`, `fee_sar`, `total_sar` |
| `payment_method_selected` | Method chosen | `method` (mada/apple_pay/card/stc_pay/tabby) |
| `policy_viewed` | Cancellation policy opened | `experience_id` |
| `payment_submitted` | Pay pressed | `method`, `total_sar` |
| `payment_failed` | Payment error | `method`, `error_code`, `total_sar` |
| `booking_completed` (server) | Booking confirmed | `booking_id`, `experience_id`, `host_id`, `guests`, `total_sar`, `fee_sar`, `lead_days`, `method`, `is_first_booking`, `referral_code`, `coupon` |
| `booking_cancelled` (server) | Cancelled | `booking_id`, `by` (guest/host/admin), `hours_before_start`, `refund_sar` |
| `confirmation_sent` (server) | Email/WhatsApp delivered | `booking_id`, `channel`, `template` |
| `calendar_added` | Add to calendar | `booking_id`, `provider` |
| `invite_created` / `invite_opened` / `invite_converted` | Friend-invite loop | `source` (booking_success/trips/experience), `channel`, `invitee_booking_id` |
| `reminder_delivered` / `reminder_opened` | 24h/2h reminders | `booking_id`, `window`, `channel` |
| `review_prompted` / `review_submitted` | Post-experience | `booking_id`, `rating`, `has_text`, `hours_after_end` |
| `rebook_clicked` | "Book again" | `source_booking_id`, `experience_id` |
| `message_host_started` / `message_sent` | Chat | `experience_id`, `thread_id`, `is_first_message` |
| `community_viewed` / `community_joined` / `community_post_created` | Communities | `community_id`, `city`, `member_count` |
| `host_landing_viewed` | `/host` loaded | `source` |
| `host_calculator_used` | Earnings calculator interaction | `price`, `group_size`, `slots_per_month`, `estimate_sar` |
| `host_signup_started` / `host_enabled` | Become-host flow | `source` |
| `host_listing_started` / `host_listing_step_completed` / `host_listing_submitted` | Create flow | `step`, `category`, `city`, `photos_count`, `time_spent_s` |
| `host_listing_approved` / `host_listing_rejected` (server) | Moderation | `listing_id`, `hours_to_decision`, `reason` |
| `host_first_booking_received` (server) | First booking | `host_id`, `days_since_signup` |
| `payout_requested` / `payout_paid` (server) | Payouts | `host_id`, `amount_sar`, `method` |
| `report_submitted` | Report content | `target_type`, `reason` |
| `help_opened` / `help_article_viewed` / `support_contact_clicked` | Help | `source`, `topic`, `channel` |
| `notification_opened` | Bell/email/WhatsApp click | `type`, `channel` |
| `error_shown` | User-visible error | `surface`, `code`, `http_status`, `recoverable` |
| `web_vital_reported` | Real-user CWV | `metric` (LCP/INP/CLS/TTFB), `value`, `page_type` |

Core funnels to dashboard from day one: (1) Guest: `page_viewed` to `experience_viewed` to `slot_selected` to `reserve_clicked` to `checkout_started` to `payment_submitted` to `booking_completed` (split by city, locale, device, source). (2) Host: `host_landing_viewed` to `host_signup_started` to `host_listing_submitted` to `host_listing_approved` to `host_first_booking_received`. (3) Social loop: `booking_completed` to `invite_created` to `invite_converted`, and `booking_completed` to `community_joined`. Targets to set after 4 weeks of data, not guessed now.

## 6. Suggested sequencing

1. Before any code: decide currency (SAR checkout), the fee story, PSP, and the launch cities; write the Arabic glossary.
2. v2 foundation: locale routing, SSR pages 1-8, real transport + 9 emails (verify, welcome, booking confirmed, 24h/2h reminder, cancellation/refund, host new booking, host approved/rejected, payout, password reset), analytics with consent.
3. Trust pages 13-23 plus entity/legal details, then host landing and calculator.
4. City x category content and share/referral mechanics, then guides.
