/**
 * Content-Security-Policy for document responses (set per request in `proxy.ts`).
 *
 * - script-src: a fresh nonce + 'strict-dynamic'. Next.js reads the nonce from
 *   the request CSP header and stamps it on every script it renders; scripts
 *   those load are trusted through 'strict-dynamic'. No 'unsafe-inline' for
 *   scripts. 'unsafe-eval' in development only (React debug stacks).
 * - style-src 'unsafe-inline': Radix/motion set inline style attributes. CSS
 *   cannot run script; accepted and documented. (A nonce here would disable
 *   'unsafe-inline', so there is none.)
 * - img-src: our own origin (listing photos are `/api/uploads/*`), data:/blob:
 *   for previews, plus the avatar storage origin when one is configured.
 * - connect-src: same origin, plus the analytics host only when analytics is
 *   configured.
 * - font-src 'self': next/font self-hosts every font at build time.
 * - frame-ancestors 'none', form-action 'self', base-uri 'self', object-src 'none'.
 * - report-uri + report-to: violations go to `POST /api/csp-report` (logged,
 *   sanitized, never stored). `report-to` names the `Reporting-Endpoints` group
 *   set by `proxy.ts`; `report-uri` covers browsers without the Reporting API.
 */

/** Where browsers send CSP violation reports (`packages/api/src/modules/csp`). */
export const CSP_REPORT_PATH = "/api/csp-report";
/** `Reporting-Endpoints` group name used by `report-to`. */
export const CSP_REPORT_GROUP = "csp-endpoint";

/** `Reporting-Endpoints` header value for a site origin (absolute URL, as browsers require). */
export const reportingEndpoints = (siteUrl: string) =>
  `${CSP_REPORT_GROUP}="${new URL(CSP_REPORT_PATH, siteUrl).toString()}"`;
export interface CspOptions {
  readonly nonce: string;
  readonly isDev: boolean;
  /** Extra origins for `img-src` (avatar storage). */
  readonly imageOrigins?: readonly string[];
  /** Extra origins for `connect-src` (analytics). */
  readonly connectOrigins?: readonly string[];
  /** Upgrade http subresources (production only: localhost is http). */
  readonly upgradeInsecureRequests?: boolean;
}

export const createNonce = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

const unique = (values: readonly string[]) => [...new Set(values)];

export const buildCsp = ({
  nonce,
  isDev,
  imageOrigins = [],
  connectOrigins = [],
  upgradeInsecureRequests = false,
}: CspOptions) =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    unique(["img-src 'self' data: blob:", ...imageOrigins]).join(" "),
    "font-src 'self'",
    unique([
      "connect-src 'self'",
      ...connectOrigins,
      /* Dev: Turbopack HMR websocket. */
      ...(isDev ? ["ws:"] : []),
    ]).join(" "),
    "media-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(upgradeInsecureRequests ? ["upgrade-insecure-requests"] : []),
    `report-uri ${CSP_REPORT_PATH}`,
    `report-to ${CSP_REPORT_GROUP}`,
  ].join("; ");

/** `https://bucket.s3.host` (virtual-hosted S3) and `https://host` (Supabase-style) for an endpoint. */
export const storageOrigins = (endpoint?: string, bucket?: string) => {
  if (!endpoint) return [];

  try {
    const url = new URL(endpoint);
    return unique([
      url.origin,
      ...(bucket ? [`${url.protocol}//${bucket}.${url.host}`] : []),
    ]);
  } catch {
    return [];
  }
};

/** PostHog ingests on `<x>.i.posthog.com` and serves extensions from `<x>-assets.i.posthog.com`. */
export const analyticsOrigins = (host?: string, key?: string) => {
  if (!host || !key) return [];

  try {
    const url = new URL(host);
    const assets = url.host.endsWith(".i.posthog.com")
      ? [
          `${url.protocol}//${url.host.replace(/\.i\.posthog\.com$/, "-assets.i.posthog.com")}`,
        ]
      : [];

    return [url.origin, ...assets];
  } catch {
    return [];
  }
};
