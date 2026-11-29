# Vybe brand identity: three directions

Date: 2026-11-29. Status: proposal, waiting for the owner to choose.

Vybe is a social experiences marketplace for Saudi Arabia and the Gulf, in Arabic and English.
The brand must feel premium, editorial, human and warm, work on a phone first, and read as
native in Arabic, not as a translated Western brand.

What the audits asked for (see `docs/audit/ux-ui.md`, `performance-a11y.md`, `competitors.md`):
one accent instead of many, warm neutrals, an Arabic-first type system, photography as the
interface, and colours that pass contrast (the current flame `#ff5a30` and volt `#d6f94c` fail).

Open each `preview.html` in a browser (needs internet once, for Google Fonts). Each page shows
the logos, palette with contrast ratios, type in both languages, a card, a button, an input
and a phone home screen in light and dark.

| | Folder | Preview |
|---|---|---|
| A | `a-majlis/` | `a-majlis/preview.html` |
| B | `b-riwaq/` | `b-riwaq/preview.html` |
| C | `c-sadu/` | `c-sadu/preview.html` |
| Recommended (A) extras | `recommended/` | favicon, maskable icon, OG image, email header, tokens |

---

## A. Majlis (مجلس) — recommended

**Idea:** Vybe is the open seat in the room: warm, generous and human, like being welcomed into a majlis.

**Speaks to:** Saudis and Gulf residents aged 22 to 40 who go out with friends and family, plus
local hosts who run small gatherings. The widest audience of the three, including families and
women-only groups.

**Logo:** a soft bowl with one dot resting in it. It reads three ways at once: the letter V,
a person welcomed into a circle of seats, and the bowl-and-dot shape that many Arabic letters
share. One stroke and one circle, so it stays clear at 16 px. Wordmark is lowercase `vybe`
and `فايب` in the same typeface.

