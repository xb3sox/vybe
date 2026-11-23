import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Allow parallel isolated instances (e.g. the E2E test server) without
  // contending on the main .next build cache.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // [Round-8] The platform preview panel proxies the app through
  // preview-chat-*.space-z.ai origins; Next 16+ warns (and will enforce in a
  // future major) that cross-origin /_next/* dev requests need allowlisting.
  allowedDevOrigins: ["*.space-z.ai"],
  // Hide the framework fingerprint and enable gzip/brotli compression.
  poweredByHeader: false,
  compress: true,
  reactStrictMode: true,
  // Type-checking and lint gates run during `next build` — never ignore them.
  images: {
    // Round-4 audit [B-F3]: the create/patch zod schemas intentionally accept
    // ANY https:// image URL (hosts bring their own imagery), so the optimizer
    // allowlist must match — otherwise every non-CDN image renders as a
    // broken placeholder via a 400 from /_next/image. Protocol is pinned to
    // https; first-party upload storage will restore a strict allowlist
    // (README "Known limitations").
    remotePatterns: [{ protocol: "https", hostname: "**" }],
  },
  // Defense-in-depth security headers applied to every route.
  // Content-Security-Policy (nonce + strict-dynamic) is generated per request
  // in src/proxy.ts — see the [Round-7 CSP] rationale there.
  async headers() {
    return [
      {
        // [R36/QA4-3] immutable year-long caching for static public assets:
        // /img/* holds the branded fallback photo and the named files only
        // change on a redeploy (Next bumps its own hashed assets, so these
        // never carry a version hash of their own).
        source: "/img/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      ...(["/icon-512.png", "/favicon.svg", "/manifest.webmanifest"] as const).map(
        (source) => ({
          source,
          headers: [
            { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
          ],
        })
      ),
      {
        // [R36-REVIEW-W5] og.jpg is NOT immutable: social preview art changes
        // with redesigns (this round re-exported it at 1200x630), so a 1-day
        // max-age bounds crawler staleness instead of freezing it for a year.
        source: "/og.jpg",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
      },
      {
        source: "/:path*",
        headers: [
          // [Round-8] Frame-busting moved entirely to CSP frame-ancestors
          // (src/proxy.ts): X-Frame-Options cannot express the multi-origin
          // allowlist the platform preview panel needs (embeds the app on
          // *.space-z.ai / *.z.ai), and every browser that supports
          // frame-ancestors ignores X-Frame-Options when both are present.
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value:
              "camera=(), microphone=(), geolocation=(self), payment=(), usb=(), accelerometer=(), gyroscope=(), interest-cohort=()",
          },
          // [A3-11] harmless over plain http, correct once TLS terminates
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
