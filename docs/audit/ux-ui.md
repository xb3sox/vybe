# UX / UI / Visual Design Audit (2026-11-29)

Branch `audit/2026-11-29`. No source was changed. No server or browser was started for this report.

Evidence: the 21 desktop screenshots in `docs/audit/screens/` (1440 px wide, light theme except #21), plus a code read of `src/components/vybe/**` and `src/app/globals.css` for everything that was not captured. Performance, contrast ratios, axe results and competitor facts are in `performance-a11y.md` and `competitors.md` and are only referenced here, not repeated.

## Verdict

Vybe is a tidy, coherent, well-engineered product that looks like a good template, not like a premium brand. The warm sand + flame palette, the pill grammar and the honest fee breakdown are real strengths, and the code shows unusual care for focus rings, touch targets and reduced motion. But the first impression is damaged by three things a visitor sees within five seconds: about half of all photos are grey "image unavailable" boxes, the hero is a text line and a search bar with no imagery or people, and the content contradicts the positioning (a "Saudi first" product showing Dubai, Barcelona and Bali, wine tastings and nightlife, odd prices like "SAR 333.75" that are "charged in USD"). Compared with Airbnb Experiences the layout skeleton is right (card grid, two-column detail page, sticky price card), but photography, host humanity, review depth and checkout brevity are all a level below. Booking works and is honest, yet it asks the guest to choose date and guests twice and offers card entry only. RTL is prepared in the CSS but not in the product: no Arabic font, no translations, `en-US` formatting hard-coded in about 30 places. Overall: 6/10 today; the structure is worth keeping, the visual identity and content layer should be rebuilt.

## Scorecard

| Area | Score /10 | Why |
|---|---|---|
| First impression and brand feel | 5 | Clean but generic; text-only hero, broken photos, no people; reads as "AI-built marketplace starter" |
| Visual hierarchy | 6 | Clear on detail and trips; Discover is five similar card sections with no dominant moment |
| Typography | 6 | Consistent two-font system; Space Grotesk feels tech-startup, scale is timid (36 px hero), many 11 px labels, no Arabic face |
| Spacing and layout | 6 | Consistent 1232 px container and card gaps; large dead zones (hero right half, review card, orphan grid cells) |
| Color | 6 | Warm base is distinctive; too many accents at once (flame, volt, 8 category hues, green/amber status) |
| Imagery | 2 | 7 of 15 seed photos broken; remaining photos are low-res stock; communities and hosts have no imagery at all |
| Empty / loading / error states | 6 | Designed in code (skeletons, retry banners, gates) and the wishlist gate looks good; map block renders blank in the full-page capture; most states not captured |
| Forms and validation | 7 | Specific inline errors, labels above fields, correct autocomplete/inputMode; errors duplicated, placeholders look like filled values, disabled-looking primary buttons |
| Booking flow friction | 6 | 2 modal steps, 4 card fields + 1 checkbox; date/guests asked twice, CTA below the fold in step 1, no wallets or local methods |
| Navigation | 6 | Predictable; desktop bar is crowded (10 controls), layout shifts between pages, host entry buried |
| Consistency | 7 | Strong token discipline; three CTA styles, mixed radii (pill vs `rounded-md` slots), badge inflation |
| Trust signals | 4 | Fee transparency and cancellation copy are good; 1-review ratings, initials-only hosts, no verification, USD charge note, fake map |
| Dark mode | 7 | Warm near-black, well tokenised, map dimmed; selected-chip colour changes meaning, broken images vanish into cards |
| Mobile ergonomics (code only) | 6 | Bottom tab bar, sticky reserve bar, checkout as bottom sheet, 44 px targets; safe-area bug and too many stacked fixed bars |
| RTL / Arabic readiness | 3 | Logical utilities mostly adopted; `dir="ltr"`, `lang="en"`, `en-US` formatting and English strings hard-coded, fonts have no Arabic |
| Host and admin (code only) | 5 | Functionally complete; two 4500-line files, dense tables with forced horizontal scroll, 9-11 px text |

## Findings

Format: view, evidence, problem, fix.

### P0 (fix before anyone outside the team sees it)

**P0-1. Half the product photos are broken placeholders.**
View: Discover, detail gallery, trips, wishlist. Evidence: `01-discover-desktop-light-loggedout.jpeg` (2 of the first 4 cards), `02-discover-desktop-light-fullpage.jpeg` (about 60% of tiles), `04-experience-detail-desktop-light-fullpage.jpeg` (the hero gallery itself: 1 photo, 1 "unavailable" tile, 1 dark grey tile with "+1 more"), `14-trips-guest-desktop.jpeg`, `19-wishlist-guest-accountmenu-desktop.jpeg`.
Problem: in an experiences marketplace the photo is the product. A wall of beige boxes with a crossed-out icon reads as "abandoned site" and cancels every other design decision. The cause is documented in `performance-a11y.md` P1-5; the UX consequence is P0.
Fix: ship first-party, licensed, art-directed photos for every seed listing (minimum 5 per listing, 4:3, 1600 px source). Change the failure state from an icon on beige to a category-tinted gradient with the category icon, so a single failure does not look like an error. Never show a "+N more" chip over a tile that failed to load.

**P0-2. Content contradicts the positioning (Saudi + Gulf first).**
View: Discover, footer, onboarding, checkout. Evidence: `01`, `02` (listings: "Vineyard Tales: Wine Tasting Evening", "Beat District: Pre-Party Mixer", "Salsa After Dark", category "Nightlife"), `07-onboarding-interests-desktop.jpeg` (interest chips "wine", "party", "nightlife"), `03-discover-desktop-map-reviews.jpeg` (world map with pins in Mexico, New York, Europe, Japan, Bali under the title "Explore your city"), footer "Top cities: Dubai, Barcelona, Bali, Lisbon, New York, Marrakech" (no Riyadh, Jeddah, AlUla), `09-booking-step1-slot-selected-desktop.jpeg` ("Charged in USD · $199.36 (SAR shown at the official 3.75 peg)").
Problem: a Saudi visitor sees alcohol and nightlife content, no Saudi city, and a price that is a converted dollar amount (SAR 333.75, 243.75, 168.75) billed in a foreign currency. This is a trust and cultural-fit failure, not a copy detail.
Fix: reseed for Riyadh, Jeddah, AlUla, Khobar, Abha plus Dubai/Doha; remove alcohol and party categories and interests for the KSA locale; price natively in SAR with round numbers ("SAR 350") and VAT-inclusive wording; drop the USD line entirely once real payments exist. Default the map to the user's city at city zoom.

**P0-3. Hero has no image, no people and no proof.**
View: Discover. Evidence: `01`, `21-discover-desktop-dark.jpeg`.
Problem: the first screen is a 36 px headline, one grey sentence and a 770 px search card on a 1232 px container; the right 40% is empty. Nothing shows what an experience looks or feels like, and there is no social proof above the fold. It is the single biggest reason the product reads as generic.
Fix: one full-bleed or split editorial hero with a real photo of a small group (faces, local setting), headline at 56-72 px desktop / 36-40 px mobile, the search bar overlapping the image's lower edge, and one proof line ("4.8 average from 2,300 guests · 140 verified hosts"). Alternatively follow Airbnb and drop the hero entirely: go straight to a category rail and photos. The current middle ground is the weakest option.

**P0-4. Checkout step 1 repeats the choice the guest just made, and its primary button is below the fold.**
View: booking modal. Evidence: `09` (slot and 2 guests chosen on the page, button reads "Reserve · SAR 747.60"), `10-booking-step2-checkout-desktop.jpeg` (modal reopens "Date & guests" with the same slot list, the same stepper and the same price table; the trust line is cut off and the Continue button is not visible at 900 px height), `src/components/vybe/BookingModal.tsx:526-527`.
Problem: selecting date and guests twice is pure friction, and a modal whose main action needs an inner scroll loses conversions. Count today (signed-in guest): slot, guests, Reserve, Continue, 4 card fields, 1 checkbox, Pay = 5 clicks + 4 typed fields + 1 checkbox across 3 surfaces. A signed-out guest adds 2 auth fields (sign-in) or 3 fields + 1 checkbox (sign-up) and then an interests modal.
Fix: when a slot is already selected, open directly on payment with a one-line editable summary ("Sun 29 Nov, 4:00 PM · 2 guests · Edit"). Keep step 1 only for the mobile sticky bar entry where nothing is selected. Pin the CTA and total in a sticky modal footer in every step. Target: 2 clicks + wallet tap, or 2 clicks + 4 fields.

**P0-5. Card-only payment form.**
View: booking modal payment. Evidence: `11-booking-step3-payment-desktop.jpeg`.
Problem: the only path is typing 4 card fields. For Saudi users the expected first options are Apple Pay and mada, then STC Pay and Tabby/Tamara (see `competitors.md` section 5). Visually the form also has no card-brand marks and no recognisable processor, only "Secured by VYBE Pay", which nobody knows.
Fix: wallet buttons first (Apple Pay, mada, STC Pay), then "or pay with card" collapsed; show scheme logos in the card field; name the real processor; add a BNPL line under the total.

### P1 (fix in the next design pass)

**P1-1. Ratings and badges undermine trust instead of building it.**
View: cards, detail. Evidence: `01` ("3.0 (1)" and "3.5 (2)" on FEATURED cards; 6 of the first 8 cards carry FEATURED), `04` (a five-row histogram for one review; one review in a half-width column).
Problem: a featured item with a 3.0 from one person is a negative signal; a badge on most cards is noise.
Fix: hide numeric ratings below 3 reviews and show "New"; show the histogram from 10 reviews; cap FEATURED to an editorial rail; replace with useful badges ("Only 3 spots left", "Women only", "Family friendly", "Verified host").

**P1-2. Hosts have no face and no verification.**
View: detail "Your host", checkout summary, communities, messages. Evidence: `04` (initials circle "RA", "Hosting since 2026", no badge), `10`, `15-messages-guest-desktop.jpeg`.
Problem: Airbnb's strongest trust device is a real host photo, verified identity, years hosting and a personal intro. Coloured initials are what an unfinished product shows.
Fix: require a host photo; add "Identity verified" and licence badges, response time, guests hosted, languages as flags/labels; move a compact host line directly under the title.

**P1-3. The "Where we meet" map is a fake grid with raw coordinates.**
View: detail. Evidence: `04`, `09` ("coordinates 25.235, 55.231" above a dashed grid with a pin), `src/components/vybe/views/ExperienceView.tsx:808-811`.
Problem: it looks like a placeholder and coordinates mean nothing to a guest.
Fix: a real static map tile at neighbourhood zoom with an approximate-area circle before booking, district name instead of coordinates, exact pin and "Open in Google Maps" after booking.

**P1-4. Discover has no rhythm: five sections of the same card.**
View: Discover full page. Evidence: `02` (Popular grid, "What's happening today?" rail, "This weekend" bento, map, reviews, FAQ, host banner), `03`.
Problem: sections differ only by title. The "This weekend" bento leaves an orphan row of two cards with an empty third cell; "Explore your city" is a blank beige block in the capture; the lead review card is roughly 60% empty with a decorative quote glyph colliding with the "Dubai / City Vibes" chips; vertical gaps between sections are about 3x the gaps inside them, so the page feels long and thin.
Fix: give each section one job and one layout: category rail with photos, one editorial "tonight" strip with times, one city collection with a large image, a 3-up review row with guest photos, host banner. Fill grids to complete rows. Cut the home page to roughly 4 screens.

**P1-5. Too many accent colours.**
View: all. Evidence: `01` (flame CTA, 8 category chip hues, amber stars), `11` (volt "Date & guests" completed pill next to flame "Payment" pill next to a volt "Autofill test card" button), `16-communities-guest-desktop.jpeg` (tags in five hues), avatar with a volt ring on flame (`14`).
Problem: premium products use one accent and let photography carry colour. Here colour is decoration on almost every element, which is the main "generic SaaS" tell. Volt and flame together read as a clash, and volt is unusable on light backgrounds (`performance-a11y.md` P1-3).
Fix: flame-deep for actions only; neutral ink/sand chips for categories (icon carries meaning); volt reserved for one moment (booking success) or dropped; status colours only for status.

**P1-6. Desktop navigation is crowded and jumps between pages.**
View: all. Evidence: `01` (no search in the bar, nav centred-right) vs `05-experience-detail-desktop-hero.jpeg` (search field appears and pushes the nav), `14` (logo, search, 5 links, theme toggle, bell, "Verify email", avatar = 11 controls; the Messages badge overlaps the label).
Problem: layout shift in the primary bar, a theme toggle given prime position, a permanent "Verify email" link styled like navigation, Wishlist both in the bar and the account menu, and "Become a host" hidden inside the avatar menu.
Fix: fixed three-zone bar: logo; centred compact search pill (always present, expands on Discover); right side "Become a host", language switch (AR/EN), bell, avatar. Move theme and wishlist into the account menu, turn "Verify email" into a dismissible banner under the bar.

**P1-7. Primary buttons that look disabled.**
View: sign-up, profile. Evidence: `18-wishlist-guest-usermenu-desktop.jpeg` (pale "Create account" although name, email and password are filled; only the checkbox is missing), `20-profile-guest-desktop.jpeg` (pale "Save changes" and "Update password" at rest).
Problem: the user cannot tell why the button is unavailable.
Fix: keep buttons enabled and validate on submit with a message next to the missing field, or show an inline hint ("Accept the terms to continue"). On profile, show the save bar only when the form is dirty.

**P1-8. Auth offers email + password only, and the brand lockup inside it is unreadable.**
View: auth modal. Evidence: `06-auth-signin-desktop.jpeg` (dark "VYBE" wordmark on a flame gradient pill; "Forgot password?" floating far below the field; dev-only demo-account panel, `src/components/vybe/AuthModal.tsx:805`), `18`.
Problem: for KSA the expected entry is phone number + OTP, Apple and Google; password sign-up is the highest-friction option. The lockup pill has low contrast and competes with the title.
Fix: phone-first OTP with Apple/Google buttons, email as secondary. Use the plain logo mark, one title, no pill. Put "Forgot password?" on the password label row.

**P1-9. Onboarding interests modal looks unfinished and interrupts the task.**
View: post-sign-in. Evidence: `07` (chips with a tiny icon stacked above a lowercase label, ragged widths, "street-art" slug text; it opens over the listing the user was trying to book).
Fix: defer it until after the first booking or first idle visit to Discover; use the same horizontal icon + label chip as the profile page (`20`), title-case labels, 44 px height.

**P1-10. Mobile: bottom tab bar ignores its own safe-area padding (code-inferred, not seen on a device).**
View: mobile shell. Evidence: `src/components/vybe/Navbar.tsx:982` (`h-14 ... pb-safe` on a border-box element: on an iPhone with a 34 px home indicator the tab content is squeezed into about 22 px) while the sticky booking bar is positioned at `3.5rem + env(safe-area-inset-bottom)` (`src/components/vybe/views/ExperienceView.tsx:1291`), so the two bars disagree by the inset.
Fix: `h-[calc(3.5rem+env(safe-area-inset-bottom))]` on the nav with the grid at `h-14`. Verify on a real notch device.

**P1-11. Mobile: too many fixed bars, and two navigation systems.**
View: mobile detail page (code). Evidence: sticky header + mobile search row (`Navbar.tsx:951`), sticky reserve bar (`ExperienceView.tsx:1291`), tab bar (`Navbar.tsx:982`), plus a hamburger sheet (`Navbar.tsx:453-457`) in addition to the tab bar.
Problem: roughly 230-250 px of a 667 px viewport is chrome on the page that matters most; hamburger + tabs duplicates navigation.
Fix: on the detail page hide the tab bar and the search row (Airbnb does this); keep only a transparent back/share/save header over the photo and the reserve bar. Remove the hamburger; put secondary items under the "You" tab.

**P1-12. Slot picker is a scroll box inside a scrolling page (and again inside the modal).**
View: detail booking card, checkout. Evidence: `09` (4 days visible in a 256 px box with its own scrollbar), `10` (same list cut mid-row "THU, DEC 3"), `src/components/vybe/BookingWidget.tsx:366`.
Fix: a horizontal date strip (7 days, swipeable, "more dates" opens a calendar) with time chips for the chosen day below it. No nested scroll.

**P1-13. RTL and Arabic are not shippable.**
View: all (code). Evidence: `src/app/layout.tsx:136` (`lang="en" dir="ltr"`), about 30 hard-coded `toLocale*("en-US")` calls (for example `src/components/vybe/bits.tsx:478-549`, `BookingWidget.tsx:93`), no i18n library and all strings inline, fonts Inter + Space Grotesk with no Arabic glyphs (`globals.css:12-13`), uppercase + letter-spaced labels that have no Arabic equivalent (`bits.tsx:81`, `SearchBar.tsx:82`), physical corner radii for chat bubbles (`globals.css:297-302`), mobile sheet fixed to `side="right"` (`Navbar.tsx:457`), admin tables with `pl-4` / `pr-4` / `text-right` (`dashboards/AdminDashboard.tsx:1964-1970`), 22 directional arrow/chevron icon usages with only 10 `rtl:` flips.
What is good: logical utilities (`ms-`, `pe-`, `start-`, `end-`) outnumber physical ones about 4 to 1 and an `rtl:` variant exists (`globals.css:7`).
Fix: see "Design direction for v2" items 3 and 9. Treat Arabic as the primary design language and English as the mirror, not the reverse.

### P2 (polish)

**P2-1. Validation errors are shown twice.** `12-booking-payment-validation-errors.jpeg`: every field has an inline error and a red banner repeats the first one ("Card number looks invalid ... (5 fields need attention)"). Keep the inline messages, make the banner a one-line count with a link to the first field. The sandbox hint ("try 4242 ...") must never reach production copy (`BookingModal.tsx:345`).

**P2-2. Placeholders look like entered values.** `11` ("4242 4242 4242 4242", "Alex Rivera") and `18` ("Alex Rivera" in the name field). Use lighter placeholder colour and format hints ("1234 1234 1234 1234", "Name as shown on card").

**P2-3. Confirmation is pleasant but thin.** `13-booking-confirmation-desktop.jpeg`: two headings say the same thing ("You're booked!" and "Booking confirmed!"), and the next steps are missing. Add meeting point, "Message host", "Share with friends" (WhatsApp), "Add to Apple Wallet", and what happens next (reminder timing). Make "Add to calendar" a real secondary button.

**P2-4. Trips cards waste the row and hide key actions.** `14`: date, guests and total in one 12 px grey line; cancel/receipt behind a kebab; no meeting point or countdown. Group by date ("Today", "This week"), surface time and meeting point, show "Get directions" and "Message host" as visible actions.

**P2-5. Communities are icon tiles with no identity.** `16`: eight near-identical cards, pastel icon squares, multicolour tags, "Joined" as faint text, uneven card heights, an empty ninth cell. Add cover photos, member avatar stacks, next meetup date; one neutral tag style; a clear joined state.

**P2-6. Profile is one long settings form.** `20`: stats row with only two numbers, password form open by default, "Sign out" inside "Danger zone", avatar colour picker instead of a photo upload. Split into Profile / Account / Security tabs, add photo upload, keep only delete in the danger area.

**P2-7. Detail page details.** `04`: highlight rows styled as full-width grey bars look like disabled inputs (use a simple icon list); the gallery is 3 tiles (use Airbnb's 1 + 4 with "Show all photos"); "More vibey experiences" shows 3 cards in a 4-column grid; the cancellation policy is centred 11 px text under the CTA (make it a labelled row with an icon: "Free cancellation until Sat 4:00 PM").

**P2-8. Messages.** `15`: a permanent "Connecting..." label in the header reads as a fault; the empty pane is a large blank card. Show connection state only on failure; on desktop auto-open the most recent conversation.

**P2-9. Dark mode inconsistencies.** `21` vs `01`: the selected "All vibes" chip is ink in light and flame in dark (selected state should keep one semantic colour); broken-image tiles are nearly invisible against the card colour; a 1 px flame rectangle frames the whole content area in `08`, `14`, `15`, `21` (the focused `<main tabIndex={-1}>` at `src/components/vybe/VybeApp.tsx:351` receiving the global outline; probably triggered by the capture tool's keyboard modality, but add `outline-none` to `main` so it can never show).

**P2-10. Radius and button grammar drift.** Pills everywhere, but time slots are `rounded-md` rectangles (`09`), cards `rounded-3xl`, inputs pill-shaped; three CTA treatments (flame gradient, volt pill, outline pill). Define two radii (12 px controls, 20 px surfaces) and one primary / one secondary / one ghost button.

**P2-11. Footer.** `14`, `16`: the footer switches to white under a sand page, "Terms of Service" and "Privacy Policy" are bold while sibling links are grey, and "All vibes reserved" is a joke in the legal line. Same background as the page, uniform link weight, add language and currency selectors, payment marks and the commercial registration number.

**P2-12. Host and admin density (code only).** Host tabs are `min-h-9` (36 px) on mobile (`dashboards/HostDashboard.tsx:769`); the listing wizard has 6 steps (Basics, Story, Pricing, Photos, Schedule, Review); payout methods are "Bank transfer" and "PayPal" (`HostDashboard.tsx:142-143`) with no IBAN-first Saudi flow. Admin has 6 tabs in a horizontally scrolling row with the scrollbar hidden (`dashboards/AdminDashboard.tsx:1721`), four tables with `min-w` 720-880 px that force sideways scrolling on phones (`AdminDashboard.tsx:1961`, `2379`, `2895`, `3274`; only bookings has a mobile card), and 16 uses of 9-11 px text. Fix: 44 px tab targets, card lists below `md` for every table, a left sidebar for admin on desktop, 12 px minimum text.

## What was NOT visually verified

- **Mobile (any width below 1440 px):** no screenshots exist. Everything said about the tab bar, sticky reserve bar, checkout bottom sheet, filter chips and touch targets comes from reading class names. P1-10 and P1-11 in particular need a real device check (iPhone with home indicator, small Android).
- **Host dashboard and listing wizard:** code only. Layout quality, charts, empty states and the 6-step wizard were not seen.
- **Admin dashboard:** code only.
- **States not captured on desktop:** loading skeletons, API error states, empty trips / empty wishlist / empty messages, search results and no-results, filter popovers, date picker, an open conversation, community detail and posting, the photo lightbox, help and legal dialogs, notification panel, cancel-booking flow, review-writing flow, the bad-hash page, and dark mode beyond Discover.
- **Interaction quality:** hover, focus order, transitions and motion were not observed; nothing here is a statement about animation.
- **Arabic / RTL rendering:** never rendered; findings are from source.
- Screenshots were taken on a dev build with dead seed image URLs; the amount of broken imagery in another environment may differ.

## Design direction for v2 (premium rebuild on shadcn/ui)

1. **Photography is the interface.** Every listing, host, community and city has real imagery; UI chrome becomes neutral so photos supply the colour. Cards are a 4:3 image with a small carousel, title, one meta line, price. No borders or shadows on cards; no coloured chips on top of images except one availability badge. Failed or missing images fall back to a tonal gradient, never an error icon.

2. **One accent, warm neutrals.** Keep the sand/ink base (it is the most ownable thing in the current design). One action colour (flame-deep, AA with white) used only for primary buttons, links and the selected state. Categories, tags and steppers are neutral. Volt is retired or kept for a single celebratory moment. Status colours only for status. Map shadcn tokens once (`--primary`, `--accent`, `--muted`, `--ring`) and forbid raw hex in components.

3. **Arabic-first type system.** Choose the Arabic face first and pair the Latin to it: for example IBM Plex Sans Arabic or Readex Pro (variable, covers Arabic + Latin in one family) for UI, with an optional display companion for large Latin headlines. Drop Space Grotesk for prices and body-adjacent titles. Scale (mobile / desktop): display 36/64, h1 28/40, h2 22/28, h3 18/20, body 16/16, small 14, caption 12 minimum. Arabic line-height 1.6-1.7 for body and 1.3 for headings (Latin 1.5 / 1.15); no letter-spacing and no uppercase in Arabic, so labels must work as sentence case in both languages. Numerals: Latin digits by default for prices and times, user-switchable, always tabular.

4. **Mobile-first layout, 4/8 spacing.** Design at 390 px first. 16 px gutters, 24 px between cards, 48-64 px between sections; desktop container 1200-1280 px with 12 columns. Two radii (12 px controls, 20 px surfaces). Discover is at most 4 screens: search, category rail, 2-3 editorial collections, proof. Each section has a distinct layout so the page has rhythm.

5. **Navigation by platform.** Mobile: 5-tab bar (Explore, Wishlist, Trips, Messages, Profile) that respects the safe area and hides on detail and checkout; no hamburger. Desktop: stable three-zone header with a persistent centred search pill, "Become a host", language switch and avatar. Real URLs per view (not hash routes) so pages can be shared on WhatsApp with rich previews.

6. **Detail page built for the decision.** Order: photo gallery (1 + 4 desktop, swipe on mobile), title with rating and district, host line with face and verified badge, key facts as an icon row (duration, group size, language, who it is for: women-only, families), highlights, what is included, real map area, reviews with guest photos, policies. Sticky price card on desktop, sticky reserve bar on mobile, both with a horizontal date strip and time chips.

7. **Checkout in one screen.** Full page on desktop (two columns: pay on one side, order summary with photo on the other), full-height sheet on mobile. Wallets first (Apple Pay, mada, STC Pay), card collapsed, Tabby/Tamara line under the total. Summary is editable in place; date and guests are never asked twice. Sticky total + pay button. SAR native, VAT stated, cancellation deadline as a concrete date and time. Confirmation gives the ticket (QR), meeting point, add to wallet/calendar, message host and a WhatsApp share.

8. **Trust is designed, not implied.** Host photo and identity/licence verification on every listing; ratings hidden under 3 reviews; reviews only from attended bookings with date and guest first name; honest scarcity ("3 spots left") from real inventory; fee and refund rules visible before checkout; support contact in the footer and on every trip.

9. **RTL as a first-class layout.** `dir` and `lang` driven by locale at the `<html>` level; only logical properties (`ms/me/ps/pe/start/end`, `text-start`), enforced by a lint rule; directional icons (arrows, chevrons, back) mirror, non-directional ones (clock, check, media) do not; sheets, carousels, steppers and chat bubbles flip with direction; charts and tables keep number columns aligned to the end edge. All dates, numbers and currency go through one `Intl` formatter keyed by locale (Gregorian default with Hijri option, Saturday-Thursday awareness, weekend = Friday/Saturday). Every screen is reviewed in Arabic first.

10. **Motion with restraint.** 150-200 ms ease-out for state changes, 250-300 ms for sheets and page transitions; shared-element transition from card image to detail gallery; subtle press feedback on mobile; one celebratory animation at booking success. No hover lifts, no looping decoration, full reduced-motion support (already a strength of the current code, keep it).

11. **States are part of every component.** Each view ships with skeleton (matching final layout), empty (illustration or photo, one sentence, one action), error (plain language, retry) and offline states, designed in the same file as the happy path. Forms: labels above, validate on blur, one error per field, enabled primary buttons, placeholders as format hints only, phone-first auth with OTP.

12. **Operator tools use a different density, the same system.** Host: mobile-first (hosts work from their phone): today's bookings, calendar, earnings in SAR with IBAN payouts, a 4-step listing wizard with autosave and Arabic/English fields side by side. Admin: desktop sidebar layout with shadcn data tables (sortable, filterable, card fallback below `md`), 12 px minimum text, the same tokens, no decorative colour. Split both into route-level modules so they can evolve independently of the guest app.