**Palette:** warm sand and ink (kept from today's product, the most ownable part), with one
action colour, henna terracotta. No second accent.

| Role | Light | Dark |
|---|---|---|
| background | `#FAF6EF` | `#171310` |
| foreground | `#1F1A17` | `#F4EDE2` |
| card | `#FFFFFF` | `#211B17` |
| primary | `#A8401F` | `#EE9670` |
| primary-foreground | `#FFFFFF` | `#2A1208` |
| secondary | `#EFE7DA` | `#2C2520` |
| secondary-foreground | `#1F1A17` | `#F4EDE2` |
| muted | `#F0E9DD` | `#2A2420` |
| muted-foreground | `#675B51` | `#B8AB9C` |
| accent | `#F3DDD0` | `#3A241B` |
| accent-foreground | `#6E2610` | `#F6C4AC` |
| destructive | `#B0153A` | `#FF8A9B` |
| destructive-foreground | `#FFFFFF` | `#3A0612` |
| success | `#1E6A43` | `#7FD3A3` |
| success-foreground | `#FFFFFF` | `#06281A` |
| warning | `#855200` | `#F2C063` |
| warning-foreground | `#FFFFFF` | `#2E1D00` |
| border | `#E2D8C8` | `#3A322C` |
| input | `#8C7F72` | `#84786C` |
| ring | `#A8401F` | `#EE9670` |
| radius | 0.75rem | 0.75rem |

**Type:** Readex Pro for everything (one variable family, Arabic and Latin drawn together,
weights 300 to 700). One font file to load, same voice in both languages. Fallback:
Noto Sans Arabic, Segoe UI, Tahoma.

**Imagery:** real people, faces visible, late-afternoon and lamp light, hands and food and
coffee, shot at eye level. No drone shots, no empty landscapes. Missing photos fall back to a
sand-to-terracotta tone, never a grey box.

**Motion:** calm. 150 to 200 ms ease-out for state changes, 250 to 300 ms for sheets. One
signature moment: on booking success the dot drops into the bowl. Respect reduced motion.

**Risks:** terracotta is close to today's flame, so it can feel like an evolution, not a
relaunch. Warm sand plus rounded sans is a popular look, so photography has to carry the
premium feel. Terracotta sits near the error red, so errors always need an icon and text.

## B. Riwaq (رواق)

**Idea:** Vybe is a curated arcade of the city after dark: fewer, better experiences, presented like a magazine.

**Speaks to:** design-aware city people aged 25 to 45 with money to spend, premium hosts,
hotel and brand partners. Strong for supper clubs, art, music and private events.

**Logo:** an arch (a riwaq is an arcade of arches, and also a salon) with a V carved out of
it. Reads as a doorway you walk through. Solid shape, works as a stamp, seal or app icon.
Wordmark is `Vybe` in a serif and `فايب` in a naskh-based text face.

**Palette:** paper and midnight indigo, with saffron as the single highlight. In dark mode
saffron becomes the action colour, which is where this direction looks best.

| Role | Light | Dark |
|---|---|---|
| background | `#F6F2EA` | `#100F1D` |
| foreground | `#17152A` | `#F1ECE1` |
| card | `#FFFDF8` | `#1A1830` |
| primary | `#2A2470` | `#EDBB55` |
| primary-foreground | `#FFFFFF` | `#1B1500` |
| secondary | `#EAE4D8` | `#24223B` |
| secondary-foreground | `#17152A` | `#F1ECE1` |
| muted | `#ECE6DB` | `#211F36` |
| muted-foreground | `#5A5668` | `#ADA9BC` |
| accent | `#F0C566` | `#34306B` |
| accent-foreground | `#2A1F00` | `#E5E2FF` |
| destructive | `#A8201A` | `#FF9086` |
| destructive-foreground | `#FFFFFF` | `#3B0703` |
| success | `#1F6648` | `#86D4AE` |
| success-foreground | `#FFFFFF` | `#04281A` |
| warning | `#7F5200` | `#FFA36B` |
| warning-foreground | `#FFFFFF` | `#331300` |
| border | `#DCD5C7` | `#2E2B48` |
| input | `#878292` | `#7D7A92` |
| ring | `#2A2470` | `#EDBB55` |
| radius | 0.25rem | 0.25rem |

**Type:** Fraunces (Latin display serif) with Markazi Text (Arabic display, designed with a
Latin partner, modern newspaper feel) for headlines; IBM Plex Sans Arabic (includes Latin)
for interface text. Markazi runs small, so Arabic headlines are set about 22% larger.
Three families to load.

**Imagery:** evening and night. Low light, deep shadows, one warm source. Full-bleed photos
with a headline set over them like a magazine cover. Fewer, larger images.

**Motion:** slow and cinematic. 300 ms fades, photos reveal with a soft mask, no bounce.

**Risks:** serif Arabic headlines are harder to read small and need careful sizing. Three font
families cost load time on mobile data. Feels exclusive, which may put off families, budget
guests and micro-hosts. Indigo can read as finance. A night-first look fits poorly with
daytime and family listings.

## C. Sadu (سدو)

**Idea:** Vybe weaves people together: bold, graphic and young, built on the over-under geometry of Sadu weaving.

**Speaks to:** students and young professionals aged 18 to 30, group plans, events, Riyadh
Season crowds. The loudest on social media and posters.

**Logo:** two bands that form a V, the right band passing over the left like a thread in a
weave. Flat cuts, no curves. Wordmark is `VYBE` in heavy capitals and `فايب` in a heavy
geometric Arabic.

**Palette:** bone white, black, and one Sadu red (deep oxblood, not bright red). The secondary
button is solid black.

| Role | Light | Dark |
|---|---|---|
| background | `#FBF8F3` | `#121110` |
| foreground | `#141211` | `#F6F1EA` |
| card | `#FFFFFF` | `#1C1A18` |
| primary | `#8E1B2B` | `#F08A8F` |
| primary-foreground | `#FFFFFF` | `#33070D` |
| secondary | `#141211` | `#F6F1EA` |
| secondary-foreground | `#FBF8F3` | `#141211` |
| muted | `#F1ECE4` | `#262321` |
| muted-foreground | `#5F5953` | `#B3ABA2` |
| accent | `#F4E1DE` | `#3B1A1E` |
| accent-foreground | `#6B1220` | `#F6C2C5` |
| destructive | `#B42318` | `#FFA07A` |
| destructive-foreground | `#FFFFFF` | `#3A1000` |
| success | `#1B6B4A` | `#84D3AC` |
| success-foreground | `#FFFFFF` | `#04281A` |
| warning | `#805300` | `#EFC36A` |
| warning-foreground | `#FFFFFF` | `#2E1D00` |
| border | `#E3DCD1` | `#36322E` |
| input | `#8A827A` | `#80786F` |
| ring | `#8E1B2B` | `#F08A8F` |
| radius | 0.5rem | 0.5rem |

**Type:** Alexandria for everything (one variable family, Arabic and Latin, weights 300 to
900). Headlines at 800. Fallback: Noto Kufi Arabic, Segoe UI, Tahoma.

**Imagery:** high energy, groups, flash photography, tight crops, strong colour. Woven
stripe patterns only as a campaign graphic, never behind text.

**Motion:** quick and snappy. 120 to 180 ms. Bands slide over each other on load and on
success.

**Risks:** Sadu is heavily used in Saudi branding already (national events, government
campaigns), so it can look official or like a cliché, and it is specifically Saudi, which is
weaker in the UAE, Qatar and Kuwait. Red sits close to Airbnb and to the error colour. The
loud style fights the "premium, editorial" brief. Heavy type tires in long Arabic text.

---

## Comparison

| | A Majlis | B Riwaq | C Sadu |
|---|---|---|---|
| Feeling | Warm, welcoming | Curated, evening, luxe | Bold, young, loud |
| Premium | Good | Best | Fair |
| Human and warm | Best | Fair | Good |
| Native in Arabic | Best (one family, drawn together) | Good (needs care at small sizes) | Good |
| Works at 16 px | Yes | Yes | Yes |
| Fonts to load | 1 | 3 | 1 |
| Fits audit direction (one accent, sand and ink) | Fully | Partly (two brand hues) | Mostly |
| Change from today | Medium | Large | Large |
| Works across the Gulf | Yes | Yes | Mostly Saudi |
| Distance from competitors | Good | Best | Weakest (red is near Airbnb) |
| Family and women-only listings | Natural fit | Awkward | Fine |
| Main risk | Too safe without great photos | Slow and exclusive | Cliché, not premium |

## Recommendation: A, Majlis

1. It matches the positioning word for word: human and warm first, premium through restraint.
2. It is the most Arabic-native. One typeface drawn for both scripts, and a mark that borrows
   the shape of Arabic letters instead of adding a pattern on top.
3. It is the fastest and cheapest. One font file, one accent, and it keeps the sand and ink
   base the audit called the most ownable part of the current design.
4. It serves the whole market: friends, families, women-only groups and micro-hosts. B narrows
   the audience at launch; C narrows the region.
5. It leaves room. B's evening style can be used later as a campaign or a "Vybe Nights"
   collection inside A, without changing the brand.

What A needs to succeed: real photography. Without it, any of the three looks like a template.

Files for A that are ready to use are in `recommended/`: `favicon.svg`, `icon-maskable.svg`
(mark sits in the middle 52%, well inside the 80% safe zone, background is full bleed),
`og-image.svg` (1200×630, English and Arabic), `email-header.svg`, `tokens.css`.

---

## Contrast check (WCAG AA)

Rule: 4.5:1 for text, 3:1 for large text and interface parts (input borders, focus rings).
Every pair below was computed with the WCAG relative-luminance formula by a small Node script
(kept outside the repo). **Result: all 126 pairs pass. The lowest text ratio is 5.45:1.**
No pair needed fixing after the first run, because the values were chosen dark or light enough
from the start. `border` is decorative only (dividers); use `input` where a line must be seen.

| Pair (text on background) | Needs | A light | A dark | B light | B dark | C light | C dark |
|---|---|---|---|---|---|---|---|
| foreground on background | 4.5 | 16.00 | 15.88 | 15.98 | 16.09 | 17.63 | 16.79 |
| foreground on card | 4.5 | 17.24 | 14.64 | 17.55 | 14.64 | 18.68 | 15.44 |
| muted-foreground on background | 4.5 | 6.11 | 8.22 | 6.34 | 8.28 | 6.52 | 8.32 |
| muted-foreground on card | 4.5 | 6.58 | 7.57 | 6.97 | 7.54 | 6.91 | 7.65 |
| muted-foreground on muted | 4.5 | 5.45 | 6.81 | 5.70 | 6.99 | 5.87 | 6.89 |
| primary-foreground on primary | 4.5 | 6.14 | 7.77 | 13.25 | 10.26 | 8.97 | 7.42 |
| primary on background | 4.5 | 5.70 | 8.12 | 11.87 | 10.69 | 8.46 | 7.85 |
| primary on card | 4.5 | 6.14 | 7.48 | 13.04 | 9.73 | 8.97 | 7.22 |
| secondary-foreground on secondary | 4.5 | 14.05 | 12.97 | 14.09 | 13.04 | 17.63 | 16.62 |
| accent-foreground on accent | 4.5 | 8.25 | 9.26 | 9.95 | 9.35 | 9.62 | 9.94 |
| destructive-foreground on destructive | 4.5 | 6.97 | 7.71 | 7.28 | 7.87 | 6.57 | 8.42 |
| destructive on background | 4.5 | 6.47 | 8.23 | 6.52 | 8.65 | 6.21 | 9.49 |
| destructive on card | 4.5 | 6.97 | 7.59 | 7.16 | 7.87 | 6.57 | 8.73 |
| success-foreground on success | 4.5 | 6.57 | 8.86 | 6.88 | 9.10 | 6.46 | 8.99 |
| success on background | 4.5 | 6.10 | 10.33 | 6.16 | 10.87 | 6.10 | 10.68 |
| warning-foreground on warning | 4.5 | 6.55 | 9.67 | 6.75 | 8.67 | 6.66 | 9.82 |
| warning on background | 4.5 | 6.08 | 10.99 | 6.05 | 9.66 | 6.28 | 11.39 |
| input on background | 3 | 3.61 | 4.30 | 3.34 | 4.58 | 3.57 | 4.34 |
| input on card | 3 | 3.89 | 3.96 | 3.66 | 4.17 | 3.78 | 3.99 |
| ring on background | 3 | 5.70 | 8.12 | 11.87 | 10.69 | 8.46 | 7.85 |
| ring on card | 3 | 6.14 | 7.48 | 13.04 | 9.73 | 8.97 | 7.22 |

Also used in the previews and checked by the same rule: the white availability badge with
near-black text on photos (about 17:1). Text over real photos will need a dark scrim; that is
a photo-by-photo check and is not covered here.

## Taglines (needs native review)

All Arabic lines were written to sound natural in Gulf usage, not translated word for word.
They still need review by a native Saudi copywriter before use.

| | English | Arabic | Note |
|---|---|---|---|
| 1 | Your city, in good company. | مدينتك أحلى مع الناس. | Used in the OG image. Needs native review |
| 2 | Experiences worth showing up for. | تجارب تستاهل حضورك. | Colloquial "تستاهل". Needs native review |
| 3 | Go out. Come together. | لمّتك الجاية تبدأ من هنا. | Arabic means "your next get-together starts here". Needs native review |

Other Arabic in the previews (greeting, buttons, listing titles, for example "وش ودّك تسوّي الليلة؟")
is sample copy in a Najdi-leaning voice and also needs native review.

## Notes on the logo files

- **Text is live, not outlined.** `logo-full.svg`, `logo-ar.svg`, `og-image.svg` and
  `email-header.svg` use `<text>` with the chosen `font-family` and a fallback list. They look
  right only where the font is installed or loaded (the previews load it from Google Fonts and
  show the logos inline). Opened alone, or used as an `<img>`, they fall back to a system font.
  Before production, a designer must convert the final wordmarks to outlines and tune the
  spacing by eye.
- **Arabic wordmark is `فايب`.** This is how the word is normally written in the Gulf. `ڤايب`
  (with the three-dot letter for the V sound) is an alternative; check that the chosen font has
  that letter before using it.
- **The Arabic lockup is mirrored:** mark on the right, wordmark to its left.
- `mark.svg` is full colour, `mark-mono.svg` uses `currentColor` so it takes the colour of its
  parent (use it on photos and dark backgrounds). `logo-*.svg` files are the light-background
  version; the dark version is shown in each preview and uses the dark tokens.
- OG images and email headers must be exported to PNG before use; most platforms and mail
  clients do not show SVG.
- The marks are original simple geometry. They have **not** been checked against trademark
  registers (SAIP, GCC). Do that before committing to one.

## Not done / limits

- The previews could not be screenshotted on this machine, so layout was checked by measuring
  the page (no overflow at 375 px, tap targets 48 px), not by eye. Web fonts were not loaded
  during that check. Please look at the three previews in a normal browser.
- No photography, illustration or icon set. Photo areas are tonal placeholders.
- Tokens are in hex with shadcn/ui variable names. Nothing in `src/` was changed; wiring the
  tokens into the app is a separate task.
- No Impeccable `PRODUCT.md` / `DESIGN.md` exists yet. The direction was taken from the brief
  and the audit, not from an interview with the owner.
