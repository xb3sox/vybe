# Vybe design system

Direction A "Majlis": warm sand, ink, one action colour (henna terracotta). Calm, warm, editorial.
Arabic is the design language, English is the mirror. See it live at `/design` (Arabic) and `/en/design`.
Brand source: `docs/brand/README.md`. Voice: `docs/marketing/voice-and-tone.md`.

## Tokens

Theme `majlis` is the default (`NEXT_PUBLIC_THEME_COLOR`, first entry in `themes.ts`).
Edit `packages/ui/shared/src/styles/themes/colors/majlis.ts`, then run `pnpm --filter @workspace/ui build`.
Never hand-edit `variables.css`. Every text pair passes WCAG AA (lowest 5.4:1).

| Token (Tailwind: `bg-*` / `text-*`)                   | Light                           | Dark                            | Use                                                                 |
| ----------------------------------------------------- | ------------------------------- | ------------------------------- | ------------------------------------------------------------------- |
| `background` / `foreground`                           | `#FAF6EF` / `#1F1A17`           | `#171310` / `#F4EDE2`           | Page and main text                                                  |
| `card`, `popover`                                     | `#FFFFFF`                       | `#211B17`                       | Raised surfaces                                                     |
| `primary` / `primary-foreground`                      | `#A8401F` / `#FFFFFF`           | `#EE9670` / `#2A1208`           | The one action colour: main button, links, focus ring               |
| `secondary`, `muted`                                  | `#EFE7DA`, `#F0E9DD`            | `#2C2520`, `#2A2420`            | Quiet fills, chips, skeletons                                       |
| `muted-foreground`                                    | `#675B51`                       | `#B8AB9C`                       | Secondary text                                                      |
| `accent` / `accent-foreground`                        | `#F3DDD0` / `#6E2610`           | `#3A241B` / `#F6C4AC`           | Tinted highlight, active tab, hover                                 |
| `success`, `warning`, `destructive` (+ `-foreground`) | `#1E6A43`, `#855200`, `#B0153A` | `#7FD3A3`, `#F2C063`, `#FF8A9B` | Status only                                                         |
| `border` / `input`                                    | `#E2D8C8` / `#8C7F72`           | `#3A322C` / `#84786C`           | `border` is decorative. Use `input` where a line must be seen (3:1) |
| `chart-1…5`, `sidebar-*`                              | in `majlis.ts`                  | in `majlis.ts`                  | Charts, dashboard sidebar                                           |

Radius: `--radius` 0.75rem. Controls `rounded-md`/`rounded-lg`, surfaces and photos `rounded-xl`, pills only for small controls.
Elevation: a border or a shadow, never both. Cards use a border.

## Type

Fonts load in `apps/web/src/modules/common/layout/base.tsx`: Readex Pro (headings, wordmark; `font-heading`) and
IBM Plex Sans Arabic with its own Latin (body; `font-sans`). Scale lives in `apps/web/src/assets/styles/type.css`.

| Class                                    | Size           | Use                                    |
| ---------------------------------------- | -------------- | -------------------------------------- |
| `type-display`                           | 36 → 64px      | One per marketing page                 |
| `type-h1`                                | 30 → 44px      | Page title (`PageHeader`)              |
| `type-h2`                                | 24 → 32px      | Section title (`SectionHeading`)       |
| `type-h3`                                | 20px           | Sub-section, empty state               |
| `type-title`                             | 17px           | Card title                             |
| `type-lead` / `type-body` / `type-small` | 18 / 16 / 14px | Text                                   |
| `type-caption`                           | 13px           | Smallest text allowed                  |
| `type-numeric`                           |                | Prices, counts, times (tabular digits) |

Arabic gets taller line-height in every step, and never letter-spacing or uppercase (enforced in CSS). `measure` caps text at 68ch.

## Spacing

4px grid (Tailwind scale). Inside a group: 4 to 12px. Between groups: 24px. Between page sections: 40px mobile, 56px desktop
(`PageContainer` does this). Page width 1280px, side padding 16 / 24 / 32px. Tap targets 44px or more.

## Components

All in `apps/web/src/modules/common/components/` (import as `~/modules/common/components/<file>`). Server-friendly, no hooks.
Primitives that show words take `ui`: `await getUi()` (`ui.server`) in server components, `useUi()` (`use-ui`) in client ones.

| Component                                       | File                | Notes                                                                                   |
| ----------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------- |
| `Logo`, `LogoMark`                              | `logo`              | Lockup follows the page language. `variant="mark"`, `locale`, `size`, `animated`        |
| `ExperienceCard`, `ExperienceGrid`              | `experience-card`   | `ui, href, title, city, priceHalalas, rating, reviewCount, image?, badge?, action?`     |
| `ImagePlaceholder`                              | `image-placeholder` | `seed` or `tone` (`sand`, `henna`, `dusk`, `clay`). Size with `className`               |
| `RatingStars`                                   | `rating-stars`      | `compact` or `full`. Shows "New" under 3 reviews                                        |
| `PriceTag`                                      | `price-tag`         | Integer halalas in, `formatMoney` out. `from`, `perPerson`, `size`                      |
| `StatusBadge`                                   | `status-badge`      | `kind="booking" \| "listing" \| "payout"` + `status` from `@workspace/shared/constants` |
| `EmptyState`                                    | `empty-state`       | `title, description, action, icon?`                                                     |
| `SectionHeading`, `PageHeader`, `PageContainer` | `headings`          | One `PageHeader` (h1) per page                                                          |
| `StatCard`                                      | `stat-card`         | `label, value, hint?, trend?, icon?`                                                    |
| `…Skeleton`, `SkeletonGroup`                    | `skeletons`         | `ExperienceCard`, `ExperienceGrid`, `StatCard`, `ListRow`, `PageHeader`, `Text`         |
| `BrandPanel`                                    | `brand-panel`       | Terracotta surface with the brand line (auth)                                           |

Shell: `~/modules/common/layout/site/{header,footer,bottom-tab-bar,language-switcher,theme-mode-toggle}`.
Buttons, inputs, dialogs and the rest come from `@workspace/ui-web/*`. Brand files: `apps/web/public/{icons,images}`, `apps/web/src/app/{icon.svg,favicon.ico,apple-icon.png,opengraph-image.png,manifest.ts}`.

## Do and don't

- **RTL:** logical utilities only (`ms-`, `pe-`, `start-`, `text-start`). Flip direction arrows with `rtl:rotate-180`. Tailwind's `rtl:` also matches `:lang(ar)`, so do not put `rtl:` classes on an element that carries `lang`. Keep emails, URLs and codes `dir="ltr"`.
- **Photos:** the photo is the product. Real people, eye level, warm light. No photo yet means `ImagePlaceholder`, never a grey box or a stock image. Text over a photo needs a dark scrim.
- **Colour:** terracotta is for actions. Status colours are for status, always with a label. No second accent, no gradient text.
- **Motion:** 150 to 200ms ease-out for state, 250 to 300ms for sheets (`ease-out-soft`). The dot dropping into the bowl (`<LogoMark animated />`) is for booking success only. Reduced motion is respected globally; keep it that way.
- **Tone:** local, warm, plain. Say what, where, when and how much. Buttons start with a verb. No exclamation marks, no "vibe" in product UI. Hide ratings under 3 reviews.
- **Type:** nothing under 13px. No label above a heading. One `h1` per page.
- **Files:** every string in `ar` and `en`, paths from `pathsConfig`, money through `formatMoney`, no file over 400 lines.
