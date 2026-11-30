import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";

import { getClientIp, trustedIpHeader } from "@workspace/auth/client-ip";
import { getTranslation } from "@workspace/i18n/server";
import { HttpStatusCode, NodeEnv } from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { env } from "./env";
import { consumeRateLimit, refundRateLimit } from "./lib/rate-limit";
import {
  admitSignIn,
  clearSignInFailures,
  recordSignInFailure,
  releaseSignInTrial,
} from "./lib/sign-in-backoff";
import { verifiedCookie } from "./lib/signed-cookie";

import type { RateLimitResult, RateLimitRule } from "./lib/rate-limit";
import type { Context } from "hono";

export interface Check {
  rule: RateLimitRule;
  subject: string | null;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * Every API bucket in one place. IP buckets and account buckets are SEPARATE
 * keys: an attacker who exhausts one account's sign-in allowance never blocks
 * another account, and an attacker's IP never blocks another IP.
 */
export const RateLimits = {
  /** Any auth POST (cheap backstop for paths without a tighter bucket). */
  authIp: { name: "auth:ip", limit: 100, windowMs: 10 * MINUTE },
  signInIp: { name: "sign-in:ip", limit: 30, windowMs: 10 * MINUTE },
  /** Counts FAILED sign-ins only, per email. */
  signInAccount: { name: "sign-in:account", limit: 10, windowMs: 15 * MINUTE },
  signUpIp: { name: "sign-up:ip", limit: 10, windowMs: HOUR },
  /** Reset + verification resend: these send email. */
  emailIp: { name: "auth-email:ip", limit: 10, windowMs: HOUR },
  emailAccount: { name: "auth-email:account", limit: 3, windowMs: HOUR },
  /** Second-factor codes, per IP and per pending sign-in / session. */
  twoFactorIp: { name: "2fa:ip", limit: 20, windowMs: 10 * MINUTE },
  twoFactorAttempt: { name: "2fa:attempt", limit: 10, windowMs: 10 * MINUTE },
  /** Password checks (change password, re-auth). */
  passwordSession: {
    name: "password:session",
    limit: 10,
    windowMs: 10 * MINUTE,
  },
  /** Public catalogue reads: generous. */
  readIp: { name: "read:ip", limit: 300, windowMs: MINUTE },
  /** Every other write, per verified session (or per IP when signed out)… */
  write: { name: "write", limit: 120, windowMs: MINUTE },
  upload: { name: "upload", limit: 30, windowMs: 10 * MINUTE },
  /** …and, independently, per IP. */
  writeIp: { name: "write:ip", limit: 300, windowMs: MINUTE },
  uploadIp: { name: "upload:ip", limit: 60, windowMs: 10 * MINUTE },
} as const satisfies Record<string, RateLimitRule>;

const SIGN_IN_PATHS = new Set([
  "/api/auth/sign-in/email",
  "/api/auth/sign-in/social",
]);
const EMAIL_PATHS = new Set([
  "/api/auth/request-password-reset",
  "/api/auth/forget-password",
  "/api/auth/send-verification-email",
  "/api/auth/reset-password",
]);
const PASSWORD_PATHS = new Set([
  "/api/auth/change-password",
  "/api/auth/verify-password",
  "/api/auth/change-email",
]);
const PUBLIC_READ_PREFIXES = [
  "/api/experiences",
  "/api/communities",
  "/api/reviews",
  "/api/profile",
];
/* Callers with their own authentication and no user behind them; CSP reports
   have their own in-memory limits (no database write per report). */
const EXEMPT_PREFIXES = [
  "/api/jobs/",
  "/api/payments/webhooks/",
  "/api/status",
  "/api/csp-report",
];

const isMutation = (method: string) =>
  method === "POST" ||
  method === "PUT" ||
  method === "PATCH" ||
  method === "DELETE";

/**
 * No usable client IP (TRUST_PROXY unset, or its header missing / invalid):
 * per-IP buckets fall back to ONE shared bucket with this many times the
 * limit. Bounded protection without the old "12 requests lock out everyone".
 */
export const SHARED_IP_FACTOR = 10;
export const SHARED_IP_SUBJECT = "ip:unknown";

const warned = new Set<string>();
const warnOnce = (reason: string, message: string) => {
  if (warned.has(reason) || env.NODE_ENV !== NodeEnv.PRODUCTION) return;
  warned.add(reason);
  logger.error(message);
};

const clientIpOf = (c: Context) => {
  const ip = getClientIp(c.req.raw.headers);
  if (ip) return ip;

  if (trustedIpHeader()) {
    warnOnce(
      "header",
      "TRUST_PROXY names a header that is missing or invalid on this request: per-IP limits use the shared fallback bucket. Check the proxy configuration.",
    );
  } else {
    warnOnce(
      "unset",
      "TRUST_PROXY is not set: per-IP limits use one shared fallback bucket. Set TRUST_PROXY=vercel (or your proxy's header).",
    );
  }

  return null;
};

/** Per-IP rule for this request: the IP's own bucket, or the bounded shared one. */
export const ipCheck = (rule: RateLimitRule, ip: string | null): Check =>
  ip
    ? { rule, subject: ip }
    : {
        rule: {
          ...rule,
          name: `${rule.name}:shared`,
          limit: rule.limit * SHARED_IP_FACTOR,
        },
        subject: SHARED_IP_SUBJECT,
      };

/** Verified session token (signature checked, no DB read); forged values are ignored. */
const sessionOf = (c: Context) =>
  verifiedCookie(c.req.raw.headers, "session_token", env.BETTER_AUTH_SECRET);

/** Verified pending two-factor challenge (set by Better Auth after the password step). */
const challengeOf = (c: Context) =>
  verifiedCookie(c.req.raw.headers, "two_factor", env.BETTER_AUTH_SECRET);

const emailOf = async (c: Context) => {
  if (!c.req.header("content-type")?.includes("application/json")) return null;

  try {
    const body: unknown = await c.req.raw.clone().json();
    const email =
      body && typeof body === "object" && "email" in body ? body.email : null;

    return typeof email === "string" && email.trim()
      ? email.trim().toLowerCase()
      : null;
  } catch {
    return null;
  }
};

/** 429 with `Retry-After` and a translated message. */
export const tooManyRequests = async (c: Context, retryAfter: number) => {
  const locale: unknown = c.get("locale");
  const { t } = await getTranslation({
    locale: typeof locale === "string" ? locale : undefined,
    request: c.req.raw,
  });

  return c.json(
    {
      code: "shell:error.rateLimited",
      message: t("shell:error.rateLimited"),
      status: HttpStatusCode.TOO_MANY_REQUESTS,
      path: c.req.path,
    },
    HttpStatusCode.TOO_MANY_REQUESTS,
    { "Retry-After": String(retryAfter), "Cache-Control": "no-store" },
  );
};

/** The same 429, thrown from inside a handler (keeps the route's response type clean). */
export const rateLimited = async (c: Context, retryAfter: number) =>
  new HTTPException(HttpStatusCode.TOO_MANY_REQUESTS, {
    res: await tooManyRequests(c, retryAfter),
  });

/** Counts every applicable bucket; the first one over its limit wins. */
const consumeAll = async (checks: Check[]) => {
  let blocked: RateLimitResult | null = null;

  for (const { rule, subject } of checks) {
    if (!subject) continue;
    const result = await consumeRateLimit(rule, subject);
    if (
      !result.allowed &&
      (!blocked || result.retryAfter > blocked.retryAfter)
    ) {
      blocked = result;
    }
  }

  return blocked;
};

const authChecks = (c: Context, ip: string | null): Check[] => {
  const path = c.req.path;
  const checks: Check[] = [ipCheck(RateLimits.authIp, ip)];

  if (
    SIGN_IN_PATHS.has(path) ||
    path === "/api/auth/passkey/verify-authentication"
  ) {
    checks.push(ipCheck(RateLimits.signInIp, ip));
  }
  if (path.startsWith("/api/auth/sign-up/")) {
    checks.push(ipCheck(RateLimits.signUpIp, ip));
  }
  if (EMAIL_PATHS.has(path)) {
    checks.push(ipCheck(RateLimits.emailIp, ip));
  }
  if (path.startsWith("/api/auth/two-factor/")) {
    checks.push(ipCheck(RateLimits.twoFactorIp, ip), {
      rule: RateLimits.twoFactorAttempt,
      subject: challengeOf(c) ?? sessionOf(c),
    });
  }
  if (PASSWORD_PATHS.has(path)) {
    checks.push(ipCheck(RateLimits.passwordSession, ip), {
      rule: RateLimits.passwordSession,
      subject: sessionOf(c),
    });
  }

  return checks;
};

/**
 * Global API rate limiter. Mount after `localize` (the 429 is translated).
 * Better Auth's own limiter is OFF (see `@workspace/auth/server`) so nothing
 * is counted twice; this one covers `/api/auth/*` with a trusted client IP.
 */
export const rateLimiter = createMiddleware(async (c, next) => {
  const path = c.req.path;
  const method = c.req.method;

  if (
    method === "OPTIONS" ||
    EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix))
  ) {
    return next();
  }

