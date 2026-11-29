import { withConsentManifest } from "@c15t/nextjs/build";

import { securityHeaders } from "./src/lib/security-headers";
import "./env.config";

import type { NextConfig } from "next";

const INTERNAL_PACKAGES = [
  "@workspace/analytics-web",
  "@workspace/api",
  "@workspace/auth",
  "@workspace/billing",
  "@workspace/billing-web",
  "@workspace/cms",
  "@workspace/email",
  "@workspace/db",
  "@workspace/flags",
  "@workspace/flags-web",
  "@workspace/i18n",
  "@workspace/monitoring-web",
  "@workspace/payments",
  "@workspace/shared",
  "@workspace/storage",
  "@workspace/ui",
  "@workspace/ui-web",
];

/**
 * Build workers are memory hungry. On a RAM-tight machine set
 * NEXT_BUILD_CPUS=2 (see .env.example); unset = Next.js default.
 */
// eslint-disable-next-line no-restricted-properties, turbo/no-undeclared-env-vars
const buildCpus = Number(process.env.NEXT_BUILD_CPUS) || undefined;

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  headers: async () => [
    {
      source: "/:path*",
      // eslint-disable-next-line no-restricted-properties, turbo/no-undeclared-env-vars
      headers: securityHeaders(process.env.NODE_ENV === "production"),
    },
  ],
  /** Auto-memoize components via React Compiler (Rust path in Turbopack) */
  reactCompiler: true,
  turbopack: {
    rules: {
      "*.svg": {
        loaders: ["@svgr/webpack"],
        as: "*.js",
      },
    },
  },

  /**
   * No remote images at all: listing photos are first-party `/api/uploads/*`
   * keys, so the optimizer never fetches a foreign host (advisory #63).
   */
  images: {
    remotePatterns: [],
    dangerouslyAllowSVG: false,
  },

  /** Enables hot reloading for local packages without a build step */
  transpilePackages: INTERNAL_PACKAGES,
  experimental: {
    optimizePackageImports: INTERNAL_PACKAGES,
    /** Security-related upgrade reminders during dev/build (Next.js 16.4+) */
    agentUpgrade: "security",
    /** Reclaim stale Turbopack disk/memory during long dev sessions */
    turbopackGc: true,
    /** Keep soft navigations / Server Actions pending and retry on reconnect */
    useOffline: true,
    /** Faster React Compiler inside Turbopack (requires reactCompiler: true) */
    turbopackRustReactCompiler: true,
    /** Required when `[locale]` is the root layout (Next.js 16.3 pattern) */
    globalNotFound: true,
    ...(buildCpus ? { cpus: buildCpus } : {}),
  },

  /**
   * Type checking runs as a separate CI task. When enabled, `next build`
   * uses the project-local TypeScript CLI (supports TypeScript 7).
   */
  typescript: { ignoreBuildErrors: true },
};

export default withConsentManifest(config);
