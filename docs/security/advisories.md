# Dependency advisories (production tree)

Gate: `pnpm audit:prod` = `pnpm audit --prod --audit-level high` (was `critical`). It runs in
`pnpm gate` and in CI (`tests.yml`). Re-run this triage whenever the gate turns red.

Triage date: 2026-11-29 · Before: 13 high, 0 critical · After: **0 high, 0 critical**
(3 high on the ignore list below, 14 moderate, 8 low).

## Fixed (pnpm `overrides` in `pnpm-workspace.yaml`, same major)

| Advisory | Package | Was | Now | Reached through |
| --- | --- | --- | --- | --- |
| GHSA-rfgv-xxqx-mfg5, GHSA-xjj6-f33q-929c, GHSA-2m5v-pch6-74hx, GHSA-qrxm-fqhp-jwvm | undici | 6.28.0 | 6.29.1 | `@sentry/cli` (mobile monitoring) |
| GHSA-2gc4-cqfq-p2gv | engine.io | 6.6.9 | 6.6.13 | `react-email` dev server |
| GHSA-68fv-2mgg-jv7q | source-map-js | 1.2.1 | 1.2.4 | `postcss` (expo metro) |
| GHSA-hrxw-jjj6-2g2j | dompurify | 3.4.13 | 3.5.1 | `posthog-js` (web analytics) |
| GHSA-vc2v-76pw-4v95 | compression | 1.8.1 | 1.8.2 | `@expo/cli` |
| GHSA-mrhx-c7xc-m3w5 | zod | 4.5.4 | 4.6.6 | `envin` (web + mobile env) |
| GHSA-27r3-jxmh-p828 | body-parser | 2.3.0 | 2.4.0 | `shadcn` MCP server |
| GHSA-3f7j-7jwc-fxfj | systeminformation | 5.33.1 | 5.33.28 | `shadcn` → `@dotenvx/dotenvx` |

The override selectors only match vulnerable ranges (`"undici@<6.29.1"`, `"zod@>=4 <4.6.6"`, …), so
newer majors already in the tree (undici 7/8, zod 3 users) are untouched.

## Accepted (ignored in `auditConfig.ignoreGhsas`, with reason)

| Advisory | Package | Why it is not fixed | Exposure |
| --- | --- | --- | --- |
| GHSA-5p2g-fcmc-qvqq, GHSA-w3rx-r6r6-pgpr | image-size 1.2.1 | The fix is 2.0.3, a new major with a different export shape; metro (`@react-native/metro-config`) imports 1.x and would break. | Mobile build tooling only. `apps/mobile` is parked (never built, linted, tested or deployed). The web image path uses `sharp`, never `image-size`. |
| GHSA-qr28-fpjm-wq7f | decode-uri-component 0.2.2 | The fix is 0.5.1, ESM-only; `query-string` (via `@react-navigation/core`) `require`s 0.2.x. | Mobile only (React Navigation dev plugin). Not in any web bundle or server path. |

**Re-check rule:** remove these ignores the day mobile is un-parked, and upgrade Expo / React
Native (their newer releases depend on patched versions).

## Next.js image optimizer (#63)

- Installed: **next 16.4.6** (pinned via `overrides.next`). The advisories cited in
  `docs/audit/security.md` P0-1 (GHSA-2xp9-vwfh-vxw4, GHSA-2464-fhr4-w9xw, GHSA-p293-qw3h-jr36,
  GHSA-673q-mjm6-r5xr, GHSA-492v-c6pp-mqqv, GHSA-267c-6grr-h53f, GHSA-cjq9-62q9-8jv4) are fixed at or
  below 16.4.5; `pnpm audit` reports none for `next`.
- `images.remotePatterns: []` and `dangerouslyAllowSVG: false`: the optimizer never fetches a
  foreign host. Listing photos are first-party `/api/uploads/*` keys. Verified on a production build:
  `GET /_next/image?url=https://example.com/a.png&w=64&q=75` → 400.
- `sharp` is pinned to 0.35.5 (`overrides.sharp`), the fixed line for the libvips CVEs.