  const ip = clientIpOf(c);

  if (path.startsWith("/api/auth/")) {
    if (method !== "POST") return next();

    const blocked = await consumeAll(authChecks(c, ip));
    if (blocked) return tooManyRequests(c, blocked.retryAfter);

    if (EMAIL_PATHS.has(path)) {
      const email = await emailOf(c);
      const perAccount = await consumeAll([
        { rule: RateLimits.emailAccount, subject: email },
      ]);
      /* Same 429 for known and unknown emails: no enumeration. */
      if (perAccount) return tooManyRequests(c, perAccount.retryAfter);
    }

    if (path === "/api/auth/sign-in/email") {
      const email = await emailOf(c);
      if (!email) return next();

      /* Growing lock after repeated failures from THIS source (`lib/sign-in-backoff.ts`):
         the owner on another IP is never locked by it. Same 429 for any email. */
      const source = ip ?? SHARED_IP_SUBJECT;
      const admission = await admitSignIn(email, source);
      if (admission.retryAfter > 0) {
        return tooManyRequests(c, admission.retryAfter);
      }
      const { trial } = admission;

      /* Count first (atomic, so a parallel burst cannot slip through)… */
      const account = await consumeRateLimit(RateLimits.signInAccount, email);
      if (!account.allowed) {
        if (trial) await releaseSignInTrial(email, source, trial);
        return tooManyRequests(c, account.retryAfter);
      }

      await next();

      /* …and give it back when the sign-in worked: only FAILURES lock the account. */
      if (c.res.status < 400) {
        await refundRateLimit(RateLimits.signInAccount, email);
        await clearSignInFailures(email, source);
      } else if (c.res.status === HttpStatusCode.UNAUTHORIZED) {
        /* Wrong password or unknown email (Better Auth answers both with 401). A trial was counted already. */
        if (!trial) await recordSignInFailure(email, source);
      } else if (trial) {
        await releaseSignInTrial(email, source, trial);
      }
      return;
    }

    return next();
  }

  if (isMutation(method)) {
    /* A verified session has its own bucket; the IP bucket always applies too. */
    const session = sessionOf(c);
    const isUpload = path.startsWith("/api/uploads");
    const blocked = await consumeAll([
      ipCheck(RateLimits.writeIp, ip),
      { rule: RateLimits.write, subject: session },
      ...(isUpload
        ? [
            ipCheck(RateLimits.uploadIp, ip),
            { rule: RateLimits.upload, subject: session },
          ]
        : []),
    ]);
    if (blocked) return tooManyRequests(c, blocked.retryAfter);

    return next();
  }

  if (PUBLIC_READ_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    const blocked = await consumeAll([ipCheck(RateLimits.readIp, ip)]);
    if (blocked) return tooManyRequests(c, blocked.retryAfter);
  }

  return next();
});
