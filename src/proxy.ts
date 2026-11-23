import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";

/**
 * Defense-in-depth edge gate for the API surface + document CSP.
 *
 * Three responsibilities:
 * 1. [B4][S1-1][F9] Request body guard on mutating /api/* requests: a declared
 *    Content-Length above 1MB is rejected with 413 before it reaches a route
 *    handler, and POST/PATCH/PUT additionally require a parseable
 *    Content-Length (>= 0) — chunked requests without the header are now
 *    rejected with 411 instead of passing through. Rationale: zod parses only
 *    after the full body is read, so an unbounded pre-parse read was possible.
 *    This stays a cheap early-reject, not a full upload policy; DELETE is
 *    bodyless and needs no header.
 * 2. Admin/host session gate: validates that a well-formed, unexpired session
 *    JWT (HS256, signed with AUTH_SECRET) is present on requests to
 *    /api/admin/* and /api/host/*. Role authorization (ADMIN vs HOST),
 *    tokenVersion revocation checks, and account-status checks happen in the
 *    route handlers themselves: this layer is never the authority.
 * 3. [Round-7 CSP] Content-Security-Policy for document (non-API) responses,
 *    using a per-request nonce + `strict-dynamic`: the strategy documented in
 *    README before rollout. Setting the CSP header on the *request* headers is
 *    the documented Next.js mechanism that makes Next apply the nonce to every
 *    <script> tag it renders itself (bootstrap + flight data); the same header
 *    is mirrored onto the response for the browser.
 *
 * Failure modes: AUTH_SECRET is enforced lazily at first sign/verify use in
 * lib/auth.ts (getSecretKey() throws when it is missing/weak), so the API
 * handlers fail closed regardless of what happens here. If AUTH_SECRET is
 * absent from the proxy's own env, verification is skipped and the handlers
 * below still enforce authentication on every request.
 *
 * [Round-8] File renamed src/middleware.ts → src/proxy.ts: Next.js 16
 * deprecates the "middleware" file convention in favour of "proxy" (same API:
 * the boot warning disappears and the edge entry keeps identical behavior).
 */
const SESSION_COOKIE = "vybe_session";
const MAX_BODY_BYTES = 1_000_000; // [B4] 1MB hard cap on JSON API bodies

/**
 * [Round-7 CSP] Policy rationale (audited against every resource the app loads):
 * - script-src  nonce + strict-dynamic: Next's rendered scripts carry the
 *               nonce; everything they load (static chunks) is trusted via
 *               strict-dynamic propagation. 'self' is kept only as a fallback
 *               for CSP-1-era browsers (ignored by strict-dynamic engines).
 *               'unsafe-eval' is dev-only (react-refresh / HMR source maps).
 * - style-src   'unsafe-inline': framer-motion animates via inline style
 *               attributes, and modals/popovers set inline styles at runtime. CSS
 *               injection cannot execute script: accepted, documented.
 * - img-src     https: hosts bring their own imagery (zod accepts any https
 *               URL by design); data: covers CSS noise-texture URIs; blob:
 *               covers client-side previews.
 * - font-src    'self': fonts are self-hosted by next/font at build time.
 * - connect-src 'self': same-origin API fetches + socket.io chat through the
 *               gateway (same-origin ws upgrade).
 * - object-src / base-uri / form-action: hardening defaults.
 * - frame-ancestors: the platform preview panel and published-site viewers
 *               embed the app on first-party platform origins, so framing is
 *               allowed for *.space-z.ai / *.z.ai and blocked for everyone
 *               else: including localhost, EXCEPT in dev where local tooling
 *               (iframe-based preview probes) frames the app on localhost.
 *               This is the modern, more expressive replacement for
 *               X-Frame-Options: which cannot express a multi-origin
 *               allowlist and is therefore NOT sent at all (see
 *               next.config.ts); browsers that support frame-ancestors ignore
 *               X-Frame-Options anyway.
 */
function buildCsp(nonce: string, isDev: boolean): string {
  const scriptSrc = isDev
    ? `'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`
    : `'self' 'nonce-${nonce}' 'strict-dynamic'`;
  // [A3-12] localhost framing is a DEV-ONLY convenience (local tooling);
  // production ancestors stay restricted to the first-party platform origins.
  const frameAncestors = isDev
    ? "'self' https://z.ai https://*.z.ai https://space-z.ai https://*.space-z.ai http://localhost:* http://127.0.0.1:*"
    : "'self' https://z.ai https://*.z.ai https://space-z.ai https://*.space-z.ai";
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
  ].join("; ");
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // ---- [B4] body-size guard on every mutating API request ----
  const method = req.method.toUpperCase();
  const isMutation =
    method === "POST" || method === "PATCH" || method === "PUT" || method === "DELETE";
  if (isMutation && pathname.startsWith("/api")) {
    // [R25] first-party image uploads carry binary payloads — a 6MB ceiling
    // (5MB image + multipart framing) replaces the 1MB JSON cap for this one
    // route family; everything else keeps the strict JSON budget.
    const isUploadRoute = pathname.startsWith("/api/uploads");
    const maxBytes = isUploadRoute ? 6_000_000 : MAX_BODY_BYTES;
    const contentLength = req.headers.get("content-length");
    // [F9] Number("") === 0 and Number(null) === 0, so absence is checked
    // explicitly before parsing: the header must be present and all digits.
    const declared =
      contentLength !== null && /^\d+$/.test(contentLength.trim())
        ? Number(contentLength.trim())
        : null;
    // POST/PATCH/PUT must declare an exact body length: zod parses only after
    // the full body is read, so a Content-Length-less (chunked) request made
    // the pre-parse read unbounded. Missing/unparseable → 411. DELETE is
    // bodyless and stays exempt; every mutating method still gets the 1MB cap.
    if (method !== "DELETE" && declared === null) {
      return NextResponse.json(
        { ok: false, error: "Content-Length required" },
        { status: 411 }
      );
    }
    if (declared !== null && declared > maxBytes) {
      return NextResponse.json(
        { ok: false, error: "Request body too large" },
        { status: 413 }
      );
    }
  }

  // ---- [Round-7 CSP] per-request nonce policy on document routes ----
  if (!pathname.startsWith("/api")) {
    const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
    const isDev = process.env.NODE_ENV !== "production";
    const csp = buildCsp(nonce, isDev);
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", csp);
    const res = NextResponse.next({ request: { headers: requestHeaders } });
    res.headers.set("Content-Security-Policy", csp);
    return res;
  }

  // ---- admin/host JWT gate ----
  const gated =
    pathname.startsWith("/api/admin") ||
    pathname.startsWith("/api/host") ||
    // [R25] ops projection: JWT presence gate is defense-in-depth for the
    // requireRole("ADMIN") check inside the route itself
    pathname.startsWith("/api/mission-control");
  if (!gated) return NextResponse.next();

  const secretEnv = process.env.AUTH_SECRET;
  if (!secretEnv) {
    console.warn(
      "[proxy] AUTH_SECRET is not set; skipping session verification here. Handlers fail closed regardless (AUTH_SECRET is enforced lazily per sign/verify in lib/auth.ts)."
    );
    return NextResponse.next();
  }

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { ok: false, error: "You need to sign in to continue" },
      { status: 401 }
    );
  }

  try {
    await jwtVerify(token, new TextEncoder().encode(secretEnv), {
      algorithms: ["HS256"],
    });
    return NextResponse.next();
  } catch {
    return NextResponse.json(
      { ok: false, error: "You need to sign in to continue" },
      { status: 401 }
    );
  }
}

export const config = {
  // expanded twice: first to all /api routes (the [B4] body-size guard covers
  // every mutating endpoint), then to document routes so the [Round-7 CSP]
  // nonce policy reaches every HTML response. Next internals and static
  // public files are excluded: they are not documents.
  matcher: [
    "/api/:path*",
    // "/((?!api|_next|favicon|robots.txt|og.jpg).*)" → [R36/QA4-8] extended
    // with img|icon-512|manifest so the matcher actually matches the documented
    // intent ("Next internals and static public files are excluded"): the
    // immutable static assets added in next.config.ts stay off the CSP path.
    "/((?!api|_next|favicon|robots.txt|og.jpg|img|icon-512|manifest).*)",
  ],
};
